import type {
  AdaptiveLearningPlanResponse,
  AnalyticsInsightsResponse,
  AnalyticsPerformancePayload,
  ApiErrorPayload,
  AskDocumentRequest,
  ClosedLoopProbeRequest,
  ClosedLoopProbeResponse,
  DashboardTelemetry,
  DocumentActionRequest,
  DocumentAssistantResponse,
  EvaluateQuizRequest,
  FlashcardAnalyticsSummary,
  FlashcardsDeckResponse,
  GenerateFlashcardsRequest,
  GenerateFlashcardsResponse,
  GenerateNotesRequest,
  GenerateNotesResponse,
  GenerateQuizRequest,
  GenerateQuizResponse,
  GenerateRevisionPlanRequest,
  GenerateRevisionPlanResponse,
  IngestDocumentRequest,
  IngestDocumentResponse,
  LoopEngineAdaptRequest,
  LoopEngineAdaptResponse,
  LoopEngineReEvaluateRequest,
  LoopEngineReEvaluateResponse,
  LoopIntelligenceAnalysisResponse,
  PdfIngestionJobStatus,
  QuizResultRecord,
  RagConversationRecord,
  RagDocumentRecord,
  RegenerateNoteSectionRequest,
  RegenerateNoteSectionResponse,
  ReviewFlashcardRequest,
  ReviewFlashcardResponse,
  StartAdaptivePracticeRequest,
  StartAdaptivePracticeResponse,
  SubmitAdaptiveStepRequest,
  SubmitAdaptiveStepResponse,
  SystemHealthResponse,
} from '@looplearn/shared';
import { getCurrentIdToken } from './firebase';

const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') ?? '';

export class ApiRequestError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly hint?: string;

  constructor(status: number, code: string, message: string, hint?: string) {
    super(message);
    this.name = 'ApiRequestError';
    this.status = status;
    this.code = code;
    this.hint = hint;
  }
}

async function parseApiError(response: Response): Promise<ApiRequestError> {
  let payload: ApiErrorPayload | null = null;
  try {
    payload = (await response.json()) as ApiErrorPayload;
  } catch {
    payload = null;
  }

  return new ApiRequestError(
    response.status,
    payload?.error?.code ?? 'HTTP_ERROR',
    payload?.error?.message ?? `Request failed with status ${response.status}`,
    payload?.error?.hint,
  );
}

interface ApiRequestInit extends RequestInit {
  timeoutMs?: number;
}

async function request<T>(path: string, init: ApiRequestInit = {}): Promise<T> {
  const { timeoutMs: customTimeoutMs, ...fetchInit } = init;
  const token = await getCurrentIdToken();
  const headers = new Headers(fetchInit.headers);
  if (!(fetchInit.body instanceof Blob) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const controller = !fetchInit.signal ? new AbortController() : null;
  const timeoutMs =
    customTimeoutMs ??
    (fetchInit.body instanceof Blob || path.includes('/ask') || path.includes('/generate')
      ? 120_000
      : 35_000);
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...fetchInit,
      headers,
      signal: fetchInit.signal ?? controller?.signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new ApiRequestError(
        408,
        'REQUEST_TIMEOUT',
        'The server took too long to respond. Please retry.',
      );
    }
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
  }

  if (!response.ok) {
    throw await parseApiError(response);
  }

  return (await response.json()) as T;
}

