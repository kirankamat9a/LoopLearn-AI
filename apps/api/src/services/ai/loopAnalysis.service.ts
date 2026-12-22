import crypto from 'node:crypto';
import type {
  FlashcardRecord,
  FlashcardReviewLog,
  IncorrectAnswerRecord,
  LearningSessionRecord,
  LoopAiFeedbackReport,
  LoopIntelligenceAnalysisResponse,
  LoopModuleRecommendation,
  LoopModuleSourceStats,
  LoopProgressTimelinePoint,
  LoopTopicAnalysis,
  LoopWeaknessEvidence,
  QuizDifficulty,
  QuizResultRecord,
  RagDocumentRecord,
  RevisionTaskItem,
  SpacedRepetitionRating,
  StudentPerformanceDocument,
  StudyNoteDocument,
  TopicMasteryTier,
} from '@looplearn/shared';
import { env, isGeminiConfigured } from '../../config/env.js';
import { assertOwnership } from '../../middleware/auth.js';
import { requireFirestoreClient } from '../firebase/admin.js';
import { generateStructuredJson } from './gemini.service.js';

interface TopicAccumulator {
  topicKey: string;
  topic: string;
  subject: string;
  quizCorrect: number;
  quizTotal: number;
  quizAttempts: number;
  quizAccuraciesChrono: Array<{ at: string; accuracy: number }>;
  repeatedIncorrectCount: number;
  flashcardReviewsCount: number;
  flashcardKnownCount: number;
  againHardCount: number;
  flashcardRatingsChrono: Array<{ at: string; known: boolean }>;
  revisionCompletedCount: number;
  revisionPendingCount: number;
  notesCount: number;
  documentsCount: number;
  tutorMentionsCount: number;
  lastActivityAt: string | null;
}

interface StoredLoopAnalysisDoc {
  uid: string;
  ownerUid: string;
  userId: string;
  report: LoopIntelligenceAnalysisResponse;
  signature: string;
  updatedAt: string;
}

interface GeminiFeedbackPayload {
  whatDoingWell: string[];
  conceptsNeedingAttention: string[];
  whyStruggling: string;
  whatToStudyNext: string[];
  recommendedPracticeDifficulty: QuizDifficulty;
  suggestedRevisionActivities: string[];
  summaryNarrative: string;
}

function normalizeTopicKey(topic: string): string {
  return topic.trim().toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) out[k] = stripUndefinedDeep(v);
    }
    return out as T;
  }
  return value;
}

function laterIso(a: string | null, b?: string | null): string | null {
  if (!b) return a;
  if (!a) return b;
  return b.localeCompare(a) > 0 ? b : a;
}

function daysBetweenNow(iso: string | null, nowMs: number): number | null {
  if (!iso) return null;
  const parsed = new Date(iso).getTime();
  if (!Number.isFinite(parsed)) return null;
  return Math.max(0, Math.floor((nowMs - parsed) / (24 * 60 * 60 * 1000)));
}

function calibrateDifficulty(score: number | null): QuizDifficulty {
  if (score === null) return 'easy';
  if (score < 40) return 'beginner';
  if (score < 60) return 'easy';
  if (score < 75) return 'medium';
  if (score < 88) return 'hard';
  return 'expert';
}

function getOrCreateAcc(
  map: Map<string, TopicAccumulator>,
  topicRaw: string,
  subjectRaw = 'General Studies',
): TopicAccumulator {
  const cleanTopic = topicRaw.trim() || 'Core Foundations';
  const key = normalizeTopicKey(cleanTopic) || 'core foundations';
  const existing = map.get(key);
  if (existing) {
    if (existing.subject === 'General Studies' && subjectRaw.trim()) {
      existing.subject = subjectRaw.trim();
    }
    return existing;
  }
  const created: TopicAccumulator = {
    topicKey: key,
    topic: cleanTopic,
    subject: subjectRaw.trim() || 'General Studies',
    quizCorrect: 0,
    quizTotal: 0,
    quizAttempts: 0,
    quizAccuraciesChrono: [],
    repeatedIncorrectCount: 0,
    flashcardReviewsCount: 0,
    flashcardKnownCount: 0,
    againHardCount: 0,
    flashcardRatingsChrono: [],
    revisionCompletedCount: 0,
    revisionPendingCount: 0,
    notesCount: 0,
    documentsCount: 0,
    tutorMentionsCount: 0,
    lastActivityAt: null,
  };
  map.set(key, created);
  return created;
}

function buildDiagnosticReasons(
  acc: TopicAccumulator,
  quizAccuracy: number | null,
  flashcardAccuracy: number | null,
  daysSince: number | null,
): string[] {
  const reasons: string[] = [];
  if (quizAccuracy !== null && quizAccuracy < 65) {
    reasons.push(
      `Low quiz accuracy (${quizAccuracy}% across ${acc.quizTotal} question${acc.quizTotal === 1 ? '' : 's'})`,
    );
  }
  if (acc.repeatedIncorrectCount >= 2) {
    reasons.push(`${acc.repeatedIncorrectCount} repeated incorrect answers recorded`);
  }
  if (acc.againHardCount >= 2 || (flashcardAccuracy !== null && flashcardAccuracy < 65)) {
    reasons.push(
      `${acc.againHardCount} Again/Hard flashcard rating(s)${flashcardAccuracy !== null ? ` (${flashcardAccuracy}% recall)` : ''}`,
    );
  }
  if (daysSince !== null && daysSince >= 5 && acc.revisionCompletedCount === 0) {
    reasons.push(`Not revised recently (${daysSince} day${daysSince === 1 ? '' : 's'} since last activity)`);
  }
  if (acc.revisionPendingCount > 0 && (quizAccuracy === null || quizAccuracy < 75)) {
    reasons.push(`${acc.revisionPendingCount} pending spaced-revision task(s)`);
  }
  return reasons;
}

