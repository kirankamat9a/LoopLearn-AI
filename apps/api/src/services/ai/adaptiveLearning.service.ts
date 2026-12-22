import crypto from 'node:crypto';
import type {
  AdaptiveCycleStageId,
  AdaptiveCycleStageStatus,
  AdaptiveDifficultyRecommendation,
  AdaptiveLearningLevel,
  AdaptiveLearningPathStep,
  AdaptiveLearningPlanResponse,
  AdaptiveRevisionRecommendation,
  LoopTopicAnalysis,
  QuizDifficulty,
} from '@looplearn/shared';
import { isGeminiConfigured } from '../../config/env.js';
import { requireFirestoreClient } from '../firebase/admin.js';
import { generateStructuredJson } from './gemini.service.js';
import { computeAndPersistLoopAnalysis } from './loopAnalysis.service.js';

const DIFFICULTY_ORDER: Array<Exclude<QuizDifficulty, 'adaptive'>> = [
  'beginner',
  'easy',
  'medium',
  'hard',
  'expert',
];

interface StoredAdaptivePlanDoc {
  uid: string;
  ownerUid: string;
  userId: string;
  plan: AdaptiveLearningPlanResponse;
  updatedAt: string;
}

interface GeminiAdaptivePathPayload {
  aiSummary: string;
  objectives: Array<{ topic: string; learningObjective: string }>;
}

function normalizeKey(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'general';
}

