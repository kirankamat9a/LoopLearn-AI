import type {
  ActivityLogItem,
  DashboardTelemetry,
  FlashcardRecord,
  FlashcardReviewLog,
  LearningGoalProgressItem,
  LearningModuleItem,
  LearningSessionRecord,
  QuizResultRecord,
  RagConversationRecord,
  RagDocumentRecord,
  RecommendedActionItem,
  RevisionPlanItem,
  RevisionTaskItem,
  StudentProfileDocument,
  StudyNoteDocument,
  SubjectPerformanceItem,
  WeakConceptItem,
  WeeklyActivityPoint,
  WorkflowStageSummary,
} from '@looplearn/shared';
import { getOrComputeLoopAnalysis } from '../ai/loopAnalysis.service.js';
import { requireFirestoreClient } from '../firebase/admin.js';

function dayKey(iso?: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

function formatRelativeTime(iso?: string): string {
  if (!iso) return 'Recently';
  const diffMs = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(diffMs) || diffMs < 0) return 'Just now';
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 2) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days === 1) return 'Yesterday';
  return `${days}d ago`;
}

function computeDateStreak(dateKeys: Set<string>): number {
  if (dateKeys.size === 0) return 0;
  const today = new Date();
  const todayKey = today.toISOString().slice(0, 10);
  const yesterday = new Date(today.getTime() - 86_400_000);
  const yesterdayKey = yesterday.toISOString().slice(0, 10);

  let cursor = dateKeys.has(todayKey)
    ? today
    : dateKeys.has(yesterdayKey)
      ? yesterday
      : null;

  if (!cursor) return 0;

  let streak = 0;
  while (dateKeys.has(cursor.toISOString().slice(0, 10))) {
    streak += 1;
    cursor = new Date(cursor.getTime() - 86_400_000);
  }
  return streak;
}

/**
 * Computes real student dashboard telemetry & 6-stage connected workflow status
 * strictly from Firestore records for `uid`. Never seeds or fabricates demo metrics.
 */
