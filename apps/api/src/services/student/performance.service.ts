import crypto from 'node:crypto';
import type {
  AchievementRecord,
  IncorrectAnswerRecord,
  LearningSessionRecord,
  QuizResultRecord,
  RagDocumentRecord,
  RevisionTaskItem,
  StudentPerformanceDocument,
  TopicPerformanceRecord,
  WeakConceptItem,
} from '@looplearn/shared';
import { AppError } from '../../errors/AppError.js';
import { assertOwnership } from '../../middleware/auth.js';
import { computeAndPersistLoopAnalysis } from '../ai/loopAnalysis.service.js';
import { requireFirestoreClient } from '../firebase/admin.js';

function stripUndefinedFields<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedFields(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const clean: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        clean[k] = stripUndefinedFields(v);
      }
    }
    return clean as T;
  }
  return value;
}

function topicKey(subject: string, topic: string): string {
  return `${subject.trim().toLowerCase()}::${topic.trim().toLowerCase()}`
    .replace(/[^a-z0-9:]+/g, '_')
    .slice(0, 100);
}

function deriveWeakConcepts(
  topicMap: Record<string, TopicPerformanceRecord>,
): WeakConceptItem[] {
  return Object.entries(topicMap)
    .filter(([, item]) => item.mastery < 70 || item.accuracy < 70 || item.incorrectCount >= 2)
    .sort(([, a], [, b]) => a.mastery - b.mastery || b.incorrectCount - a.incorrectCount)
    .slice(0, 12)
    .map(([key, item]) => ({
      id: key,
      topic: item.topic,
      subject: item.subject,
      mastery: item.mastery,
      errorPattern:
        item.lastErrorPattern ??
        `${item.incorrectCount} mistake(s) recorded · ${item.accuracy}% accuracy`,
    }));
}

function recomputePerformanceAggregates(
  doc: StudentPerformanceDocument,
  now: string,
): StudentPerformanceDocument {
  const nodes = Object.values(doc.topicPerformance);
  const overallMastery =
    nodes.length > 0
      ? Math.round(nodes.reduce((sum, n) => sum + n.mastery, 0) / nodes.length)
      : doc.overallMastery;
  const averageAccuracy =
    nodes.length > 0
      ? Math.round(nodes.reduce((sum, n) => sum + n.accuracy, 0) / nodes.length)
      : doc.averageAccuracy;

  return {
    ...doc,
    overallMastery,
    averageAccuracy,
    weakConcepts: deriveWeakConcepts(doc.topicPerformance),
    updatedAt: now,
  };
}

function emptyPerformanceDoc(uid: string, now: string): StudentPerformanceDocument {
  return {
    uid,
    overallMastery: 0,
    averageAccuracy: 0,
    quizzesCompleted: 0,
    totalStudyMinutes: 0,
    topicPerformance: {},
    weakConcepts: [],
    recentIncorrectAnswers: [],
    updatedAt: now,
  };
}

async function readOrInitPerformance(uid: string): Promise<StudentPerformanceDocument> {
  const db = requireFirestoreClient();
  const snap = await db.collection('performance').doc(uid).get();
  if (!snap.exists) {
    return emptyPerformanceDoc(uid, new Date().toISOString());
  }
  return snap.data() as StudentPerformanceDocument;
}

export async function getStudentPerformance(
  uid: string,
): Promise<StudentPerformanceDocument | null> {
  const db = requireFirestoreClient();
  const snap = await db.collection('performance').doc(uid).get();
  if (!snap.exists) {
    return null;
  }
  const data = snap.data() as StudentPerformanceDocument;
  assertOwnership(data.uid, uid, 'performance profile');
  return data;
}

export async function getWeakConcepts(uid: string): Promise<WeakConceptItem[]> {
  const perf = await getStudentPerformance(uid);
  return perf?.weakConcepts ?? [];
}

/**
 * Saves a completed quiz result to `quizzes/{attemptId}` scoped to `uid`,
 * updates topic-wise accuracy, incorrect answers, mastery levels, and weak concepts
 * in `performance/{uid}`, logs a session in `learningSessions`, and evaluates achievements.
 */