function buildDeterministicFeedbackFallback(
  analysis: Omit<LoopIntelligenceAnalysisResponse, 'aiFeedback'>,
  fallbackReason: string,
): LoopAiFeedbackReport {
  const strongNames = analysis.strongestTopics.slice(0, 2).map((t) => `${t.topic} (${t.masteryScore}%)`);
  const weakItems = analysis.weaknesses.slice(0, 3);
  const whatDoingWell = !analysis.hasSufficientHistory
    ? ['Your LoopLearn AI workspace is active and ready to record quiz and flashcard telemetry.']
    : strongNames.length > 0
      ? [`Strongest verified performance in ${strongNames.join(', ')}.`]
      : [`Completed ${analysis.moduleSources.quizzesCompleted} quiz(zes) and ${analysis.moduleSources.flashcardsReviewedCount} flashcard review(s).`];

  const conceptsNeedingAttention = weakItems.map(
    (w) => `${w.topic} (${w.masteryScore ?? '—'}%): ${w.reasons[0] ?? w.tier}`,
  );

  const whyStruggling = !analysis.hasSufficientHistory
    ? 'Insufficient graded quiz or flashcard history to diagnose specific struggle patterns yet.'
    : weakItems.length > 0
      ? `Evidence shows recurring gaps in ${weakItems.map((w) => w.topic).join(', ')} (${weakItems[0].reasons[0] ?? 'low accuracy'}).`
      : 'No recurring mistake patterns detected across your recent graded assessments.';

  const whatToStudyNext =
    weakItems.length > 0
      ? weakItems.map((w) => `Review ${w.topic} via AI Tutor or targeted practice`)
      : ['Take a calibrated quiz or review due spaced-repetition flashcards'];

  const recommendedPracticeDifficulty = calibrateDifficulty(analysis.currentMastery);
  const suggestedRevisionActivities =
    analysis.recommendations.slice(0, 3).map((r) => r.title);

  const summaryNarrative = !analysis.hasSufficientHistory
    ? 'Complete at least 1 graded quiz or 2 flashcard reviews so Loop Intelligence can compute verified mastery and personalized guidance.'
    : `Verified mastery is ${analysis.currentMastery ?? '—'}% across ${analysis.topicMasteryMap.filter((t) => t.sufficientData).length} classified topic(s).`;

  return {
    whatDoingWell,
    conceptsNeedingAttention,
    whyStruggling,
    whatToStudyNext,
    recommendedPracticeDifficulty,
    suggestedRevisionActivities,
    summaryNarrative,
    generatedAt: new Date().toISOString(),
    modelUsed: 'deterministic-fallback',
    generatedWithGemini: false,
    fallbackReason,
  };
}