export const apiClient = {
  getHealth: () => request<SystemHealthResponse>('/api/health'),
  getStudentDashboard: () => request<{ telemetry: DashboardTelemetry }>('/api/student/dashboard'),
  listDocuments: () => request<{ documents: RagDocumentRecord[] }>('/api/rag/documents'),
  uploadPdfAsync: async (
    file: File,
    options: { folder?: string; generateEmbeddings?: boolean } = {},
  ): Promise<{ job: PdfIngestionJobStatus }> => {
    const query = new URLSearchParams({ async: 'true' });
    if (options.folder) query.set('folder', options.folder);
    if (options.generateEmbeddings === false) query.set('generateEmbeddings', 'false');
    return request<{ job: PdfIngestionJobStatus }>(`/api/rag/upload?${query.toString()}`, {
      method: 'POST',
      timeoutMs: 180_000,
      headers: {
        'Content-Type': 'application/pdf',
        'X-File-Name': encodeURIComponent(file.name),
      },
      body: file,
    });
  },
  getRagJobStatus: (jobId: string) =>
    request<{ job: PdfIngestionJobStatus }>(`/api/rag/jobs/${encodeURIComponent(jobId)}`, {
      timeoutMs: 45_000,
    }),
  ingestDocument: (body: IngestDocumentRequest) =>
    request<IngestDocumentResponse>('/api/rag/ingest', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  askDocument: (body: AskDocumentRequest) =>
    request<DocumentAssistantResponse>('/api/rag/ask', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  runDocumentAction: (body: DocumentActionRequest) =>
    request<DocumentAssistantResponse>('/api/rag/action', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  listRagConversations: () =>
    request<{ conversations: RagConversationRecord[] }>('/api/rag/conversations'),
  createRagConversation: (body: { title?: string; documentIds?: string[] }) =>
    request<{ conversation: RagConversationRecord }>('/api/rag/conversations', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  clearRagConversation: (conversationId: string, clearOnly = true) =>
    request<{ cleared: boolean; deleted: boolean }>(
      `/api/rag/conversations/${encodeURIComponent(conversationId)}?clearOnly=${clearOnly ? 'true' : 'false'}`,
      { method: 'DELETE' },
    ),
  deleteDocument: (documentId: string) =>
    request<{ deleted: boolean; documentId: string }>(
      `/api/rag/documents/${encodeURIComponent(documentId)}`,
      { method: 'DELETE' },
    ),
  runClosedLoopProbe: (body: ClosedLoopProbeRequest) =>
    request<ClosedLoopProbeResponse>('/api/ai/loop-probe', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  generateNotes: (body: GenerateNotesRequest) =>
    request<GenerateNotesResponse>('/api/ai/notes/generate', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  listNotes: () => request<{ notes: import('@looplearn/shared').StudyNoteDocument[] }>('/api/notes'),
  saveNote: (note: import('@looplearn/shared').StudyNoteDocument) =>
    request<{ note: import('@looplearn/shared').StudyNoteDocument }>(
      `/api/notes/${encodeURIComponent(note.noteId)}`,
      { method: 'PUT', body: JSON.stringify(note) },
    ),
  deleteNote: (noteId: string) =>
    request<{ deleted: boolean; noteId: string }>(
      `/api/notes/${encodeURIComponent(noteId)}`,
      { method: 'DELETE' },
    ),
  regenerateNoteSection: (body: RegenerateNoteSectionRequest) =>
    request<RegenerateNoteSectionResponse>('/api/ai/notes/regenerate-section', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  generateQuiz: (body: GenerateQuizRequest) =>
    request<GenerateQuizResponse>('/api/ai/quiz/generate', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  evaluateQuiz: (body: EvaluateQuizRequest) =>
    request<QuizResultRecord>('/api/ai/quiz/evaluate', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  startAdaptivePractice: (body: StartAdaptivePracticeRequest) =>
    request<StartAdaptivePracticeResponse>('/api/ai/practice/start', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  submitAdaptiveStep: (body: SubmitAdaptiveStepRequest) =>
    request<SubmitAdaptiveStepResponse>('/api/ai/practice/step', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  getLoopAnalysis: () =>
    request<{ analysis: LoopIntelligenceAnalysisResponse }>('/api/ai/loop-engine/analysis'),
  analyzeLoop: (includeAiFeedback = true) =>
    request<{ analysis: LoopIntelligenceAnalysisResponse }>('/api/ai/loop-engine/analyze', {
      method: 'POST',
      body: JSON.stringify({ includeAiFeedback }),
    }),
  runLoopAdaptation: (body: LoopEngineAdaptRequest) =>
    request<LoopEngineAdaptResponse>('/api/ai/loop-engine/adapt', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  reEvaluateLoop: (body: LoopEngineReEvaluateRequest) =>
    request<LoopEngineReEvaluateResponse>('/api/ai/loop-engine/re-evaluate', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  generateRevisionPlan: (body: GenerateRevisionPlanRequest) =>
    request<GenerateRevisionPlanResponse>('/api/ai/revision/generate-plan', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  generateAnalyticsInsights: (body: AnalyticsPerformancePayload) =>
    request<AnalyticsInsightsResponse>('/api/ai/analytics/insights', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  listQuizzes: () =>
    request<{ quizzes: Array<QuizResultRecord & { uid: string }> }>('/api/student/quizzes'),
  saveQuizScore: (body: QuizResultRecord) =>
    request<{ quiz: QuizResultRecord & { uid: string } }>('/api/student/quizzes', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  saveRevisionTask: (body: {
    id: string;
    topic: string;
    subject: string;
    scheduledDay: 'Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri' | 'Sat' | 'Sun';
    durationMinutes: number;
    priorityScore: number;
    intervalDays: number;
    repetitionCount: number;
    nextReviewAt: string;
    status: 'pending' | 'completed';
    completedAt?: string;
    sourceReason: string;
  }) =>
    request<{ task: unknown }>('/api/student/revision-tasks', {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
  listFlashcards: () => request<FlashcardsDeckResponse>('/api/flashcards'),
  getFlashcardAnalytics: () =>
    request<{ analytics: FlashcardAnalyticsSummary }>('/api/flashcards/analytics/summary'),
  generateFlashcards: (body: GenerateFlashcardsRequest) =>
    request<GenerateFlashcardsResponse>('/api/flashcards/generate', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  toggleFlashcardBookmark: (cardId: string, bookmarked: boolean) =>
    request<{ card: import('@looplearn/shared').FlashcardRecord }>(
      `/api/flashcards/${encodeURIComponent(cardId)}/bookmark`,
      { method: 'PATCH', body: JSON.stringify({ bookmarked }) },
    ),
  reviewFlashcard: (cardId: string, body: ReviewFlashcardRequest) =>
    request<ReviewFlashcardResponse>(
      `/api/flashcards/${encodeURIComponent(cardId)}/review`,
      { method: 'POST', body: JSON.stringify(body) },
    ),
  deleteFlashcard: (cardId: string) =>
    request<{ deleted: boolean; cardId: string }>(
      `/api/flashcards/${encodeURIComponent(cardId)}`,
      { method: 'DELETE' },
    ),
  getAdaptiveLearningPlan: () =>
    request<{ plan: AdaptiveLearningPlanResponse }>('/api/ai/adaptive-learning/plan'),
  generateAdaptiveLearningPlan: (body?: { syncRevision?: boolean; includeAiSummary?: boolean }) =>
    request<{ plan: AdaptiveLearningPlanResponse }>('/api/ai/adaptive-learning/plan', {
      method: 'POST',
      body: JSON.stringify(body ?? { syncRevision: false, includeAiSummary: true }),
    }),
  updateAdaptiveStepStatus: (
    stepId: string,
    status: 'completed' | 'in_progress' | 'upcoming',
  ) =>
    request<{ plan: AdaptiveLearningPlanResponse }>(
      `/api/ai/adaptive-learning/steps/${encodeURIComponent(stepId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      },
    ),
};
