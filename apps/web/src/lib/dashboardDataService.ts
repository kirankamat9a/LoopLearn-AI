import type {
  DashboardTelemetry,
  StudentProfileDocument,
  WorkflowStageSummary,
} from '@looplearn/shared';
import { apiClient } from './apiClient';

const EMPTY_WORKFLOW_STAGES: WorkflowStageSummary[] = [
  {
    step: 1,
    id: 'documents',
    title: 'My Documents',
    subtitle: 'PDF / OCR + RAG Indexing',
    status: 'not_started',
    metricLabel: 'No PDFs uploaded yet',
    count: 0,
  },
  {
    step: 2,
    id: 'ai-tutor',
    title: 'AI Tutor',
    subtitle: 'RAG-Grounded Explanations',
    status: 'not_started',
    metricLabel: 'No tutor sessions yet',
    count: 0,
  },
  {
    step: 3,
    id: 'notes',
    title: 'Notes Studio',
    subtitle: 'Summaries & Exam Notes',
    status: 'not_started',
    metricLabel: 'No study notes yet',
    count: 0,
  },
  {
    step: 4,
    id: 'flashcards',
    title: 'Flashcards',
    subtitle: 'Active Recall & SM-2',
    status: 'not_started',
    metricLabel: 'No flashcards yet',
    count: 0,
  },
  {
    step: 5,
    id: 'quizzes',
    title: 'Quiz Arena',
    subtitle: 'Accuracy & Gap Testing',
    status: 'not_started',
    metricLabel: 'No quizzes taken yet',
    count: 0,
  },
  {
    step: 6,
    id: 'adaptive',
    title: 'Loop Intelligence',
    subtitle: 'Weakness & Next-Step Engine',
    status: 'not_started',
    metricLabel: 'Waiting for quiz/card checks',
    count: 0,
  },
];

/**
 * Returns an honest zero-state dashboard telemetry structure before real Firestore
 * learning records exist. Never seeds fabricated hours, scores, streaks, or demo subjects.
 */
export function buildInitialTelemetry(
  profile: StudentProfileDocument | null,
): DashboardTelemetry {
  const dailyBudget = profile?.onboarding?.dailyStudyMinutes ?? 0;
  const goals = profile?.learningGoals ?? [];
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

  return {
    overallMastery: 0,
    hasMasteryData: false,
    learningHours: 0,
    averageAccuracy: 0,
    quizzesCompleted: 0,
    conceptsMastered: 0,
    currentStreakDays: 0,
    aiRecommendation: {
      headline: 'No learning activity yet',
      detail:
        'Upload your first PDF in Stage 01 (My Documents) or ask AI Tutor to unlock personalized closed-loop guidance.',
      focusTopic: '',
    },
    workflowStages: EMPTY_WORKFLOW_STAGES,
    continueLearning: [],
    subjectPerformance: [],
    weeklyActivity: days.map((day) => ({ day, minutes: 0, accuracy: 0 })),
    weakConcepts: [],
    recommendedActions: [],
    upcomingRevision: [],
    recentActivities: [],
    learningGoalProgress: goals.slice(0, 4).map((goal, idx) => ({
      id: `goal-${idx + 1}`,
      goal,
      progress: 0,
      targetLabel:
        dailyBudget > 0 ? `${dailyBudget}m daily target` : 'Based on recorded quizzes & sessions',
    })),
    updatedAt: new Date().toISOString(),
  };
}

export async function loadDashboardTelemetry(
  uid: string | undefined,
  profile: StudentProfileDocument | null,
): Promise<DashboardTelemetry> {
  if (!uid) {
    return buildInitialTelemetry(profile);
  }

  try {
    const res = await apiClient.getStudentDashboard();
    return res.telemetry;
  } catch {
    return buildInitialTelemetry(profile);
  }
}

export async function persistDashboardTelemetry(
  _uid: string | undefined,
  _telemetry: DashboardTelemetry,
): Promise<void> {
  // Dashboard telemetry is now computed server-side from genuine Firestore learning collections.
}