async function generateAiFeedbackReport(
  analysis: Omit<LoopIntelligenceAnalysisResponse, 'aiFeedback'>,
): Promise<LoopAiFeedbackReport> {
  if (!isGeminiConfigured()) {
    return buildDeterministicFeedbackFallback(analysis, 'Gemini API key is not configured.');
  }

  const systemInstruction = `You are LoopLearn AI's Loop Intelligence Engine.
Analyze the authenticated student's verified Firestore telemetry and write concise, honest personalized feedback.
STRICT RULES:
1. Use ONLY the numbers, topic names, and activity counts provided below.
2. NEVER invent quiz scores, mastery percentages, study hours, or activities that are not in the input.
3. If "hasSufficientHistory" is false or a topic is marked "Insufficient Data", state honestly that more quiz or flashcard evidence is needed before diagnosing mastery.
4. Recommended practice difficulty MUST be one of: "beginner", "easy", "medium", "hard", "expert".

Return strictly valid JSON:
{
  "whatDoingWell": string[] (1-3 concrete points grounded in strongest/improving topics or consistent study activity),
  "conceptsNeedingAttention": string[] (0-4 concrete topics requiring focus with reason),
  "whyStruggling": string (1-2 honest sentences explaining observed struggle patterns from mistakes/Again ratings, or note insufficient history if empty),
  "whatToStudyNext": string[] (2-3 actionable next topics/steps),
  "recommendedPracticeDifficulty": "beginner" | "easy" | "medium" | "hard" | "expert",
  "suggestedRevisionActivities": string[] (2-3 targeted revision suggestions),
  "summaryNarrative": string (2-3 sentence encouraging executive summary grounded strictly in observed metrics)
}`;

  const payload = {
    hasSufficientHistory: analysis.hasSufficientHistory,
    currentMastery: analysis.currentMastery,
    previousAccuracy: analysis.previousAccuracy,
    currentAccuracy: analysis.currentAccuracy,
    improvementPoints: analysis.improvementPoints,
    moduleSources: analysis.moduleSources,
    topics: analysis.topicMasteryMap.slice(0, 12).map((t) => ({
      topic: t.topic,
      subject: t.subject,
      tier: t.tier,
      masteryScore: t.masteryScore,
      quizAccuracy: t.quizAccuracy,
      quizAttempts: t.quizAttempts,
      flashcardAccuracy: t.flashcardAccuracy,
      flashcardReviewsCount: t.flashcardReviewsCount,
      againHardCount: t.againHardCount,
      repeatedIncorrectCount: t.repeatedIncorrectCount,
      trendDeltaPoints: t.trendDeltaPoints,
      daysSinceLastActivity: t.daysSinceLastActivity,
    })),
    weaknesses: analysis.weaknesses.slice(0, 6),
  };

  const prompt = `Verified Student Learning Telemetry:\n${JSON.stringify(payload, null, 2)}`;
  try {
    const ai = await generateStructuredJson<GeminiFeedbackPayload>(prompt, systemInstruction);

    const validDiffs: QuizDifficulty[] = ['beginner', 'easy', 'medium', 'hard', 'expert'];
    const recDiff = validDiffs.includes(ai.recommendedPracticeDifficulty)
      ? ai.recommendedPracticeDifficulty
      : calibrateDifficulty(analysis.currentMastery);

    return {
      whatDoingWell: Array.isArray(ai.whatDoingWell) ? ai.whatDoingWell.slice(0, 4) : [],
      conceptsNeedingAttention: Array.isArray(ai.conceptsNeedingAttention)
        ? ai.conceptsNeedingAttention.slice(0, 5)
        : [],
      whyStruggling: ai.whyStruggling || 'Not enough recurring mistake patterns yet.',
      whatToStudyNext: Array.isArray(ai.whatToStudyNext) ? ai.whatToStudyNext.slice(0, 4) : [],
      recommendedPracticeDifficulty: recDiff,
      suggestedRevisionActivities: Array.isArray(ai.suggestedRevisionActivities)
        ? ai.suggestedRevisionActivities.slice(0, 4)
        : [],
      summaryNarrative: ai.summaryNarrative || 'Learning profile synchronized.',
      generatedAt: new Date().toISOString(),
      modelUsed: env.GEMINI_MODEL,
      generatedWithGemini: true,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gemini service temporarily unavailable';
    console.warn(`[LoopAnalysis] Gemini feedback unavailable, using deterministic fallback: ${msg}`);
    return buildDeterministicFeedbackFallback(analysis, msg);
  }
}

function buildRecommendations(
  topics: LoopTopicAnalysis[],
  weaknesses: LoopWeaknessEvidence[],
  moduleSources: LoopModuleSourceStats,
  hasSufficientHistory: boolean,
): LoopModuleRecommendation[] {
  if (!hasSufficientHistory) {
    return [
      {
        id: 'rec-start-quiz',
        module: 'quizzes',
        title: 'Take a Baseline Diagnostic Quiz',
        topic: moduleSources.documentTopics[0] || moduleSources.tutorTopics[0] || 'Core Foundations',
        difficulty: 'easy',
        reason: 'Insufficient graded quiz/flashcard history yet — complete 1 short quiz so Loop Intelligence can classify mastery accurately.',
        priority: 'high',
      },
      {
        id: 'rec-start-tutor',
        module: 'ai-tutor',
        title: 'Ask AI Tutor a Concept Question',
        topic: moduleSources.documentTopics[0] || 'Core Foundations',
        reason: 'Build your first guided study session to personalize upcoming practice recommendations.',
        priority: 'medium',
      },
      {
        id: 'rec-start-flashcards',
        module: 'flashcards',
        title: 'Generate & Review First Flashcards',
        topic: moduleSources.documentTopics[0] || 'Core Foundations',
        reason: 'SM-2 card ratings feed retention accuracy directly into your closed-loop mastery model.',
        priority: 'medium',
      },
    ];
  }

  const recs: LoopModuleRecommendation[] = [];
  const primaryWeak = weaknesses[0] ?? topics.find((t) => t.tier === 'Needs Revision' || t.tier === 'Weak');
  const fallbackTopic = primaryWeak?.topic ?? topics[0]?.topic ?? 'Core Foundations';
  const primaryScore = primaryWeak?.masteryScore ?? topics[0]?.masteryScore ?? null;
  const calibrated = calibrateDifficulty(primaryScore);

  if (primaryWeak) {
    recs.push({
      id: `rec-tutor-${normalizeTopicKey(primaryWeak.topic)}`,
      module: 'ai-tutor',
      title: `Clarify ${primaryWeak.topic} with AI Tutor`,
      topic: primaryWeak.topic,
      reason: primaryWeak.reasons[0] || `Mastery is ${primaryWeak.masteryScore ?? 'low'}% (${primaryWeak.tier}).`,
      priority: 'high',
    });

    recs.push({
      id: `rec-notes-${normalizeTopicKey(primaryWeak.topic)}`,
      module: 'notes',
      title: `Generate Exam Notes for ${primaryWeak.topic}`,
      topic: primaryWeak.topic,
      reason: `Structured revision notes help close recurring gaps in ${primaryWeak.topic}.`,
      priority: 'medium',
    });

    if (moduleSources.documentsCount > 0) {
      recs.push({
        id: `rec-doc-${normalizeTopicKey(primaryWeak.topic)}`,
        module: 'documents',
        title: `Revisit PDF Material for ${primaryWeak.topic}`,
        topic: primaryWeak.topic,
        reason: `Review source pages in your ${moduleSources.documentsCount} uploaded PDF(s) to reinforce fundamentals.`,
        priority: 'medium',
      });
    }
  }

  recs.push({
    id: `rec-quiz-${normalizeTopicKey(fallbackTopic)}`,
    module: 'quizzes',
    title: `Run ${calibrated.toUpperCase()} Quiz on ${fallbackTopic}`,
    topic: fallbackTopic,
    difficulty: calibrated,
    reason: `Difficulty calibrated to ${calibrated} based on your ${primaryScore ?? 50}% verified topic performance.`,
    priority: primaryWeak ? 'high' : 'medium',
  });

  const strongTopic = topics.find((t) => t.sufficientData && (t.tier === 'Strong' || t.tier === 'Mastered'));
  if (strongTopic && normalizeTopicKey(strongTopic.topic) !== normalizeTopicKey(fallbackTopic)) {
    const challengeDiff: QuizDifficulty = strongTopic.tier === 'Mastered' ? 'expert' : 'hard';
    recs.push({
      id: `rec-challenge-${normalizeTopicKey(strongTopic.topic)}`,
      module: 'quizzes',
      title: `Attempt ${challengeDiff.toUpperCase()} Quiz on ${strongTopic.topic}`,
      topic: strongTopic.topic,
      difficulty: challengeDiff,
      reason: `Strong mastery (${strongTopic.masteryScore}%) qualifies ${strongTopic.topic} for ${challengeDiff}-level questions.`,
      priority: 'low',
    });
  }

  const needsFlashcardPractice =
    topics.find((t) => t.againHardCount > 0) ?? topics.find((t) => t.tier !== 'Mastered');
  if (needsFlashcardPractice || moduleSources.flashcardsTotal > 0) {
    const fcTopic = needsFlashcardPractice?.topic ?? fallbackTopic;
    recs.push({
      id: `rec-fc-${normalizeTopicKey(fcTopic)}`,
      module: 'flashcards',
      title: `Review Spaced Flashcards on ${fcTopic}`,
      topic: fcTopic,
      reason:
        needsFlashcardPractice && needsFlashcardPractice.againHardCount > 0
          ? `${needsFlashcardPractice.againHardCount} Again/Hard ratings flagged ${fcTopic} for active recall.`
          : 'Reinforce active recall and boost SM-2 interval retention.',
      priority: 'medium',
    });
  }

  if (primaryWeak || moduleSources.revisionPendingCount > 0) {
    recs.push({
      id: `rec-rev-${normalizeTopicKey(fallbackTopic)}`,
      module: 'revision',
      title: `Schedule Spaced Revision for ${fallbackTopic}`,
      topic: fallbackTopic,
      reason:
        moduleSources.revisionPendingCount > 0
          ? `${moduleSources.revisionPendingCount} pending revision task(s) await completion.`
          : `Prioritize ${fallbackTopic} in your Revision Planner to lock in long-term retention.`,
      priority: 'medium',
    });
  }

  return recs.slice(0, 6);
}

/**
 * Queries all 6 LoopLearn AI Firestore modules for `uid`, builds deterministic evidence-backed
 * topic mastery & weakness analysis, optionally generates Gemini feedback, and persists
 * a deduplicated snapshot in `learningAnalysis/{uid}`.
 */
export async function computeAndPersistLoopAnalysis(
  uid: string,
  options: {
    includeAiFeedback?: boolean;
    triggerSource?: 'analysis' | 'quiz' | 'flashcard' | 'initial';
  } = {},
): Promise<LoopIntelligenceAnalysisResponse> {
  const db = requireFirestoreClient();
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const triggerSource = options.triggerSource ?? 'analysis';

  const [
    existingAnalysisSnap,
    tutorSnap,
    ragConvSnap,
    sessionsSnap,
    docsSnap,
    notesSnap,
    quizzesSnap,
    perfSnap,
    flashcardsSnap,
    fcReviewsSnap,
    revisionSnap,
  ] = await Promise.all([
    db.collection('learningAnalysis').doc(uid).get(),
    db.collection('users').doc(uid).collection('tutor').get(),
    db.collection('users').doc(uid).collection('rag_conversations').get(),
    db.collection('learningSessions').where('uid', '==', uid).get(),
    db.collection('documents').where('ownerUid', '==', uid).get(),
    db.collection('notes').where('ownerUid', '==', uid).get(),
    db.collection('quizzes').where('uid', '==', uid).get(),
    db.collection('performance').doc(uid).get(),
    db.collection('flashcards').where('ownerUid', '==', uid).get(),
    db.collection('flashcardReviews').where('userId', '==', uid).get(),
    db.collection('revisionTasks').where('uid', '==', uid).get(),
  ]);

  let existingAnalysisDoc: StoredLoopAnalysisDoc | null = null;
  if (existingAnalysisSnap.exists) {
    const raw = existingAnalysisSnap.data() as StoredLoopAnalysisDoc;
    assertOwnership(raw.ownerUid ?? raw.uid, uid, 'learning analysis');
    existingAnalysisDoc = raw;
  }

  const topicMap = new Map<string, TopicAccumulator>();

  // 1. AI Tutor & RAG Tutor conversations
  let tutorQuestionsCount = 0;
  const tutorTopicsSet = new Set<string>();
  for (const d of tutorSnap.docs) {
    const msgs = Array.isArray(d.data()?.messages)
      ? (d.data().messages as Array<{ role?: string; subject?: string; timestamp?: string }>)
      : [];
    for (const m of msgs) {
      if (m.role === 'user') {
        tutorQuestionsCount += 1;
        if (m.subject && m.subject.trim()) {
          const subj = m.subject.trim();
          tutorTopicsSet.add(subj);
          const acc = getOrCreateAcc(topicMap, subj, subj);
          acc.tutorMentionsCount += 1;
          acc.lastActivityAt = laterIso(acc.lastActivityAt, m.timestamp ?? nowIso);
        }
      }
    }
  }
  for (const d of ragConvSnap.docs) {
    const msgs = Array.isArray(d.data()?.messages)
      ? (d.data().messages as Array<{ role?: string; timestamp?: string }>)
      : [];
    for (const m of msgs) {
      if (m.role === 'user') {
        tutorQuestionsCount += 1;
      }
    }
  }

  // Sessions (`learningSessions`)
  const sessions = sessionsSnap.docs.map((d) => d.data() as LearningSessionRecord);
  for (const s of sessions) {
    const topicLabel = s.topic?.trim() || s.subject?.trim();
    if (topicLabel) {
      const acc = getOrCreateAcc(topicMap, topicLabel, s.subject || topicLabel);
      if (s.type === 'tutor') acc.tutorMentionsCount += 1;
      acc.lastActivityAt = laterIso(acc.lastActivityAt, s.endedAt || s.startedAt);
    }
  }

  // 2. My Documents (`documents`)
  const docs = docsSnap.docs.map((d) => d.data() as RagDocumentRecord);
  const documentTopics = Array.from(
    new Set(docs.map((d) => d.title?.trim() || d.fileName?.trim()).filter(Boolean) as string[]),
  );
  for (const doc of docs) {
    const titleTopic = doc.title?.trim() || doc.fileName?.replace(/\.pdf$/i, '').trim();
    if (titleTopic) {
      const acc = getOrCreateAcc(topicMap, titleTopic, doc.folder || 'Documents');
      acc.documentsCount += 1;
      acc.lastActivityAt = laterIso(acc.lastActivityAt, doc.lastOpenedAt || doc.createdAt);
    }
  }

  // 3. Notes Studio (`notes`)
  const notes = notesSnap.docs.map((d) => d.data() as StudyNoteDocument);
  const noteTopics = Array.from(
    new Set(notes.map((n) => n.topic?.trim() || n.documentTitle?.trim() || n.title).filter(Boolean)),
  );
  for (const note of notes) {
    const nTopic = note.topic?.trim() || note.documentTitle?.trim() || note.title;
    if (nTopic) {
      const acc = getOrCreateAcc(topicMap, nTopic, 'Notes Studio');
      acc.notesCount += 1;
      acc.lastActivityAt = laterIso(acc.lastActivityAt, note.updatedAt || note.createdAt);
    }
  }

  // 4. Quiz Arena (`quizzes` + `performance`)
  const quizzes = quizzesSnap.docs
    .map((d) => d.data() as QuizResultRecord)
    .sort((a, b) => (a.completedAt ?? '').localeCompare(b.completedAt ?? ''));

  const perfDoc = perfSnap.exists ? (perfSnap.data() as StudentPerformanceDocument) : null;
  const incorrectList: IncorrectAnswerRecord[] = perfDoc?.recentIncorrectAnswers ?? [];

  for (const q of quizzes) {
    const completedAt = q.completedAt || nowIso;
    if (Array.isArray(q.topicMastery) && q.topicMastery.length > 0) {
      for (const tm of q.topicMastery) {
        const acc = getOrCreateAcc(topicMap, tm.topic, q.subject);
        acc.quizCorrect += tm.correct;
        acc.quizTotal += tm.total;
        acc.quizAttempts += 1;
        acc.quizAccuraciesChrono.push({ at: completedAt, accuracy: tm.accuracy });
        acc.lastActivityAt = laterIso(acc.lastActivityAt, completedAt);
      }
    } else if (q.topic) {
      const acc = getOrCreateAcc(topicMap, q.topic, q.subject);
      acc.quizCorrect += q.correctCount;
      acc.quizTotal += q.correctCount + q.incorrectCount;
      acc.quizAttempts += 1;
      acc.quizAccuraciesChrono.push({ at: completedAt, accuracy: q.accuracy });
      acc.lastActivityAt = laterIso(acc.lastActivityAt, completedAt);
    }

    for (const qr of q.questionResults ?? []) {
      if (!qr.isCorrect) {
        const sub = qr.subtopic?.trim() || q.topic;
        if (sub) {
          const acc = getOrCreateAcc(topicMap, sub, q.subject);
          acc.repeatedIncorrectCount += 1;
        }
      }
    }
  }

  for (const inc of incorrectList) {
    const acc = getOrCreateAcc(topicMap, inc.topic, inc.subject);
    if (acc.repeatedIncorrectCount === 0) {
      acc.repeatedIncorrectCount += 1;
    }
    acc.lastActivityAt = laterIso(acc.lastActivityAt, inc.recordedAt);
  }

  // 5. Flashcards (`flashcards` + `flashcardReviews`)
  const flashcards = flashcardsSnap.docs.map((d) => d.data() as FlashcardRecord);
  const fcReviews = fcReviewsSnap.docs
    .map((d) => d.data() as FlashcardReviewLog)
    .sort((a, b) => (a.reviewedAt ?? '').localeCompare(b.reviewedAt ?? ''));

  const cardById = new Map(flashcards.map((c) => [c.cardId, c]));
  const ratingCounts: Record<SpacedRepetitionRating, number> = {
    again: 0,
    hard: 0,
    good: 0,
    easy: 0,
  };

  for (const card of flashcards) {
    getOrCreateAcc(topicMap, card.topic, card.subject).lastActivityAt = laterIso(
      getOrCreateAcc(topicMap, card.topic, card.subject).lastActivityAt,
      card.lastReviewedAt || card.createdAt,
    );
  }

  for (const rev of fcReviews) {
    ratingCounts[rev.rating] = (ratingCounts[rev.rating] ?? 0) + 1;
    const card = cardById.get(rev.cardId);
    if (card) {
      const acc = getOrCreateAcc(topicMap, card.topic, card.subject);
      acc.flashcardReviewsCount += 1;
      if (rev.known) acc.flashcardKnownCount += 1;
      if (rev.rating === 'again' || rev.rating === 'hard') acc.againHardCount += 1;
      acc.flashcardRatingsChrono.push({ at: rev.reviewedAt, known: rev.known });
      acc.lastActivityAt = laterIso(acc.lastActivityAt, rev.reviewedAt);
    }
  }

  // 6. Revision Planner (`revisionTasks`)
  const revTasks = revisionSnap.docs.map((d) => d.data() as RevisionTaskItem);
  let revCompletedTotal = 0;
  let revPendingTotal = 0;
  for (const task of revTasks) {
    if (task.status === 'completed') revCompletedTotal += 1;
    else revPendingTotal += 1;
    const acc = getOrCreateAcc(topicMap, task.topic, task.subject);
    if (task.status === 'completed') acc.revisionCompletedCount += 1;
    else acc.revisionPendingCount += 1;
    acc.lastActivityAt = laterIso(acc.lastActivityAt, task.completedAt || task.nextReviewAt);
  }

  // Build deterministic topic mastery map
  const topicMasteryMap: LoopTopicAnalysis[] = [];
  const weaknesses: LoopWeaknessEvidence[] = [];

  for (const acc of topicMap.values()) {
    const quizAccuracy =
      acc.quizTotal > 0 ? Math.round((acc.quizCorrect / acc.quizTotal) * 100) : null;
    const flashcardAccuracy =
      acc.flashcardReviewsCount > 0
        ? Math.round((acc.flashcardKnownCount / acc.flashcardReviewsCount) * 100)
        : null;

    const gradedEvidenceCount = acc.quizTotal + acc.flashcardReviewsCount;
    const sufficientData = gradedEvidenceCount >= 2 || acc.quizAttempts >= 1;
    const daysSince = daysBetweenNow(acc.lastActivityAt, nowMs);

    // Trend calculation across chronological quiz or flashcard series (strictly real evidence)
    let recentAccuracy: number | null = null;
    let previousAccuracy: number | null = null;
    let trendDeltaPoints: number | null = null;

    if (acc.quizAccuraciesChrono.length >= 2) {
      const mid = Math.floor(acc.quizAccuraciesChrono.length / 2);
      const early = acc.quizAccuraciesChrono.slice(0, mid);
      const recent = acc.quizAccuraciesChrono.slice(mid);
      previousAccuracy = Math.round(early.reduce((s, e) => s + e.accuracy, 0) / early.length);
      recentAccuracy = Math.round(recent.reduce((s, e) => s + e.accuracy, 0) / recent.length);
      trendDeltaPoints = recentAccuracy - previousAccuracy;
    } else if (acc.flashcardRatingsChrono.length >= 4) {
      const mid = Math.floor(acc.flashcardRatingsChrono.length / 2);
      const early = acc.flashcardRatingsChrono.slice(0, mid);
      const recent = acc.flashcardRatingsChrono.slice(mid);
      previousAccuracy = Math.round((early.filter((r) => r.known).length / early.length) * 100);
      recentAccuracy = Math.round((recent.filter((r) => r.known).length / recent.length) * 100);
      trendDeltaPoints = recentAccuracy - previousAccuracy;
    } else if (quizAccuracy !== null) {
      recentAccuracy = quizAccuracy;
    } else if (flashcardAccuracy !== null) {
      recentAccuracy = flashcardAccuracy;
    }

    let masteryScore: number | null = null;
    let tier: TopicMasteryTier = 'Insufficient Data';

    if (sufficientData) {
      const quizWeight = acc.quizTotal > 0 ? Math.max(2, acc.quizTotal) : 0;
      const fcWeight = acc.flashcardReviewsCount > 0 ? acc.flashcardReviewsCount : 0;
      const denom = quizWeight + fcWeight;
      const weightedBase =
        denom > 0
          ? ((quizAccuracy ?? 0) * quizWeight + (flashcardAccuracy ?? 0) * fcWeight) / denom
          : quizAccuracy ?? flashcardAccuracy ?? 0;

      const revisionBonus = Math.min(5, acc.revisionCompletedCount * 2);
      const penalty = acc.repeatedIncorrectCount >= 3 ? Math.min(8, acc.repeatedIncorrectCount * 2) : 0;
      masteryScore = Math.max(0, Math.min(100, Math.round(weightedBase + revisionBonus - penalty)));

      if (
        masteryScore >= 85 &&
        (recentAccuracy === null || recentAccuracy >= 80) &&
        acc.againHardCount <= 1
      ) {
        tier = 'Mastered';
      } else if (
        masteryScore >= 72 &&
        !(daysSince !== null && daysSince >= 7 && acc.againHardCount >= 2)
      ) {
        tier = 'Strong';
      } else if (
        masteryScore >= 50 &&
        masteryScore < 72 &&
        trendDeltaPoints !== null &&
        trendDeltaPoints >= 6
      ) {
        tier = 'Improving';
      } else if (masteryScore < 45 || (acc.repeatedIncorrectCount >= 2 && masteryScore < 65)) {
        tier = 'Weak';
      } else {
        tier = 'Needs Revision';
      }
    }

    const diagnosticReasons = buildDiagnosticReasons(
      acc,
      quizAccuracy,
      flashcardAccuracy,
      daysSince,
    );

    if (
      sufficientData &&
      (tier === 'Weak' || tier === 'Needs Revision' || diagnosticReasons.length > 0)
    ) {
      weaknesses.push({
        topic: acc.topic,
        subject: acc.subject,
        tier,
        masteryScore,
        severity:
          tier === 'Weak'
            ? 'high'
            : tier === 'Needs Revision'
              ? 'medium'
              : 'watch',
        reasons:
          diagnosticReasons.length > 0
            ? diagnosticReasons
            : [`Classified as ${tier} (${masteryScore}% mastery)`],
      });
    }

    const evidenceParts: string[] = [];
    if (acc.quizAttempts > 0) evidenceParts.push(`${acc.quizAttempts} quiz(zes) · ${quizAccuracy}%`);
    if (acc.flashcardReviewsCount > 0) {
      evidenceParts.push(`${acc.flashcardReviewsCount} card review(s) · ${flashcardAccuracy}%`);
    }
    if (acc.notesCount > 0) evidenceParts.push(`${acc.notesCount} note(s)`);
    if (acc.documentsCount > 0) evidenceParts.push(`${acc.documentsCount} PDF(s)`);
    if (acc.tutorMentionsCount > 0) evidenceParts.push(`${acc.tutorMentionsCount} tutor Q(s)`);
    if (!sufficientData) evidenceParts.push('Need >= 2 graded quiz/flashcard checks to classify');

    const classificationReason = !sufficientData
      ? 'Insufficient graded quiz or flashcard evidence (< 2 checks) to classify mastery reliably.'
      : tier === 'Mastered'
        ? `Sustained high mastery (${masteryScore}%) with zero unresolved error signals.`
        : tier === 'Strong'
          ? `Consistent accuracy (${masteryScore}%) across recorded quizzes/flashcards.`
          : tier === 'Improving'
            ? trendDeltaPoints !== null && trendDeltaPoints >= 8
              ? `Accuracy improved by +${trendDeltaPoints} pts over earlier attempts (now ${masteryScore}%).`
              : `Moderate performance (${masteryScore}%) trending upward.`
            : diagnosticReasons[0] ?? `Mastery at ${masteryScore}% — requires targeted reinforcement.`;

    topicMasteryMap.push({
      topicKey: acc.topicKey,
      topic: acc.topic,
      subject: acc.subject,
      tier,
      sufficientData,
      masteryScore,
      quizAccuracy,
      quizAttempts: acc.quizAttempts,
      quizQuestionsCount: acc.quizTotal,
      recentAccuracy,
      previousAccuracy,
      trendDeltaPoints,
      flashcardAccuracy,
      flashcardReviewsCount: acc.flashcardReviewsCount,
      againHardCount: acc.againHardCount,
      repeatedIncorrectCount: acc.repeatedIncorrectCount,
      revisionCompletedCount: acc.revisionCompletedCount,
      revisionPendingCount: acc.revisionPendingCount,
      notesCount: acc.notesCount,
      documentsCount: acc.documentsCount,
      tutorMentionsCount: acc.tutorMentionsCount,
      daysSinceLastActivity: daysSince,
      lastActivityAt: acc.lastActivityAt,
      evidenceSummary: evidenceParts.join(' · ') || 'No recorded activity',
      classificationReason,
    });
  }

  topicMasteryMap.sort((a, b) => {
    if (a.sufficientData !== b.sufficientData) return a.sufficientData ? -1 : 1;
    return (a.masteryScore ?? 999) - (b.masteryScore ?? 999);
  });

  weaknesses.sort((a, b) => (a.masteryScore ?? 0) - (b.masteryScore ?? 0));

  const classifiedTopics = topicMasteryMap.filter((t) => t.sufficientData && t.masteryScore !== null);
  const hasSufficientHistory = classifiedTopics.length > 0;

  const currentMastery = hasSufficientHistory
    ? Math.round(
        classifiedTopics.reduce((sum, t) => sum + (t.masteryScore ?? 0), 0) /
          classifiedTopics.length,
      )
    : null;

  const quizAvg =
    quizzes.length > 0
      ? Math.round(quizzes.reduce((s, q) => s + q.accuracy, 0) / quizzes.length)
      : null;

  // Chronological previous vs current accuracy without fabricating synthetic deltas
  let previousAccuracy: number | null = null;
  let currentAccuracy: number | null = null;
  let improvementPoints: number | null = null;

  if (quizzes.length >= 2) {
    const mid = Math.floor(quizzes.length / 2);
    const prevQuizzes = quizzes.slice(0, mid);
    const curQuizzes = quizzes.slice(mid);
    previousAccuracy = Math.round(
      prevQuizzes.reduce((s, q) => s + q.accuracy, 0) / prevQuizzes.length,
    );
    currentAccuracy = Math.round(
      curQuizzes.reduce((s, q) => s + q.accuracy, 0) / curQuizzes.length,
    );
    improvementPoints = currentAccuracy - previousAccuracy;
  } else if (fcReviews.length >= 4) {
    const mid = Math.floor(fcReviews.length / 2);
    const earlierFc = fcReviews.slice(0, mid);
    const recentFc = fcReviews.slice(mid);
    previousAccuracy = Math.round((earlierFc.filter((r) => r.known).length / earlierFc.length) * 100);
    currentAccuracy = Math.round((recentFc.filter((r) => r.known).length / recentFc.length) * 100);
    improvementPoints = currentAccuracy - previousAccuracy;
  } else if (quizzes.length === 1) {
    currentAccuracy = quizzes[0].accuracy;
  } else if (fcReviews.length > 0) {
    currentAccuracy = Math.round((fcReviews.filter((r) => r.known).length / fcReviews.length) * 100);
  }

  const strongestTopics = classifiedTopics
    .filter((t) => (t.masteryScore ?? 0) >= 72)
    .sort((a, b) => (b.masteryScore ?? 0) - (a.masteryScore ?? 0))
    .slice(0, 5)
    .map((t) => ({
      topic: t.topic,
      subject: t.subject,
      masteryScore: t.masteryScore!,
    }));

  const weakestTopics = weaknesses.slice(0, 5).map((w) => ({
    topic: w.topic,
    subject: w.subject,
    masteryScore: w.masteryScore ?? 0,
    reason: w.reasons[0] || `Classified as ${w.tier}`,
  }));

  const recentlyImprovedConcepts = classifiedTopics
    .filter((t) => t.trendDeltaPoints !== null && t.trendDeltaPoints >= 5)
    .sort((a, b) => (b.trendDeltaPoints ?? 0) - (a.trendDeltaPoints ?? 0))
    .slice(0, 5)
    .map((t) => ({
      topic: t.topic,
      deltaPoints: t.trendDeltaPoints!,
      currentMastery: t.masteryScore!,
    }));

  const decliningTopics = classifiedTopics
    .filter((t) => t.trendDeltaPoints !== null && t.trendDeltaPoints <= -5)
    .sort((a, b) => (a.trendDeltaPoints ?? 0) - (b.trendDeltaPoints ?? 0))
    .slice(0, 5)
    .map((t) => ({
      topic: t.topic,
      deltaPoints: t.trendDeltaPoints!,
      currentMastery: t.masteryScore!,
    }));

  const topicsRequiringAttention = classifiedTopics
    .filter((t) => t.tier === 'Weak' || t.tier === 'Needs Revision')
    .slice(0, 6)
    .map((t) => ({
      topic: t.topic,
      tier: t.tier,
      reason: t.evidenceSummary,
    }));

  const moduleSources: LoopModuleSourceStats = {
    tutorQuestionsCount,
    tutorTopics: Array.from(tutorTopicsSet).slice(0, 8),
    documentsCount: docs.length,
    documentTopics: documentTopics.slice(0, 8),
    notesCount: notes.length,
    noteTopics: noteTopics.slice(0, 8),
    quizzesCompleted: quizzes.length,
    quizAverageAccuracy: quizAvg,
    flashcardsTotal: flashcards.length,
    flashcardsReviewedCount: fcReviews.length,
    flashcardsMasteredCount: flashcards.filter((c) => c.learningStatus === 'mastered').length,
    flashcardRatings: ratingCounts,
    revisionCompletedCount: revCompletedTotal,
    revisionPendingCount: revPendingTotal,
    learningSessionsCount: sessions.length,
  };

  const recommendations = buildRecommendations(
    topicMasteryMap,
    weaknesses,
    moduleSources,
    hasSufficientHistory,
  );

  // Deduplicated progress timeline persisted across recalculations
  const prevTimeline: LoopProgressTimelinePoint[] =
    existingAnalysisDoc?.report?.timeline ?? [];

  const signature = crypto
    .createHash('sha256')
    .update(
      JSON.stringify({
        currentMastery,
        currentAccuracy,
        quizzesCompleted: quizzes.length,
        flashcardsMastered: moduleSources.flashcardsMasteredCount,
        weakCount: weaknesses.length,
      }),
    )
    .digest('hex')
    .slice(0, 16);

  const shouldAppendTimeline =
    prevTimeline.length === 0 || existingAnalysisDoc?.signature !== signature;

  const timeline: LoopProgressTimelinePoint[] = shouldAppendTimeline
    ? [
        ...prevTimeline,
        {
          checkpointId: `chk_${nowMs}`,
          label: new Date(nowMs).toLocaleDateString([], { month: 'short', day: 'numeric' }),
          recordedAt: nowIso,
          overallMastery: currentMastery,
          currentAccuracy,
          quizzesCompleted: quizzes.length,
          flashcardsMastered: moduleSources.flashcardsMasteredCount,
          weakTopicsCount: weaknesses.length,
          triggerSource,
        },
      ].slice(-25)
    : prevTimeline;

  const baseReport: Omit<LoopIntelligenceAnalysisResponse, 'aiFeedback'> = {
    uid,
    hasSufficientHistory,
    ...(hasSufficientHistory
      ? {}
      : {
          insufficientDataReason:
            'No sufficient graded quiz or flashcard history recorded yet. Complete a quiz or review flashcards so Loop Intelligence can classify mastery accurately.',
        }),
    currentMastery,
    previousAccuracy,
    currentAccuracy,
    improvementPoints,
    strongestTopics,
    weakestTopics,
    recentlyImprovedConcepts,
    decliningTopics,
    topicsRequiringAttention,
    moduleSources,
    topicMasteryMap,
    weaknesses,
    recommendations,
    timeline,
    lastCalculatedAt: nowIso,
    triggerSource,
  };

  let aiFeedback: LoopAiFeedbackReport | null =
    existingAnalysisDoc?.report?.aiFeedback ?? null;

  if (options.includeAiFeedback) {
    aiFeedback = await generateAiFeedbackReport(baseReport);
  }

  const fullReport: LoopIntelligenceAnalysisResponse = stripUndefinedDeep({
    ...baseReport,
    aiFeedback,
  });

  const docPayload: StoredLoopAnalysisDoc = stripUndefinedDeep({
    uid,
    ownerUid: uid,
    userId: uid,
    report: fullReport,
    signature,
    updatedAt: nowIso,
  });

  await db.collection('learningAnalysis').doc(uid).set(docPayload);
  return fullReport;
}

export async function getOrComputeLoopAnalysis(
  uid: string,
): Promise<LoopIntelligenceAnalysisResponse> {
  return computeAndPersistLoopAnalysis(uid, {
    includeAiFeedback: false,
    triggerSource: 'analysis',
  });
}