export async function saveQuizScore(
  uid: string,
  quizResult: QuizResultRecord,
): Promise<{
  quiz: QuizResultRecord & { uid: string };
  performance: StudentPerformanceDocument;
  unlockedAchievements: AchievementRecord[];
}> {
  const db = requireFirestoreClient();
  const now = new Date().toISOString();

  const existingQuizSnap = await db.collection('quizzes').doc(quizResult.attemptId).get();
  if (existingQuizSnap.exists) {
    const existingOwner = (existingQuizSnap.data() as { uid?: string })?.uid;
    assertOwnership(existingOwner, uid, 'quiz attempt');
  }

  // Prevent duplicate submissions of the same generated quizId by the same student
  const sameQuizSnap = await db.collection('quizzes').where('quizId', '==', quizResult.quizId).get();
  const duplicateForUser = sameQuizSnap.docs.find((d) => {
    const data = d.data() as { uid?: string; attemptId?: string };
    return data.uid === uid && data.attemptId !== quizResult.attemptId;
  });
  if (duplicateForUser) {
    throw new AppError(
      409,
      'DUPLICATE_QUIZ_SUBMISSION',
      'This quiz has already been submitted and evaluated.',
    );
  }

  const quizDoc = stripUndefinedFields({
    ...quizResult,
    uid,
    userId: uid,
    sourceDocumentId: quizResult.documentId,
    questions: quizResult.questionResults.map((q) => ({
      questionId: q.questionId,
      subtopic: q.subtopic,
      type: q.type,
      prompt: q.prompt,
      ...(q.sourcePage ? { sourcePage: q.sourcePage } : {}),
    })),
    studentAnswers: quizResult.questionResults.map((q) => ({
      questionId: q.questionId,
      userAnswer: q.userAnswer,
    })),
    correctAnswers: quizResult.questionResults.map((q) => ({
      questionId: q.questionId,
      correctAnswer: q.correctAnswer,
    })),
    score: quizResult.totalScore,
    completionDate: quizResult.completedAt,
  }) as QuizResultRecord & { uid: string };
  await db.collection('quizzes').doc(quizResult.attemptId).set(quizDoc, { merge: true });

  const perf = await readOrInitPerformance(uid);
  const topicPerfMap: Record<string, TopicPerformanceRecord> = {
    ...perf.topicPerformance,
  };

  // Update per-subtopic breakdown plus overall quiz topic
  const breakdowns =
    quizResult.topicMastery.length > 0
      ? quizResult.topicMastery
      : [
          {
            topic: quizResult.topic,
            correct: quizResult.correctCount,
            total: Math.max(1, quizResult.correctCount + quizResult.incorrectCount),
            accuracy: quizResult.accuracy,
          },
        ];

  for (const item of breakdowns) {
    const key = topicKey(quizResult.subject, item.topic);
    const prev = topicPerfMap[key];
    const prevAttempts = prev?.attempts ?? 0;
    const prevCorrect = prev?.correctCount ?? 0;
    const prevIncorrect = prev?.incorrectCount ?? 0;

    const totalCorrect = prevCorrect + item.correct;
    const totalIncorrect = prevIncorrect + Math.max(0, item.total - item.correct);
    const totalAttempts = prevAttempts + item.total;
    const combinedAccuracy =
      totalAttempts > 0 ? Math.round((totalCorrect / totalAttempts) * 100) : item.accuracy;

    const updatedMastery = prev
      ? Math.round(prev.mastery * 0.45 + item.accuracy * 0.55)
      : item.accuracy;

    topicPerfMap[key] = {
      topic: item.topic,
      subject: quizResult.subject,
      mastery: Math.max(0, Math.min(100, updatedMastery)),
      accuracy: combinedAccuracy,
      attempts: totalAttempts,
      correctCount: totalCorrect,
      incorrectCount: totalIncorrect,
      lastErrorPattern:
        item.accuracy < 70
          ? `Scored ${item.accuracy}% on ${quizResult.topic} (${quizResult.difficulty})`
          : prev?.lastErrorPattern,
      updatedAt: now,
    };
  }

  const incorrectFromQuiz: IncorrectAnswerRecord[] = quizResult.questionResults
    .filter((q) => !q.isCorrect)
    .map((q) => ({
      id: `${quizResult.attemptId}_${q.questionId}`,
      uid,
      topic: q.subtopic || quizResult.topic,
      subject: quizResult.subject,
      prompt: q.prompt,
      userAnswer: q.userAnswer || '(blank)',
      correctAnswer: q.correctAnswer,
      explanation: q.explanation,
      recordedAt: now,
    }));

  const mergedIncorrect = [
    ...incorrectFromQuiz,
    ...perf.recentIncorrectAnswers.filter(
      (existing) => !incorrectFromQuiz.some((inc) => inc.id === existing.id),
    ),
  ].slice(0, 50);

  const studyMinutes = Math.max(1, Math.round(quizResult.timeTakenSeconds / 60));

  const nextPerf = stripUndefinedFields(
    recomputePerformanceAggregates(
      {
        ...perf,
        uid,
        quizzesCompleted: perf.quizzesCompleted + 1,
        totalStudyMinutes: perf.totalStudyMinutes + studyMinutes,
        topicPerformance: topicPerfMap,
        recentIncorrectAnswers: mergedIncorrect,
        updatedAt: now,
      },
      now,
    ),
  );

  await db.collection('performance').doc(uid).set(nextPerf, { merge: true });

  // Log session cleanly into learningSessions
  await saveLearningSession(uid, {
    type: 'quiz',
    subject: quizResult.subject,
    topic: quizResult.topic,
    durationMinutes: studyMinutes,
    notes: `Quiz completed · Accuracy ${quizResult.accuracy}%`,
    startedAt: new Date(Date.now() - quizResult.timeTakenSeconds * 1000).toISOString(),
    endedAt: quizResult.completedAt || now,
  });

  // Unlock real milestone badges
  const unlockedAchievements: AchievementRecord[] = [];
  if (nextPerf.quizzesCompleted >= 1) {
    const firstQuiz = await unlockAchievement(uid, {
      badgeKey: 'first_quiz_completed',
      title: 'First Quiz Milestone',
      description: 'Completed your first dynamically evaluated LoopLearn AI quiz.',
      category: 'quiz',
    });
    if (firstQuiz.newlyUnlocked) unlockedAchievements.push(firstQuiz.achievement);
  }
  if (quizResult.accuracy >= 90) {
    const sharp = await unlockAchievement(uid, {
      badgeKey: 'quiz_precision_90',
      title: 'Precision Scholar (90%+)',
      description: `Achieved ${quizResult.accuracy}% accuracy in ${quizResult.subject}.`,
      category: 'mastery',
    });
    if (sharp.newlyUnlocked) unlockedAchievements.push(sharp.achievement);
  }

  // Trigger persistent Loop Intelligence recalculation with updated quiz telemetry
  await computeAndPersistLoopAnalysis(uid, {
    includeAiFeedback: false,
    triggerSource: 'quiz',
  }).catch(() => {});

  return {
    quiz: quizDoc,
    performance: nextPerf,
    unlockedAchievements,
  };
}