export async function buildRealStudentDashboard(uid: string): Promise<DashboardTelemetry> {
  const db = requireFirestoreClient();
  const nowIso = new Date().toISOString();

  const [
    userSnap,
    docsByOwnerSnap,
    docsByUserSnap,
    legacyDocsSnap,
    tutorSnap,
    ragConvSnap,
    notesSnap,
    flashcardsSnap,
    fcReviewsSnap,
    quizzesSnap,
    userQuizResultsSnap,
    sessionsSnap,
    revisionSnap,
    analysis,
  ] = await Promise.all([
    db.collection('users').doc(uid).get(),
    db.collection('documents').where('ownerUid', '==', uid).get(),
    db.collection('documents').where('userId', '==', uid).get(),
    db.collection('rag_documents').where('ownerUid', '==', uid).get(),
    db.collection('users').doc(uid).collection('tutor').get(),
    db.collection('users').doc(uid).collection('rag_conversations').get(),
    db.collection('notes').where('ownerUid', '==', uid).get(),
    db.collection('flashcards').where('ownerUid', '==', uid).get(),
    db.collection('flashcardReviews').where('userId', '==', uid).get(),
    db.collection('quizzes').where('uid', '==', uid).get(),
    db.collection('users').doc(uid).collection('quiz_results').get(),
    db.collection('learningSessions').where('uid', '==', uid).get(),
    db.collection('revisionTasks').where('uid', '==', uid).get(),
    getOrComputeLoopAnalysis(uid).catch(() => null),
  ]);

  const profile = userSnap.exists ? (userSnap.data() as StudentProfileDocument) : null;
  const docMap = new Map<string, RagDocumentRecord>();
  for (const snap of [legacyDocsSnap, docsByUserSnap, docsByOwnerSnap]) {
    snap.forEach((d) => {
      const rec = d.data() as RagDocumentRecord;
      const id = rec.documentId || d.id;
      docMap.set(id, { ...rec, documentId: id });
    });
  }
  const docs = Array.from(docMap.values());
  const notes = notesSnap.docs.map((d) => d.data() as StudyNoteDocument);
  const flashcards = flashcardsSnap.docs.map((d) => d.data() as FlashcardRecord);
  const fcReviews = fcReviewsSnap.docs.map((d) => d.data() as FlashcardReviewLog);
  const quizMap = new Map<string, QuizResultRecord>();
  for (const snap of [userQuizResultsSnap, quizzesSnap]) {
    snap.forEach((d) => {
      const q = d.data() as QuizResultRecord;
      const id = q.attemptId || d.id;
      quizMap.set(id, { ...q, attemptId: id });
    });
  }
  const quizzes = Array.from(quizMap.values())
    .sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? ''));
  const sessions = sessionsSnap.docs.map((d) => d.data() as LearningSessionRecord);
  const revTasks = revisionSnap.docs.map((d) => d.data() as RevisionTaskItem);
  const ragConvs = ragConvSnap.docs.map((d) => d.data() as RagConversationRecord);

  // Tutor + RAG question counts
  let tutorQuestions = 0;
  let lastTutorAt: string | undefined;
  for (const d of tutorSnap.docs) {
    const data = d.data() as { messages?: Array<{ role?: string; timestamp?: string }>; updatedAt?: string };
    const msgs = Array.isArray(data.messages) ? data.messages : [];
    tutorQuestions += msgs.filter((m) => m.role === 'user').length;
    if (data.updatedAt && (!lastTutorAt || data.updatedAt > lastTutorAt)) {
      lastTutorAt = data.updatedAt;
    }
  }
  let ragQuestions = 0;
  for (const rc of ragConvs) {
    ragQuestions += (rc.messages ?? []).filter((m) => m.role === 'user').length;
    if (rc.updatedAt && (!lastTutorAt || rc.updatedAt > lastTutorAt)) {
      lastTutorAt = rc.updatedAt;
    }
  }
  const totalTutorInteractions = tutorQuestions + ragQuestions;

  // Real learning hours strictly from recorded learningSessions
  const totalMinutes = sessions.reduce((sum, s) => sum + Math.max(0, s.durationMinutes || 0), 0);
  const learningHours =
    totalMinutes === 0
      ? 0
      : totalMinutes < 6
        ? Number((totalMinutes / 60).toFixed(2))
        : Number((totalMinutes / 60).toFixed(1));

  // Quizzes & accuracy strictly from submitted quizzes
  const quizzesCompleted = quizzes.length;
  const averageAccuracy =
    quizzesCompleted > 0
      ? Math.round(quizzes.reduce((sum, q) => sum + (q.accuracy || 0), 0) / quizzesCompleted)
      : analysis?.currentAccuracy ?? 0;

  const hasMasteryData = Boolean(analysis?.hasSufficientHistory || quizzesCompleted > 0);
  const overallMastery = hasMasteryData ? (analysis?.currentMastery ?? averageAccuracy) : 0;

  // Concepts mastered strictly from verified strong/mastered topics + mastered flashcards
  const strongOrMasteredTopics =
    analysis?.topicMasteryMap.filter(
      (t) => t.tier === 'Mastered' || t.tier === 'Strong',
    ).length ?? 0;
  const masteredFlashcards = flashcards.filter((c) => c.learningStatus === 'mastered').length;
  const conceptsMastered = strongOrMasteredTopics > 0 ? strongOrMasteredTopics : masteredFlashcards;

  // Streak strictly from dated activity keys
  const activeDates = new Set<string>();
  sessions.forEach((s) => {
    const k = dayKey(s.endedAt || s.startedAt);
    if (k) activeDates.add(k);
  });
  quizzes.forEach((q) => {
    const k = dayKey(q.completedAt);
    if (k) activeDates.add(k);
  });
  fcReviews.forEach((r) => {
    const k = dayKey(r.reviewedAt);
    if (k) activeDates.add(k);
  });
  docs.forEach((d) => {
    const k = dayKey(d.createdAt || d.lastOpenedAt);
    if (k) activeDates.add(k);
  });
  notes.forEach((n) => {
    const k = dayKey(n.updatedAt || n.createdAt);
    if (k) activeDates.add(k);
  });
  if (lastTutorAt) {
    const k = dayKey(lastTutorAt);
    if (k) activeDates.add(k);
  }
  flashcards.forEach((c) => {
    const k = dayKey(c.lastReviewedAt || c.createdAt);
    if (k) activeDates.add(k);
  });
  const currentStreakDays = computeDateStreak(activeDates);

  // Subject Performance strictly from actual topics/quizzes/sessions
  const subjectAgg = new Map<
    string,
    { masterySum: number; accSum: number; count: number; minutes: number }
  >();
  for (const t of analysis?.topicMasteryMap ?? []) {
    if (!t.sufficientData || t.masteryScore === null) continue;
    const subj = t.subject || 'General';
    const cur = subjectAgg.get(subj) ?? { masterySum: 0, accSum: 0, count: 0, minutes: 0 };
    cur.masterySum += t.masteryScore;
    cur.accSum += t.quizAccuracy ?? t.flashcardAccuracy ?? t.masteryScore;
    cur.count += 1;
    subjectAgg.set(subj, cur);
  }
  for (const s of sessions) {
    if (!s.subject) continue;
    const cur = subjectAgg.get(s.subject);
    if (cur) cur.minutes += s.durationMinutes || 0;
  }

  const subjectPerformance: SubjectPerformanceItem[] = Array.from(subjectAgg.entries()).map(
    ([subject, val]) => ({
      subject,
      mastery: Math.round(val.masterySum / val.count),
      accuracy: Math.round(val.accSum / val.count),
      hoursSpent: Number((val.minutes / 60).toFixed(1)),
    }),
  );

  // Weekly Activity across actual last 7 calendar days (zero when inactive)
  const weeklyActivity: WeeklyActivityPoint[] = [];
  const todayDate = new Date();
  for (let offset = 6; offset >= 0; offset -= 1) {
    const d = new Date(todayDate.getTime() - offset * 86_400_000);
    const dk = d.toISOString().slice(0, 10);
    const dayLabel = d.toLocaleDateString('en-US', { weekday: 'short' });
    const dayMinutes = sessions
      .filter((s) => dayKey(s.endedAt || s.startedAt) === dk)
      .reduce((sum, s) => sum + (s.durationMinutes || 0), 0);
    const dayQuizzes = quizzes.filter((q) => dayKey(q.completedAt) === dk);
    const dayAcc =
      dayQuizzes.length > 0
        ? Math.round(dayQuizzes.reduce((sum, q) => sum + q.accuracy, 0) / dayQuizzes.length)
        : 0;
    weeklyActivity.push({
      day: dayLabel,
      minutes: dayMinutes,
      accuracy: dayAcc,
    });
  }

  // Real Weak Concepts (empty until Loop Analysis detects verified evidence)
  const weakConcepts: WeakConceptItem[] = (analysis?.weaknesses ?? []).map((w, idx) => ({
    id: `weak-${idx + 1}`,
    topic: w.topic,
    subject: w.subject,
    mastery: w.masteryScore ?? 0,
    errorPattern: w.reasons[0] ?? `Classified as ${w.tier}`,
  }));

  // Canonical synchronized subjects from student profile + actual study records
  const subjectSet = new Map<string, string>();
  const registerSubject = (raw?: string | null) => {
    const trimmed = String(raw ?? '').trim();
    if (!trimmed) return;
    const low = trimmed.toLowerCase();
    if (low === 'general' || low === 'documents' || low === 'lectures') return;
    if (!subjectSet.has(low)) subjectSet.set(low, trimmed);
  };
  (profile?.subjects ?? []).forEach(registerSubject);
  (profile?.learningPreferences?.subjects ?? []).forEach(registerSubject);
  (profile?.onboarding?.subjects ?? []).forEach(registerSubject);
  flashcards.forEach((c) => registerSubject(c.subject));
  quizzes.forEach((q) => registerSubject(q.subject));
  sessions.forEach((s) => registerSubject(s.subject));
  const subjects = Array.from(subjectSet.values());

  // Real Continue Learning tracks (only built from real docs, notes, flashcards, or active weak topics)
  const continueLearning: LearningModuleItem[] = [];
  docs.slice(0, 2).forEach((d, idx) => {
    continueLearning.push({
      id: `doc-${d.documentId}`,
      title: d.title || d.fileName || 'Uploaded PDF',
      subject: subjects[0] || d.folder || 'Uploaded Study Material',
      progress: 0,
      statusLabel: d.chunkCount > 0 ? `${d.chunkCount} chunks indexed for RAG` : 'Processing PDF',
      estimatedMinutesLeft: 10 + idx * 5,
      lastTouched: formatRelativeTime(d.lastOpenedAt || d.createdAt),
    });
  });
  weakConcepts.slice(0, 2).forEach((wc) => {
    continueLearning.push({
      id: `weak-mod-${wc.id}`,
      title: wc.topic,
      subject: wc.subject,
      progress: wc.mastery,
      statusLabel: `${wc.mastery}% topic mastery`,
      estimatedMinutesLeft: 15,
      lastTouched: 'Needs revision',
    });
  });

  // Real AI Recommendation & Actions (neutral empty state when no evidence yet)
  const recommendedActions: RecommendedActionItem[] = (analysis?.recommendations ?? [])
    .filter(() => hasMasteryData)
    .slice(0, 4)
    .map((rec) => ({
      id: rec.id,
      title: rec.title,
      reason: rec.reason,
      targetSection: rec.module,
      topic: rec.topic,
      priority: rec.priority === 'high' ? 'high' : 'medium',
    }));

  const aiRecommendation = hasMasteryData && recommendedActions[0]
    ? {
        headline: recommendedActions[0].title,
        detail: recommendedActions[0].reason,
        focusTopic: recommendedActions[0].topic ?? weakConcepts[0]?.topic ?? '',
      }
    : {
        headline: 'No recommendations yet',
        detail:
          docs.length === 0
            ? 'Upload your first study PDF in Stage 01 (My Documents) or complete a quiz to unlock personalized closed-loop guidance.'
            : 'Complete a quiz or flashcard review on your uploaded material so Loop Intelligence can personalize your next step.',
        focusTopic: docs[0]?.title ?? '',
      };

  // Real Upcoming Revision from pending revisionTasks + need_practice flashcards
  const upcomingRevision: RevisionPlanItem[] = revTasks
    .filter((t) => t.status !== 'completed')
    .slice(0, 4)
    .map((t) => ({
      id: t.id,
      topic: t.topic,
      subject: t.subject,
      dueLabel: `${t.scheduledDay} · ${t.durationMinutes}m`,
      retentionRisk: t.priorityScore >= 80 ? 'high' : t.priorityScore >= 55 ? 'moderate' : 'low',
    }));

  // Real Recent Activities strictly from recorded Firestore events
  const rawActivities: Array<ActivityLogItem & { sortAt: string }> = [];
  docs.forEach((d) => {
    rawActivities.push({
      id: `act-doc-${d.documentId}`,
      type: 'document',
      title: `Indexed PDF · ${d.fileName ?? d.title} (${d.pageCount}p, ${d.chunkCount} chunks)`,
      deltaLabel: d.ocrMetadata?.ocrPagesCount ? 'OCR + RAG' : 'Indexed',
      timestamp: formatRelativeTime(d.createdAt),
      sortAt: d.createdAt,
    });
  });
  notes.forEach((n) => {
    rawActivities.push({
      id: `act-note-${n.noteId}`,
      type: 'note',
      title: `Saved Notes · ${n.title}`,
      deltaLabel: n.format,
      timestamp: formatRelativeTime(n.updatedAt || n.createdAt),
      sortAt: n.updatedAt || n.createdAt,
    });
  });
  quizzes.forEach((q) => {
    rawActivities.push({
      id: `act-quiz-${q.attemptId}`,
      type: 'quiz',
      title: `Quiz Arena · ${q.topic} (${q.subject})`,
      deltaLabel: `${q.accuracy}% accuracy`,
      timestamp: formatRelativeTime(q.completedAt),
      sortAt: q.completedAt,
    });
  });
  sessions.forEach((s) => {
    rawActivities.push({
      id: `act-sess-${s.id}`,
      type: s.type === 'quiz' ? 'quiz' : s.type === 'revision' ? 'revision' : s.type === 'notes' ? 'note' : s.type === 'document' ? 'document' : 'tutor',
      title: s.notes || `${s.type} · ${s.topic}`,
      deltaLabel: `${s.durationMinutes}m`,
      timestamp: formatRelativeTime(s.endedAt || s.startedAt),
      sortAt: s.endedAt || s.startedAt,
    });
  });

  fcReviews.forEach((r) => {
    const cardTopic = flashcards.find((c) => c.cardId === r.cardId)?.topic ?? 'Active Recall';
    rawActivities.push({
      id: `act-fc-${r.reviewId}`,
      type: 'revision',
      title: `Flashcard Review · ${cardTopic} (${r.rating})`,
      deltaLabel: r.known ? 'Known' : 'Needs practice',
      timestamp: formatRelativeTime(r.reviewedAt),
      sortAt: r.reviewedAt,
    });
  });
  if (totalTutorInteractions > 0 && lastTutorAt) {
    rawActivities.push({
      id: `act-tutor-latest`,
      type: 'tutor',
      title: `AI Tutor · ${totalTutorInteractions} question${totalTutorInteractions === 1 ? '' : 's'} explored`,
      deltaLabel: 'Active session',
      timestamp: formatRelativeTime(lastTutorAt),
      sortAt: lastTutorAt,
    });
  }

  const recentActivities: ActivityLogItem[] = rawActivities
    .sort((a, b) => (b.sortAt ?? '').localeCompare(a.sortAt ?? ''))
    .slice(0, 8)
    .map(({ sortAt: _s, ...item }) => item);

  // Real Goal Progress strictly bound to student profile goals and actual mastery/session ratios
  const dailyBudget = profile?.onboarding?.dailyStudyMinutes ?? 0;
  const learningGoalProgress: LearningGoalProgressItem[] = (profile?.learningGoals ?? [])
    .slice(0, 4)
    .map((goal, idx) => ({
      id: `goal-${idx + 1}`,
      goal,
      progress: hasMasteryData ? overallMastery : 0,
      targetLabel: dailyBudget > 0 ? `${dailyBudget}m daily target` : 'Based on recorded quizzes & sessions',
    }));

  // Connected 6-Stage End-to-End Personalized Learning Workflow
  const readyDocs = docs.filter((d) => d.chunkCount > 0 && d.processingStatus === 'ready');
  const totalChunks = readyDocs.reduce((sum, d) => sum + (d.chunkCount || 0), 0);

  const workflowStages: WorkflowStageSummary[] = [
    {
      step: 1,
      id: 'documents',
      title: 'My Documents',
      subtitle: 'PDF / OCR + RAG Indexing',
      status:
        readyDocs.length > 0
          ? 'completed'
          : docs.length > 0
            ? 'in_progress'
            : 'not_started',
      metricLabel:
        readyDocs.length > 0
          ? `${readyDocs.length} PDF${readyDocs.length === 1 ? '' : 's'} · ${totalChunks} chunks`
          : docs.length > 0
            ? `${docs.length} uploading / incomplete`
            : 'No PDFs uploaded yet',
      count: readyDocs.length,
      lastActivityAt: docs[0]?.createdAt,
    },
    {
      step: 2,
      id: 'ai-tutor',
      title: 'AI Tutor',
      subtitle: 'RAG-Grounded Explanations',
      status: totalTutorInteractions > 0 ? 'completed' : 'not_started',
      metricLabel:
        totalTutorInteractions > 0
          ? `${totalTutorInteractions} question${totalTutorInteractions === 1 ? '' : 's'} explored`
          : 'No tutor sessions yet',
      count: totalTutorInteractions,
      lastActivityAt: lastTutorAt,
    },
    {
      step: 3,
      id: 'notes',
      title: 'Notes Studio',
      subtitle: 'Summaries & Exam Notes',
      status: notes.length > 0 ? 'completed' : 'not_started',
      metricLabel:
        notes.length > 0
          ? `${notes.length} note${notes.length === 1 ? '' : 's'} saved`
          : 'No study notes yet',
      count: notes.length,
      lastActivityAt: notes[0]?.updatedAt,
    },
    {
      step: 4,
      id: 'flashcards',
      title: 'Flashcards',
      subtitle: 'Active Recall & SM-2',
      status:
        fcReviews.length > 0
          ? 'completed'
          : flashcards.length > 0
            ? 'in_progress'
            : 'not_started',
      metricLabel:
        fcReviews.length > 0
          ? `${flashcards.length} cards · ${fcReviews.length} review${fcReviews.length === 1 ? '' : 's'}`
          : flashcards.length > 0
            ? `${flashcards.length} generated · 0 reviewed`
            : 'No flashcards yet',
      count: fcReviews.length > 0 ? fcReviews.length : flashcards.length,
      lastActivityAt: fcReviews[0]?.reviewedAt ?? flashcards[0]?.createdAt,
    },
    {
      step: 5,
      id: 'quizzes',
      title: 'Quiz Arena',
      subtitle: 'Accuracy & Gap Testing',
      status: quizzesCompleted > 0 ? 'completed' : 'not_started',
      metricLabel:
        quizzesCompleted > 0
          ? `${quizzesCompleted} quiz${quizzesCompleted === 1 ? '' : 'zes'} · ${averageAccuracy}% avg`
          : 'No quizzes taken yet',
      count: quizzesCompleted,
      lastActivityAt: quizzes[0]?.completedAt,
    },
    {
      step: 6,
      id: 'adaptive',
      title: 'Loop Intelligence',
      subtitle: 'Weakness & Next-Step Engine',
      status: hasMasteryData
        ? 'completed'
        : docs.length > 0 || notes.length > 0 || flashcards.length > 0
          ? 'in_progress'
          : 'not_started',
      metricLabel: hasMasteryData
        ? `${weakConcepts.length} weak topic${weakConcepts.length === 1 ? '' : 's'} · ${overallMastery}% mastery`
        : 'Waiting for quiz/card checks',
      count: analysis?.topicMasteryMap.filter((t) => t.sufficientData).length ?? 0,
      lastActivityAt: analysis?.lastCalculatedAt,
    },
  ];

  return {
    overallMastery,
    hasMasteryData,
    learningHours,
    averageAccuracy,
    quizzesCompleted,
    conceptsMastered,
    currentStreakDays,
    subjects,
    aiRecommendation,
    workflowStages,
    continueLearning: continueLearning.slice(0, 4),
    subjectPerformance,
    weeklyActivity,
    weakConcepts,
    recommendedActions,
    upcomingRevision,
    recentActivities,
    learningGoalProgress,
    updatedAt: nowIso,
  };
}