function stripUndefinedDeep<T>(obj: T): T {
  if (Array.isArray(obj)) {
    return obj.map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (obj && typeof obj === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return obj;
}

export function resolveLearningLevel(
  hasSufficientHistory: boolean,
  overallMastery: number | null,
): AdaptiveLearningLevel {
  if (!hasSufficientHistory || overallMastery === null) return 'Unassessed';
  if (overallMastery < 40) return 'Foundational';
  if (overallMastery < 60) return 'Developing';
  if (overallMastery < 78) return 'Proficient';
  if (overallMastery < 90) return 'Advanced';
  return 'Expert';
}

/**
 * Deterministic Adaptive Difficulty Engine:
 * Accounts for recent performance, attempt count, topic mastery, previous difficulty,
 * and data confidence — explicitly preventing sudden difficulty jumps from one lucky attempt.
 */
export function selectAdaptiveDifficulty(
  topic: LoopTopicAnalysis,
  previousDifficulty: Exclude<QuizDifficulty, 'adaptive'> | null,
): AdaptiveDifficultyRecommendation {
  const effectiveScore = topic.recentAccuracy ?? topic.quizAccuracy ?? topic.masteryScore;
  const attempts = topic.quizAttempts + (topic.flashcardReviewsCount >= 3 ? 1 : 0);

  const confidence: 'low' | 'medium' | 'high' =
    !topic.sufficientData || (attempts < 2 && topic.quizQuestionsCount < 4)
      ? 'low'
      : attempts >= 3 && topic.quizQuestionsCount >= 6
        ? 'high'
        : 'medium';

  let rawTarget: Exclude<QuizDifficulty, 'adaptive'> = 'easy';
  if (effectiveScore === null || topic.tier === 'Insufficient Data') {
    rawTarget = 'easy';
  } else if (topic.tier === 'Weak' || effectiveScore < 45) {
    rawTarget = effectiveScore < 25 ? 'beginner' : 'easy';
  } else if (topic.tier === 'Needs Revision' || topic.tier === 'Improving' || effectiveScore < 72) {
    rawTarget = effectiveScore < 58 ? 'easy' : 'medium';
  } else if (topic.tier === 'Strong' || effectiveScore < 90) {
    rawTarget = effectiveScore < 82 ? 'medium' : 'hard';
  } else {
    rawTarget = 'expert';
  }

  let finalTarget = rawTarget;
  let preventedSuddenJump = false;
  const reasons: string[] = [];

  if (confidence === 'low' && DIFFICULTY_ORDER.indexOf(finalTarget) > DIFFICULTY_ORDER.indexOf('medium')) {
    finalTarget = 'medium';
    preventedSuddenJump = true;
    reasons.push('Capped at medium due to low attempt confidence (< 2 graded attempts)');
  }

  if (previousDifficulty) {
    const prevIdx = DIFFICULTY_ORDER.indexOf(previousDifficulty);
    const targetIdx = DIFFICULTY_ORDER.indexOf(finalTarget);
    if (targetIdx - prevIdx > 1) {
      finalTarget = DIFFICULTY_ORDER[prevIdx + 1];
      preventedSuddenJump = true;
      reasons.push(
        `Gradual progression enforced: stepped +1 from ${previousDifficulty} to ${finalTarget} instead of jumping to ${rawTarget}`,
      );
    }
  }

  if (reasons.length === 0) {
    reasons.push(
      effectiveScore === null
        ? 'Starting at easy diagnostic difficulty until sufficient graded evidence is collected.'
        : `Calibrated to ${finalTarget} from ${effectiveScore}% recent performance (${topic.tier}, ${confidence} confidence).`,
    );
  }

  return {
    topic: topic.topic,
    subject: topic.subject,
    currentTier: topic.tier,
    masteryScore: topic.masteryScore,
    previousDifficulty,
    recommendedDifficulty: finalTarget,
    confidence,
    preventedSuddenJump,
    reason: reasons.join('. '),
  };
}

function buildCycleStages(
  hasSufficientHistory: boolean,
  weakCount: number,
  completedSteps: number,
  totalSteps: number,
  improvementPoints: number | null,
): { activeStage: AdaptiveCycleStageId; stages: AdaptiveCycleStageStatus[] } {
  let activeStage: AdaptiveCycleStageId = 'assess';
  if (!hasSufficientHistory) {
    activeStage = 'assess';
  } else if (completedSteps > 0 && completedSteps >= totalSteps) {
    activeStage = 'reassess';
  } else if (weakCount > 0 && completedSteps === 0) {
    activeStage = 'learn';
  } else if (completedSteps > 0) {
    activeStage = 'practice';
  } else {
    activeStage = 'personalize';
  }

  const order: AdaptiveCycleStageId[] = [
    'assess',
    'analyze',
    'personalize',
    'learn',
    'practice',
    'reassess',
    'improve',
  ];
  const activeIdx = order.indexOf(activeStage);

  const stageMeta: Record<AdaptiveCycleStageId, { step: string; label: string; summary: string }> = {
    assess: {
      step: '01',
      label: 'ASSESS',
      summary: hasSufficientHistory
        ? 'Initial quiz and flashcard baseline captured.'
        : 'Take a baseline quiz or review flashcards to calibrate your level.',
    },
    analyze: {
      step: '02',
      label: 'ANALYZE',
      summary: `${weakCount} weak/revision topic(s) detected from real Firestore telemetry.`,
    },
    personalize: {
      step: '03',
      label: 'PERSONALIZE',
      summary: `Generated ${totalSteps}-step adaptive learning path with gradual difficulty scaling.`,
    },
    learn: {
      step: '04',
      label: 'LEARN',
      summary: 'Review weak concepts with AI Tutor, Notes Studio, and uploaded PDFs.',
    },
    practice: {
      step: '05',
      label: 'PRACTICE',
      summary: `${completedSteps}/${totalSteps} path step(s) completed across quizzes & flashcards.`,
    },
    reassess: {
      step: '06',
      label: 'REASSESS',
      summary: 'Run a calibrated Quiz Arena check to measure post-practice retention.',
    },
    improve: {
      step: '07',
      label: 'IMPROVE',
      summary:
        improvementPoints !== null
          ? `Observed ${improvementPoints >= 0 ? '+' : ''}${improvementPoints} pts accuracy shift.`
          : 'Improvement delta unlocks after 2+ graded sessions.',
    },
  };

  const stages: AdaptiveCycleStageStatus[] = order.map((id, idx) => ({
    id,
    step: stageMeta[id].step,
    label: stageMeta[id].label,
    status: idx < activeIdx ? 'completed' : idx === activeIdx ? 'active' : 'upcoming',
    summary: stageMeta[id].summary,
  }));

  return { activeStage, stages };
}

export async function computeAndPersistAdaptivePlan(
  uid: string,
  options: { syncRevision?: boolean; includeAiSummary?: boolean } = {},
): Promise<AdaptiveLearningPlanResponse> {
  const db = requireFirestoreClient();
  const analysis = await computeAndPersistLoopAnalysis(uid, {
    includeAiFeedback: false,
    triggerSource: 'analysis',
  });

  // Load recent quizzes (for previousDifficulty), documents (for RAG links),
  // flashcards & revisionTasks (for SM-2 revision scheduling), and existing plan step statuses.
  const [quizzesSnap, docsSnap, fcSnap, revSnap, existingPlanSnap] = await Promise.all([
    db.collection('quizzes').where('uid', '==', uid).get(),
    db.collection('documents').where('userId', '==', uid).get(),
    db.collection('flashcards').where('ownerUid', '==', uid).get(),
    db.collection('revisionTasks').where('uid', '==', uid).get(),
    db.collection('adaptivePlans').doc(uid).get(),
  ]);

  const previousDiffByTopic = new Map<string, Exclude<QuizDifficulty, 'adaptive'>>();
  const quizDocs = quizzesSnap.docs
    .map((d) => d.data() as Record<string, unknown>)
    .sort((a, b) => String(a.completedAt ?? '').localeCompare(String(b.completedAt ?? '')));

  for (const q of quizDocs) {
    const diff = String(q.difficulty ?? '') as QuizDifficulty;
    if (diff && diff !== 'adaptive' && DIFFICULTY_ORDER.includes(diff)) {
      const mainKey = normalizeKey(String(q.topic ?? q.subject ?? 'general'));
      previousDiffByTopic.set(mainKey, diff);
      if (Array.isArray(q.topicMastery)) {
        for (const tm of q.topicMastery as Array<{ topic?: string }>) {
          if (tm?.topic) {
            previousDiffByTopic.set(normalizeKey(tm.topic), diff);
          }
        }
      }
    }
  }

  const uploadedDocs = docsSnap.docs.map((d) => {
    const data = d.data() as Record<string, unknown>;
    return {
      documentId: d.id,
      title: String(data.fileName ?? data.title ?? 'Uploaded PDF'),
      topics: Array.isArray(data.topics) ? data.topics.map(String) : [],
    };
  });

  const existingPlan = existingPlanSnap.exists
    ? (existingPlanSnap.data() as StoredAdaptivePlanDoc).plan
    : null;
  const existingStepStatus = new Map<string, 'completed' | 'in_progress' | 'upcoming'>();
  for (const s of existingPlan?.learningPath ?? []) {
    existingStepStatus.set(s.stepId, s.status);
  }

  // 1. Difficulty recommendations per topic
  const difficultyRecommendations = analysis.topicMasteryMap.map((topic) =>
    selectAdaptiveDifficulty(topic, previousDiffByTopic.get(normalizeKey(topic.topic)) ?? null),
  );

  const overallRecDiff: Exclude<QuizDifficulty, 'adaptive'> =
    difficultyRecommendations[0]?.recommendedDifficulty ??
    (analysis.currentMastery !== null && analysis.currentMastery >= 75 ? 'medium' : 'easy');

  // 2. Revision Schedule (SM-2 due flashcards + revisionTasks)
  const nowIso = new Date().toISOString();
  const dueByTopic = new Map<
    string,
    { topic: string; subject: string; dueCards: number; earliestDue: string | null }
  >();

  for (const doc of fcSnap.docs) {
    const fc = doc.data() as Record<string, unknown>;
    const nextReviewAt = String(fc.nextReviewAt ?? '');
    if (nextReviewAt && nextReviewAt <= nowIso) {
      const topic = String(fc.topic ?? fc.subject ?? 'General');
      const key = normalizeKey(topic);
      const cur = dueByTopic.get(key) ?? {
        topic,
        subject: String(fc.subject ?? 'General'),
        dueCards: 0,
        earliestDue: nextReviewAt,
      };
      cur.dueCards += 1;
      if (!cur.earliestDue || nextReviewAt < cur.earliestDue) {
        cur.earliestDue = nextReviewAt;
      }
      dueByTopic.set(key, cur);
    }
  }

  const existingRevByTopic = new Map<string, { pending: number; nextReviewAt: string | null }>();
  for (const doc of revSnap.docs) {
    const t = doc.data() as Record<string, unknown>;
    const key = normalizeKey(String(t.topic ?? ''));
    if (!key) continue;
    const cur = existingRevByTopic.get(key) ?? { pending: 0, nextReviewAt: null };
    if (String(t.status ?? 'pending') !== 'completed') {
      cur.pending += 1;
    }
    const nr = t.nextReviewAt ? String(t.nextReviewAt) : null;
    if (nr && (!cur.nextReviewAt || nr < cur.nextReviewAt)) {
      cur.nextReviewAt = nr;
    }
    existingRevByTopic.set(key, cur);
  }

  const revisionSchedule: AdaptiveRevisionRecommendation[] = [];
  const seenRevKeys = new Set<string>();

  for (const w of analysis.weaknesses) {
    const key = normalizeKey(w.topic);
    seenRevKeys.add(key);
    const dueFc = dueByTopic.get(key);
    const existingRev = existingRevByTopic.get(key);
    revisionSchedule.push({
      topic: w.topic,
      subject: w.subject,
      dueFlashcardsCount: dueFc?.dueCards ?? 0,
      overdueRevisionTasksCount: existingRev?.pending ?? 0,
      nextReviewAt: dueFc?.earliestDue ?? existingRev?.nextReviewAt ?? nowIso,
      priority: w.severity === 'high' ? 'high' : 'medium',
      alreadyScheduled: Boolean(existingRev && existingRev.pending > 0),
      reason: w.reasons[0] ?? `Weak topic (${w.tier}) prioritized for spaced revision.`,
    });
  }

  for (const [key, dueFc] of dueByTopic.entries()) {
    if (seenRevKeys.has(key)) continue;
    seenRevKeys.add(key);
    const existingRev = existingRevByTopic.get(key);
    revisionSchedule.push({
      topic: dueFc.topic,
      subject: dueFc.subject,
      dueFlashcardsCount: dueFc.dueCards,
      overdueRevisionTasksCount: existingRev?.pending ?? 0,
      nextReviewAt: dueFc.earliestDue,
      priority: dueFc.dueCards >= 3 ? 'high' : 'medium',
      alreadyScheduled: Boolean(existingRev && existingRev.pending > 0),
      reason: `${dueFc.dueCards} SM-2 flashcard(s) due for active recall.`,
    });
  }

  // Deduplicated sync to revisionTasks when explicitly requested
  if (options.syncRevision) {
    const batch = db.batch();
    let writes = 0;
    for (const item of revisionSchedule.filter((r) => !r.alreadyScheduled && r.priority === 'high').slice(0, 4)) {
      const taskId = `rev_adaptive_${normalizeKey(item.topic)}`;
      const ref = db.collection('revisionTasks').doc(taskId);
      batch.set(
        ref,
        {
          id: taskId,
          uid,
          ownerUid: uid,
          subject: item.subject,
          topic: item.topic,
          scheduledDay: new Date().toLocaleDateString('en-US', { weekday: 'short' }),
          durationMinutes: 25,
          priorityScore: 90,
          intervalDays: 1,
          repetitionCount: 0,
          nextReviewAt: item.nextReviewAt ?? nowIso,
          status: 'pending',
          sourceReason: item.reason,
          updatedAt: nowIso,
        },
        { merge: true },
      );
      item.alreadyScheduled = true;
      item.overdueRevisionTasksCount += 1;
      writes += 1;
    }
    if (writes > 0) {
      await batch.commit();
    }
  }

  // 3. Personalized Learning Path (weak topics first + mastered maintenance)
  const prioritizedTopics = [
    ...analysis.topicMasteryMap.filter((t) => t.tier === 'Weak' || t.tier === 'Needs Revision'),
    ...analysis.topicMasteryMap.filter((t) => t.tier === 'Improving'),
    ...analysis.topicMasteryMap.filter((t) => t.tier === 'Insufficient Data'),
    ...analysis.topicMasteryMap.filter((t) => t.tier === 'Strong' || t.tier === 'Mastered').slice(0, 2),
  ].slice(0, 6);

  const learningPath: AdaptiveLearningPathStep[] = [];
  if (!analysis.hasSufficientHistory && prioritizedTopics.length === 0) {
    const starterTopic = uploadedDocs[0]?.topics[0] ?? 'Core Foundations';
    const starterDoc = uploadedDocs[0];
    const stepId = `step_${crypto.createHash('sha1').update(`starter:${starterTopic}`).digest('hex').slice(0, 10)}`;
    learningPath.push({
      stepId,
      order: 1,
      topic: starterTopic,
      subject: 'General',
      stage: 'assess',
      currentMastery: null,
      tier: 'Insufficient Data',
      learningObjective: `Establish your baseline mastery on ${starterTopic} with a short diagnostic quiz.`,
      recommendedDifficulty: 'easy',
      suggestedActivity: starterDoc ? 'documents' : 'quizzes',
      activityLabel: starterDoc ? `Review ${starterDoc.title} & Take Quiz` : 'Take Baseline Quiz',
      estimatedMinutes: 15,
      status: existingStepStatus.get(stepId) ?? 'in_progress',
      nextStep: 'Complete 1 quiz or 3 flashcards so LoopLearn AI can personalize your path.',
      priority: 'high',
      ...(starterDoc ? { ragDocumentId: starterDoc.documentId, ragDocumentTitle: starterDoc.title } : {}),
      reason: 'No graded quiz or flashcard history recorded yet.',
    });
  } else {
    prioritizedTopics.forEach((t, idx) => {
      const diffRec = difficultyRecommendations.find((d) => d.topic === t.topic);
      const recDiff = diffRec?.recommendedDifficulty ?? 'easy';
      const normTopic = normalizeKey(t.topic);
      const matchingDoc = uploadedDocs.find(
        (doc) =>
          normalizeKey(doc.title).includes(normTopic) ||
          doc.topics.some((dt) => normalizeKey(dt).includes(normTopic)),
      );

      let suggestedActivity: AdaptiveLearningPathStep['suggestedActivity'] = 'quizzes';
      let activityLabel = `Take ${recDiff.toUpperCase()} Quiz`;
      let stage: AdaptiveCycleStageId = 'practice';
      let duration = 20;

      if (t.tier === 'Weak') {
        suggestedActivity = matchingDoc ? 'documents' : 'ai-tutor';
        activityLabel = matchingDoc ? `Revisit ${matchingDoc.title} & AI Tutor` : 'Clarify in AI Tutor';
        stage = 'learn';
        duration = 25;
      } else if (t.tier === 'Needs Revision') {
        suggestedActivity = t.againHardCount > 0 ? 'flashcards' : 'notes';
        activityLabel = t.againHardCount > 0 ? 'Review Due Flashcards' : 'Generate Revision Notes';
        stage = 'practice';
        duration = 20;
      } else if (t.tier === 'Improving') {
        suggestedActivity = 'quizzes';
        activityLabel = `Run ${recDiff.toUpperCase()} Quiz`;
        stage = 'reassess';
        duration = 15;
      } else if (t.tier === 'Strong' || t.tier === 'Mastered') {
        suggestedActivity = 'quizzes';
        activityLabel = `Challenge (${recDiff.toUpperCase()} Quiz)`;
        stage = 'improve';
        duration = 15;
      }

      const stepId = `step_${crypto
        .createHash('sha1')
        .update(`${t.topicKey}:${suggestedActivity}`)
        .digest('hex')
        .slice(0, 10)}`;

      const defaultStatus: AdaptiveLearningPathStep['status'] =
        idx === 0 ? 'in_progress' : 'upcoming';

      learningPath.push({
        stepId,
        order: idx + 1,
        topic: t.topic,
        subject: t.subject,
        stage,
        currentMastery: t.masteryScore,
        tier: t.tier,
        learningObjective:
          t.tier === 'Weak'
            ? `Rebuild foundational intuition in ${t.topic} before advancing quiz difficulty.`
            : t.tier === 'Strong' || t.tier === 'Mastered'
              ? `Maintain retention in ${t.topic} and test edge cases at ${recDiff} level.`
              : `Strengthen ${t.topic} accuracy from ${t.masteryScore ?? 50}% toward Strong mastery.`,
        recommendedDifficulty: recDiff,
        suggestedActivity,
        activityLabel,
        estimatedMinutes: duration,
        status: existingStepStatus.get(stepId) ?? defaultStatus,
        nextStep:
          t.tier === 'Weak'
            ? `After reviewing ${t.topic}, take an ${recDiff} quiz to verify improvement.`
            : `Review spaced flashcards after completing this step.`,
        priority: t.tier === 'Weak' || t.tier === 'Needs Revision' ? 'high' : t.tier === 'Improving' ? 'medium' : 'low',
        ...(matchingDoc
          ? { ragDocumentId: matchingDoc.documentId, ragDocumentTitle: matchingDoc.title }
          : {}),
        reason: t.classificationReason ?? t.evidenceSummary,
      });
    });
  }

  // Optional Gemini objective enrichment with graceful fallback
  let aiSummary = !analysis.hasSufficientHistory
    ? 'Complete at least 1 quiz or flashcard review session to unlock a personalized adaptive path.'
    : `Current level: ${resolveLearningLevel(analysis.hasSufficientHistory, analysis.currentMastery)}. Prioritizing ${analysis.weaknesses.length} weak/revision topic(s) with gradual difficulty calibration.`;
  let generatedWithGemini = false;
  let fallbackReason: string | undefined;

  if (options.includeAiSummary !== false && isGeminiConfigured() && analysis.hasSufficientHistory) {
    try {
      const prompt = `Student Adaptive Learning Telemetry:
Level: ${resolveLearningLevel(analysis.hasSufficientHistory, analysis.currentMastery)}
Overall Mastery: ${analysis.currentMastery ?? 'N/A'}%
Topics: ${JSON.stringify(
        learningPath.map((s) => ({
          topic: s.topic,
          tier: s.tier,
          mastery: s.currentMastery,
          recommendedDifficulty: s.recommendedDifficulty,
        })),
      )}
Weaknesses: ${JSON.stringify(analysis.weaknesses.slice(0, 4))}

Return JSON:
{
  "aiSummary": "2 concise sentences grounded strictly in these topics and numbers",
  "objectives": [{ "topic": string, "learningObjective": "1 concrete learning objective" }]
}`;
      const ai = await generateStructuredJson<GeminiAdaptivePathPayload>(
        prompt,
        'You are LoopLearn AI Adaptive Engine. Never invent scores or topics not provided.',
      );
      if (ai.aiSummary) {
        aiSummary = ai.aiSummary;
        generatedWithGemini = true;
      }
      if (Array.isArray(ai.objectives)) {
        for (const obj of ai.objectives) {
          const match = learningPath.find(
            (s) => s.topic.toLowerCase() === String(obj.topic ?? '').toLowerCase(),
          );
          if (match && obj.learningObjective) {
            match.learningObjective = obj.learningObjective;
          }
        }
      }
    } catch (err) {
      fallbackReason = err instanceof Error ? err.message : 'Gemini temporarily unavailable';
      console.warn(`[AdaptiveLearning] Gemini summary fallback: ${fallbackReason}`);
    }
  } else if (!isGeminiConfigured()) {
    fallbackReason = 'Gemini API key is not configured.';
  }

  const completedTasksCount = learningPath.filter((s) => s.status === 'completed').length;
  const pendingTasksCount = learningPath.length - completedTasksCount;
  const nextRecommendedActivity =
    learningPath.find((s) => s.status !== 'completed') ?? learningPath[0] ?? null;

  const { activeStage, stages } = buildCycleStages(
    analysis.hasSufficientHistory,
    analysis.weaknesses.length,
    completedTasksCount,
    learningPath.length,
    analysis.improvementPoints,
  );

  const plan: AdaptiveLearningPlanResponse = stripUndefinedDeep({
    uid,
    hasSufficientHistory: analysis.hasSufficientHistory,
    ...(analysis.insufficientDataReason ? { insufficientDataReason: analysis.insufficientDataReason } : {}),
    currentLevel: resolveLearningLevel(analysis.hasSufficientHistory, analysis.currentMastery),
    overallMastery: analysis.currentMastery,
    overallRecommendedDifficulty: overallRecDiff,
    activeStage,
    cycleStages: stages,
    difficultyRecommendations,
    learningPath,
    weakTopicPriorities: analysis.weaknesses,
    revisionSchedule,
    completedTasksCount,
    pendingTasksCount,
    nextRecommendedActivity,
    aiSummary,
    generatedWithGemini,
    ...(fallbackReason ? { fallbackReason } : {}),
    timeline: analysis.timeline,
    lastUpdatedAt: nowIso,
  });

  await db.collection('adaptivePlans').doc(uid).set(
    stripUndefinedDeep({
      uid,
      ownerUid: uid,
      userId: uid,
      plan,
      updatedAt: nowIso,
    }),
  );

  return plan;
}

export async function getOrComputeAdaptivePlan(uid: string): Promise<AdaptiveLearningPlanResponse> {
  const db = requireFirestoreClient();
  const snap = await db.collection('adaptivePlans').doc(uid).get();
  if (snap.exists) {
    const data = snap.data() as StoredAdaptivePlanDoc;
    if (data?.plan && data.ownerUid === uid) {
      return data.plan;
    }
  }
  return computeAndPersistAdaptivePlan(uid, { includeAiSummary: false });
}

export async function updateAdaptiveStepStatus(
  uid: string,
  stepId: string,
  status: 'completed' | 'in_progress' | 'upcoming',
): Promise<AdaptiveLearningPlanResponse> {
  const db = requireFirestoreClient();
  const plan = await getOrComputeAdaptivePlan(uid);
  const target = plan.learningPath.find((s) => s.stepId === stepId);
  if (!target) {
    throw new Error('Adaptive learning path step not found.');
  }
  target.status = status;
  plan.completedTasksCount = plan.learningPath.filter((s) => s.status === 'completed').length;
  plan.pendingTasksCount = plan.learningPath.length - plan.completedTasksCount;
  plan.nextRecommendedActivity =
    plan.learningPath.find((s) => s.status !== 'completed') ?? plan.learningPath[0] ?? null;
  plan.lastUpdatedAt = new Date().toISOString();

  await db.collection('adaptivePlans').doc(uid).set(
    stripUndefinedDeep({
      uid,
      ownerUid: uid,
      userId: uid,
      plan,
      updatedAt: plan.lastUpdatedAt,
    }),
  );
  return plan;
}