export async function listQuizzes(
  uid: string,
  limitCount = 20,
): Promise<Array<QuizResultRecord & { uid: string }>> {
  const db = requireFirestoreClient();
  const snap = await db.collection('quizzes').where('uid', '==', uid).get();
  const items = snap.docs.map((d) => d.data() as QuizResultRecord & { uid: string });
  return items
    .sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? ''))
    .slice(0, limitCount);
}

export async function getQuizById(
  uid: string,
  attemptId: string,
): Promise<(QuizResultRecord & { uid: string }) | null> {
  const db = requireFirestoreClient();
  const snap = await db.collection('quizzes').doc(attemptId).get();
  if (!snap.exists) {
    return null;
  }
  const data = snap.data() as QuizResultRecord & { uid: string };
  assertOwnership(data.uid, uid, 'quiz attempt');
  return data;
}

export async function recordIncorrectAnswers(
  uid: string,
  input: {
    subject: string;
    topic: string;
    incorrectItems: Array<{
      prompt: string;
      userAnswer: string;
      correctAnswer: string;
      explanation?: string;
    }>;
  },
): Promise<StudentPerformanceDocument> {
  const db = requireFirestoreClient();
  const now = new Date().toISOString();
  const perf = await readOrInitPerformance(uid);

  const records: IncorrectAnswerRecord[] = input.incorrectItems.map((item) => ({
    id: `inc_${crypto.randomUUID().slice(0, 10)}`,
    uid,
    subject: input.subject,
    topic: input.topic,
    prompt: item.prompt,
    userAnswer: item.userAnswer,
    correctAnswer: item.correctAnswer,
    explanation: item.explanation,
    recordedAt: now,
  }));

  const key = topicKey(input.subject, input.topic);
  const existingTopic = perf.topicPerformance[key];
  const prevAttempts = existingTopic?.attempts ?? 0;
  const prevCorrect = existingTopic?.correctCount ?? 0;
  const prevIncorrect = existingTopic?.incorrectCount ?? 0;
  const nextIncorrect = prevIncorrect + records.length;
  const nextAttempts = prevAttempts + records.length;
  const nextAccuracy =
    nextAttempts > 0 ? Math.round((prevCorrect / nextAttempts) * 100) : 0;

  const updatedTopic: TopicPerformanceRecord = {
    topic: input.topic,
    subject: input.subject,
    mastery: Math.max(
      15,
      (existingTopic?.mastery ?? 65) - Math.min(20, records.length * 5),
    ),
    accuracy: nextAccuracy,
    attempts: nextAttempts,
    correctCount: prevCorrect,
    incorrectCount: nextIncorrect,
    lastErrorPattern:
      records[0]?.explanation ?? `Recorded ${records.length} mistake(s) in ${input.topic}`,
    updatedAt: now,
  };

  const nextPerf = recomputePerformanceAggregates(
    {
      ...perf,
      uid,
      topicPerformance: {
        ...perf.topicPerformance,
        [key]: updatedTopic,
      },
      recentIncorrectAnswers: [...records, ...perf.recentIncorrectAnswers].slice(0, 50),
      updatedAt: now,
    },
    now,
  );

  await db.collection('performance').doc(uid).set(nextPerf, { merge: true });
  return nextPerf;
}

export async function updateTopicMastery(
  uid: string,
  input: {
    subject: string;
    topic: string;
    mastery: number;
    accuracy?: number;
    errorPattern?: string;
  },
): Promise<StudentPerformanceDocument> {
  const db = requireFirestoreClient();
  const now = new Date().toISOString();
  const perf = await readOrInitPerformance(uid);
  const key = topicKey(input.subject, input.topic);
  const prev = perf.topicPerformance[key];

  const boundedMastery = Math.max(0, Math.min(100, Math.round(input.mastery)));
  const boundedAccuracy =
    input.accuracy !== undefined
      ? Math.max(0, Math.min(100, Math.round(input.accuracy)))
      : prev?.accuracy ?? boundedMastery;

  const updatedTopic: TopicPerformanceRecord = {
    topic: input.topic,
    subject: input.subject,
    mastery: boundedMastery,
    accuracy: boundedAccuracy,
    attempts: (prev?.attempts ?? 0) + 1,
    correctCount: prev?.correctCount ?? 0,
    incorrectCount: prev?.incorrectCount ?? 0,
    lastErrorPattern: input.errorPattern ?? prev?.lastErrorPattern,
    updatedAt: now,
  };

  const nextPerf = recomputePerformanceAggregates(
    {
      ...perf,
      uid,
      topicPerformance: {
        ...perf.topicPerformance,
        [key]: updatedTopic,
      },
      updatedAt: now,
    },
    now,
  );

  await db.collection('performance').doc(uid).set(nextPerf, { merge: true });
  return nextPerf;
}

export async function saveLearningSession(
  uid: string,
  input: {
    type: LearningSessionRecord['type'];
    subject: string;
    topic: string;
    durationMinutes: number;
    notes?: string;
    startedAt?: string;
    endedAt?: string;
  },
): Promise<LearningSessionRecord> {
  const db = requireFirestoreClient();
  const now = new Date().toISOString();
  const id = `ses_${crypto.randomUUID().slice(0, 12)}`;

  const record: LearningSessionRecord & { userId: string } = {
    id,
    uid,
    userId: uid,
    type: input.type,
    subject: input.subject,
    topic: input.topic,
    durationMinutes: Math.max(1, Math.round(input.durationMinutes)),
    ...(input.notes ? { notes: input.notes } : {}),
    startedAt: input.startedAt ?? now,
    endedAt: input.endedAt ?? now,
    createdAt: now,
  };

  await db.collection('learningSessions').doc(id).set(record);

  const perf = await readOrInitPerformance(uid);
  await db
    .collection('performance')
    .doc(uid)
    .set(
      {
        ...perf,
        uid,
        totalStudyMinutes: perf.totalStudyMinutes + record.durationMinutes,
        updatedAt: now,
      },
      { merge: true },
    );

  return record;
}

export async function listLearningSessions(
  uid: string,
  limitCount = 25,
): Promise<LearningSessionRecord[]> {
  const db = requireFirestoreClient();
  const snap = await db.collection('learningSessions').where('uid', '==', uid).get();
  const items = snap.docs.map((d) => d.data() as LearningSessionRecord);
  return items
    .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''))
    .slice(0, limitCount);
}

export async function getLearningSessionById(
  uid: string,
  sessionId: string,
): Promise<LearningSessionRecord | null> {
  const db = requireFirestoreClient();
  const snap = await db.collection('learningSessions').doc(sessionId).get();
  if (!snap.exists) {
    return null;
  }
  const data = snap.data() as LearningSessionRecord;
  assertOwnership(data.uid, uid, 'learning session');
  return data;
}

export async function upsertRevisionTask(
  uid: string,
  task: RevisionTaskItem,
): Promise<RevisionTaskItem & { uid: string }> {
  const db = requireFirestoreClient();
  const docRef = db.collection('revisionTasks').doc(task.id);
  const existing = await docRef.get();
  if (existing.exists) {
    assertOwnership((existing.data() as { uid?: string })?.uid, uid, 'revision task');
  }

  const record: RevisionTaskItem & { uid: string; updatedAt: string } = {
    ...task,
    uid,
    updatedAt: new Date().toISOString(),
  };

  await docRef.set(record, { merge: true });
  return record;
}

export async function listRevisionTasks(
  uid: string,
): Promise<Array<RevisionTaskItem & { uid: string }>> {
  const db = requireFirestoreClient();
  const snap = await db.collection('revisionTasks').where('uid', '==', uid).get();
  const items = snap.docs.map((d) => d.data() as RevisionTaskItem & { uid: string });
  return items.sort((a, b) => b.priorityScore - a.priorityScore);
}

export async function deleteRevisionTask(uid: string, taskId: string): Promise<boolean> {
  const db = requireFirestoreClient();
  const docRef = db.collection('revisionTasks').doc(taskId);
  const existing = await docRef.get();
  if (!existing.exists) {
    return false;
  }
  assertOwnership((existing.data() as { uid?: string })?.uid, uid, 'revision task');
  await docRef.delete();
  return true;
}

export async function unlockAchievement(
  uid: string,
  input: {
    badgeKey: string;
    title: string;
    description: string;
    category: AchievementRecord['category'];
  },
): Promise<{ achievement: AchievementRecord; newlyUnlocked: boolean }> {
  const db = requireFirestoreClient();
  const docId = `${uid}_${input.badgeKey}`;
  const docRef = db.collection('achievements').doc(docId);
  const existing = await docRef.get();

  if (existing.exists) {
    const data = existing.data() as AchievementRecord;
    assertOwnership(data.uid, uid, 'achievement');
    return { achievement: data, newlyUnlocked: false };
  }

  const achievement: AchievementRecord = {
    id: docId,
    uid,
    badgeKey: input.badgeKey,
    title: input.title,
    description: input.description,
    category: input.category,
    unlockedAt: new Date().toISOString(),
  };

  await docRef.set(achievement);
  return { achievement, newlyUnlocked: true };
}

export async function listAchievements(uid: string): Promise<AchievementRecord[]> {
  const db = requireFirestoreClient();
  const snap = await db.collection('achievements').where('uid', '==', uid).get();
  const items = snap.docs.map((d) => d.data() as AchievementRecord);
  return items.sort((a, b) => (b.unlockedAt ?? '').localeCompare(a.unlockedAt ?? ''));
}

export async function listUserDocuments(uid: string): Promise<RagDocumentRecord[]> {
  const db = requireFirestoreClient();
  const snap = await db.collection('documents').where('ownerUid', '==', uid).get();
  const docs = snap.docs.map((d) => d.data() as RagDocumentRecord);
  return docs.sort((a, b) => (b.lastOpenedAt ?? '').localeCompare(a.lastOpenedAt ?? ''));
}

export async function getUserDocumentById(
  uid: string,
  documentId: string,
): Promise<RagDocumentRecord> {
  const db = requireFirestoreClient();
  const snap = await db.collection('documents').doc(documentId).get();
  if (!snap.exists) {
    throw new AppError(404, 'DOCUMENT_NOT_FOUND', 'Document not found.');
  }
  const data = snap.data() as RagDocumentRecord;
  assertOwnership(data.ownerUid, uid, 'document');
  return data;
}
