export type LoopStageId = 'ingest' | 'diagnose' | 'adapt' | 'calibrate';

export type SixStageId =
  | 'learn'
  | 'practice'
  | 'evaluate'
  | 'identify'
  | 'adapt'
  | 'improve'
  | 'repeat';

export type GeminiConnectionState =
  | 'connected'
  | 'missing_key'
  | 'invalid_key'
  | 'api_error';

export type SystemStatusLabel =
  | 'Connected'
  | 'Working'
  | 'Pending'
  | 'Failed'
  | 'Not Configured';

export interface ServiceReadiness {
  configured: boolean;
  status: 'ready' | 'unconfigured' | 'degraded';
  statusLabel?: SystemStatusLabel;
  detail: string;
  connectionState?: GeminiConnectionState;
  model?: string;
  checkedAt?: string;
}

export interface SystemHealthResponse {
  service: string;
  version: string;
  timestamp: string;
  uptimeSeconds: number;
  environment: string;
  capabilities: {
    gemini: ServiceReadiness;
    embeddingModel: ServiceReadiness;
    embeddingGeneration: ServiceReadiness;
    firebase: ServiceReadiness;
    firestore: ServiceReadiness;
    vectorStorage: ServiceReadiness;
    vectorSearch: ServiceReadiness;
    vectorIndex: ServiceReadiness;
    pdfExtraction?: ServiceReadiness;
    auth: ServiceReadiness;
    rag: ServiceReadiness;
  };
  vectorIndexCommand?: string;
}

export interface RagPageContent {
  pageNumber: number;
  text: string;
  extractionSource?: 'pdf-text' | 'ocr';
  ocrConfidence?: number;
}

export type PdfProcessingStatus =
  | 'processing'
  | 'ocr_processing'
  | 'ready'
  | 'ocr_required'
  | 'failed';

export type PdfExtractionMode = 'text' | 'scanned' | 'ocr' | 'mixed';

export interface PdfOcrMetadata {
  extractionMode: PdfExtractionMode;
  ocrEngine?: 'tesseract.js';
  totalPages: number;
  textPagesCount: number;
  ocrPagesCount: number;
  unreadablePages: number[];
  averageConfidence?: number;
}

export type PdfIngestionStage =
  | 'detecting'
  | 'extracting'
  | 'ocr'
  | 'chunking'
  | 'embedding'
  | 'completed'
  | 'failed';

export interface PdfIngestionJobStatus {
  jobId: string;
  ownerUid: string;
  fileName: string;
  fileSize: number;
  stage: PdfIngestionStage;
  stageLabel: string;
  detail: string;
  progressPercent: number;
  totalPages: number;
  processedPages: number;
  ocrPagesProcessed: number;
  ocrPagesTotal: number;
  chunksProcessed: number;
  chunksTotal: number;
  unreadablePages: number[];
  pdfType?: PdfExtractionMode;
  document?: RagDocumentRecord;
  ocrReport?: PdfOcrMetadata;
  deduplicated?: boolean;
  error?: {
    code: string;
    message: string;
    hint?: string;
  };
  createdAt: string;
  updatedAt: string;
}

export interface PdfDocumentMetadata {
  title?: string;
  author?: string;
  subject?: string;
  creator?: string;
  producer?: string;
}

export interface RagDocumentRecord {
  documentId: string;
  ownerUid: string;
  userId?: string;
  title: string;
  fileName?: string;
  fileSize?: number;
  folder: string;
  sourceType: 'pdf' | 'markdown' | 'notes';
  pageCount: number;
  chunkCount: number;
  uploadDate?: string;
  processingStatus?: PdfProcessingStatus;
  requiresOcr?: boolean;
  ocrMetadata?: PdfOcrMetadata;
  contentHash?: string;
  embeddingDimensions?: number;
  metadata?: PdfDocumentMetadata;
  createdAt: string;
  lastOpenedAt: string;
}

export interface RagChunk {
  id: string;
  chunkId?: string;
  documentId: string;
  ownerUid: string;
  userId?: string;
  title: string;
  folder: string;
  pageNumber: number;
  content: string;
  text?: string;
  chunkIndex: number;
  tokenEstimate: number;
  extractionSource?: 'pdf-text' | 'ocr';
  embedding?: number[];
  createdAt: string;
}

export interface RagSearchHit {
  chunkId: string;
  documentId: string;
  title: string;
  pageNumber: number;
  content: string;
  score: number;
}

export interface IngestDocumentRequest {
  title: string;
  fileName?: string;
  fileSize?: number;
  pageCount?: number;
  metadata?: PdfDocumentMetadata;
  folder?: string;
  content?: string;
  pages?: RagPageContent[];
  sourceType?: 'pdf' | 'markdown' | 'notes';
  chunkSize?: number;
  chunkOverlap?: number;
  generateEmbeddings?: boolean;
}

export interface IngestDocumentResponse {
  document: RagDocumentRecord;
  embeddedWithGemini: boolean;
  persistedToFirestore: boolean;
  deduplicated?: boolean;
  ocrReport?: PdfOcrMetadata;
  chunks?: Array<{
    id: string;
    pageNumber: number;
    chunkIndex: number;
    content: string;
    tokenEstimate: number;
  }>;
}

export interface DocumentCitation {
  documentId?: string;
  fileName?: string;
  documentTitle?: string;
  chunkId?: string;
  pageNumber: number;
  excerpt: string;
  score: number;
}

export type DocumentAssistantAction =
  | 'summarize'
  | 'notes'
  | 'concepts'
  | 'quiz';

export interface AskDocumentRequest {
  documentId?: string;
  documentIds?: string[];
  question: string;
  mode?: TutorModeId;
  history?: TutorHistoryTurn[];
  conversationId?: string;
  selectedText?: string;
  currentPage?: number;
}

export interface DocumentActionRequest {
  documentId: string;
  action: DocumentAssistantAction;
  mode?: TutorModeId;
  conversationId?: string;
}

export interface DocumentAssistantResponse {
  documentId: string;
  documentIds?: string[];
  conversationId?: string;
  mode?: TutorModeId;
  answer: string;
  sufficientInformation: boolean;
  citations: DocumentCitation[];
  followUpQuestions?: string[];
  retrievedChunksCount?: number;
  retrievalMethod?: 'firestore-find-nearest' | 'firestore-vector-cosine';
  modelUsed: string;
}

export interface RagChatMessageRecord {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  mode?: TutorModeId;
  sufficientInformation?: boolean;
  citations?: DocumentCitation[];
  followUpQuestions?: string[];
  retrievalMethod?: 'firestore-find-nearest' | 'firestore-vector-cosine';
  timestamp: string;
}

export interface RagConversationRecord {
  conversationId: string;
  ownerUid: string;
  title: string;
  documentIds: string[];
  messages: RagChatMessageRecord[];
  createdAt: string;
  updatedAt: string;
}

export interface ClosedLoopProbeRequest {
  concept: string;
  learnerResponse: string;
  currentMastery: number;
  documentId?: string;
}

export interface ClosedLoopProbeResponse {
  concept: string;
  detectedMisconceptions: string[];
  masteryBefore: number;
  masteryAfter: number;
  masteryDelta: number;
  adaptationStrategy: 'scaffold' | 'challenge' | 'remediate' | 'reinforce';
  feedback: string;
  nextMicroQuestion: string;
  retrievedContextCount: number;
  modelUsed: string;
}

export interface ApiErrorPayload {
  error: {
    code: string;
    message: string;
    hint?: string;
  };
}

export type PreferredLearningStyle =
  | 'visual'
  | 'socratic'
  | 'hands-on'
  | 'analytical';

export interface StudentRegistrationFields {
  fullName: string;
  email: string;
  institution: string;
  department: string;
  academicYear: string;
  learningGoals: string[];
  preferredLearningStyle: PreferredLearningStyle;
}

export interface StudentOnboardingInput {
  subjects: string[];
  learningGoals: string[];
  difficultTopics: string[];
  dailyStudyMinutes: number;
}

export interface PersonalizedLearningProfile {
  archetype: string;
  recommendedLoopCadence: string;
  adaptiveFocusMode: 'scaffold' | 'balanced' | 'accelerated';
  priorityTopics: string[];
  weeklyTargetMinutes: number;
}

export interface StudentProfileDocument {
  uid: string;
  name?: string;
  email: string;
  fullName: string;
  photoURL?: string;
  institution: string;
  college?: string;
  department: string;
  academicYear: string;
  semester?: string;
  subjects?: string[];
  preferredLearningStyle: PreferredLearningStyle;
  learningGoals: string[];
  learningPreferences?: {
    preferredStyle: PreferredLearningStyle;
    goals: string[];
    subjects?: string[];
  };
  onboardingCompleted: boolean;
  onboarding?: StudentOnboardingInput & { completedAt: string };
  personalizedProfile?: PersonalizedLearningProfile;
  createdAt: string;
  updatedAt: string;
}

export type DashboardSectionId =
  | 'overview'
  | 'ai-tutor'
  | 'workspace'
  | 'documents'
  | 'notes'
  | 'flashcards'
  | 'quizzes'
  | 'practice'
  | 'adaptive'
  | 'adaptive-learning'
  | 'revision'
  | 'analytics'
  | 'achievements'
  | 'settings';

export interface SubjectPerformanceItem {
  subject: string;
  mastery: number;
  accuracy: number;
  hoursSpent: number;
}

export interface WeeklyActivityPoint {
  day: string;
  minutes: number;
  accuracy: number;
}

export interface LearningModuleItem {
  id: string;
  title: string;
  subject: string;
  progress: number;
  statusLabel?: string;
  estimatedMinutesLeft: number;
  lastTouched: string;
}

export interface WeakConceptItem {
  id: string;
  topic: string;
  subject: string;
  mastery: number;
  errorPattern: string;
}

export interface RecommendedActionItem {
  id: string;
  title: string;
  reason: string;
  targetSection: DashboardSectionId;
  topic?: string;
  priority: 'high' | 'medium';
}

export interface RevisionPlanItem {
  id: string;
  topic: string;
  subject: string;
  dueLabel: string;
  retentionRisk: 'high' | 'moderate' | 'low';
}

export interface ActivityLogItem {
  id: string;
  type: 'quiz' | 'tutor' | 'document' | 'revision' | 'note';
  title: string;
  deltaLabel: string;
  timestamp: string;
}

export interface LearningGoalProgressItem {
  id: string;
  goal: string;
  progress: number;
  targetLabel: string;
}

export type WorkflowStageStatus = 'not_started' | 'in_progress' | 'completed';

export interface WorkflowStageSummary {
  step: number;
  id: 'documents' | 'ai-tutor' | 'notes' | 'flashcards' | 'quizzes' | 'adaptive';
  title: string;
  subtitle: string;
  status: WorkflowStageStatus;
  metricLabel: string;
  count: number;
  lastActivityAt?: string;
}

export interface DashboardTelemetry {
  overallMastery: number;
  hasMasteryData?: boolean;
  learningHours: number;
  averageAccuracy: number;
  quizzesCompleted: number;
  conceptsMastered: number;
  currentStreakDays: number;
  subjects?: string[];
  aiRecommendation: {
    headline: string;
    detail: string;
    focusTopic: string;
  };
  workflowStages?: WorkflowStageSummary[];
  continueLearning: LearningModuleItem[];
  subjectPerformance: SubjectPerformanceItem[];
  weeklyActivity: WeeklyActivityPoint[];
  weakConcepts: WeakConceptItem[];
  recommendedActions: RecommendedActionItem[];
  upcomingRevision: RevisionPlanItem[];
  recentActivities: ActivityLogItem[];
  learningGoalProgress: LearningGoalProgressItem[];
  updatedAt: string;
}

export type TutorModeId =
  | 'explain-simply'
  | 'deep-concept'
  | 'exam-prep'
  | 'step-by-step'
  | 'programming-mentor'
  | 'socratic';

export interface TutorStudentContext {
  studentName?: string;
  academicLevel?: string;
  department?: string;
  currentSubject: string;
  weakConcepts: string[];
  learningStyle?: PreferredLearningStyle;
  learningGoals?: string[];
}

export interface TutorHistoryTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface TutorAnswerEnrichment {
  example: string;
  simplifiedExplanation: string;
  practiceQuestion: string;
  relatedConcept: string;
  followUpSuggestions: string[];
}

export interface TutorStreamRequest {
  prompt: string;
  mode: TutorModeId;
  context: TutorStudentContext;
  history: TutorHistoryTurn[];
  documentId?: string;
  conversationId?: string;
}

export interface TutorStoredMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  mode: TutorModeId;
  subject: string;
  timestamp: string;
  ragCount?: number;
  modelUsed?: string;
  enrichment?: TutorAnswerEnrichment;
}

export interface TutorHistoryResponse {
  conversationId: string;
  messages: TutorStoredMessage[];
  updatedAt: string;
  source: 'firestore' | 'memory';
}

export interface TutorNewConversationResponse {
  conversationId: string;
  createdAt: string;
}

export interface TutorMessageResponse {
  conversationId: string;
  answer: string;
  modelUsed: string;
  ragCount: number;
  enrichment: TutorAnswerEnrichment | null;
}

export type NoteFormatId =
  | 'short-revision'
  | 'detailed'
  | 'vtu-exam'
  | 'exam-oriented'
  | 'definitions'
  | 'key-concepts'
  | 'formula-sheet'
  | 'important-questions'
  | 'chapter-summary'
  | 'concept-summary'
  | 'flashcards';

export interface NoteSectionItem {
  id: string;
  heading: string;
  body: string;
  sourcePages: number[];
}

export interface FlashcardItem {
  id: string;
  front: string;
  back: string;
  sourcePage?: number;
}

export interface StudyNoteDocument {
  noteId: string;
  ownerUid?: string;
  userId?: string;
  title: string;
  format: NoteFormatId;
  sourceKind: 'topic' | 'pdf';
  documentId?: string;
  documentTitle?: string;
  fileName?: string;
  topic?: string;
  chapter?: string;
  personalizationSummary?: string;
  recommendedRevision?: string[];
  sections: NoteSectionItem[];
  flashcards: FlashcardItem[];
  citations: DocumentCitation[];
  createdAt: string;
  updatedAt: string;
}

export interface NotesPersonalizationInput {
  academicLevel?: string;
  learningStyle?: PreferredLearningStyle;
  weakConcepts?: string[];
  recentQuizTopics?: Array<{ topic: string; accuracy: number }>;
}

export interface GenerateNotesRequest {
  sourceKind: 'topic' | 'pdf';
  format: NoteFormatId;
  topic?: string;
  chapter?: string;
  documentId?: string;
  focusPrompt?: string;
  personalization?: NotesPersonalizationInput;
}

export interface GenerateNotesResponse {
  note: StudyNoteDocument;
  modelUsed: string;
}

export interface RegenerateNoteSectionRequest {
  noteTitle: string;
  format: NoteFormatId;
  sectionHeading: string;
  currentBody: string;
  instruction?: string;
  documentId?: string;
}

export interface RegenerateNoteSectionResponse {
  heading: string;
  body: string;
  sourcePages: number[];
  modelUsed: string;
}

export type QuizSingleQuestionType =
  | 'mcq'
  | 'true-false'
  | 'fill-blank'
  | 'short-answer'
  | 'conceptual';

export type QuizQuestionType = QuizSingleQuestionType | 'mixed';

export type QuizDifficulty = 'beginner' | 'easy' | 'medium' | 'hard' | 'expert' | 'adaptive';

export interface GeneratedQuizQuestion {
  id: string;
  type: QuizSingleQuestionType;
  subtopic: string;
  difficulty?: QuizDifficulty;
  prompt: string;
  options?: string[];
  correctAnswer: string;
  explanation: string;
  hint?: string;
  sourcePage?: number;
}

export interface GenerateQuizRequest {
  sourceKind: 'topic' | 'pdf';
  subject: string;
  topic: string;
  difficulty: QuizDifficulty;
  questionType: QuizQuestionType;
  questionCount: number;
  documentId?: string;
  currentMastery?: number;
}

export interface GenerateQuizResponse {
  quizId: string;
  subject: string;
  topic: string;
  difficulty: QuizDifficulty;
  calibratedDifficulty?: QuizDifficulty;
  documentId?: string;
  fileName?: string;
  documentTitle?: string;
  questions: GeneratedQuizQuestion[];
  modelUsed: string;
}

export interface QuizSubmissionAnswer {
  questionId: string;
  userAnswer: string;
}

export interface EvaluateQuizRequest {
  quizId: string;
  subject: string;
  topic: string;
  difficulty: QuizDifficulty;
  documentId?: string;
  fileName?: string;
  timeTakenSeconds: number;
  questions: GeneratedQuizQuestion[];
  answers: QuizSubmissionAnswer[];
}

export interface EvaluatedQuestionResult {
  questionId: string;
  subtopic: string;
  type: QuizSingleQuestionType;
  prompt: string;
  userAnswer: string;
  correctAnswer: string;
  isCorrect: boolean;
  scoreFraction: number;
  explanation: string;
  aiFeedback: string;
  sourcePage?: number;
}

export interface TopicMasteryBreakdown {
  topic: string;
  correct: number;
  total: number;
  accuracy: number;
}

export interface QuizResultRecord {
  attemptId: string;
  quizId: string;
  userId?: string;
  subject: string;
  topic: string;
  documentId?: string;
  fileName?: string;
  difficulty: QuizDifficulty;
  totalScore: number;
  maxScore: number;
  accuracy: number;
  correctCount: number;
  incorrectCount: number;
  timeTakenSeconds: number;
  topicMastery: TopicMasteryBreakdown[];
  strengths?: string[];
  weakConcepts?: string[];
  recommendedDifficulty?: QuizDifficulty;
  recommendations?: string[];
  persistedToFirestore?: boolean;
  questionResults: EvaluatedQuestionResult[];
  completedAt: string;
}

export type AdaptiveTierId = 'beginner' | 'intermediate' | 'advanced' | 'expert';

export interface AdaptivePerformanceContext {
  subject: string;
  topic: string;
  historicalAccuracy: number;
  recentQuizScores: number[];
  repeatedMistakes: string[];
  incorrectExamples: Array<{ prompt: string; mistake: string }>;
  previousDifficulties: AdaptiveTierId[];
}

export interface AdaptivePracticeQuestion {
  id: string;
  topic: string;
  tier: AdaptiveTierId;
  format: 'mcq' | 'short-answer' | 'conceptual';
  prompt: string;
  options?: string[];
  expectedAnswer: string;
  hint?: string;
}

export interface TopicMasteryMapNode {
  topic: string;
  subject: string;
  mastery: number;
  tier: AdaptiveTierId;
  attemptsCount: number;
  mistakeCount: number;
  lastErrorPattern?: string;
}

export interface PracticeAttemptLog {
  id: string;
  topic: string;
  tier: AdaptiveTierId;
  isCorrect: boolean;
  accuracyAfter: number;
  timestamp: string;
}

export interface AdaptivePracticeState {
  masteryNodes: TopicMasteryMapNode[];
  repeatedMistakesByTopic: Record<string, string[]>;
  attemptLogs: PracticeAttemptLog[];
  updatedAt: string;
}

export interface StartAdaptivePracticeRequest {
  performance: AdaptivePerformanceContext;
}

export interface StartAdaptivePracticeResponse {
  tier: AdaptiveTierId;
  tierLabel: string;
  diagnosticReason: string;
  question: AdaptivePracticeQuestion;
  modelUsed: string;
}

export interface SubmitAdaptiveStepRequest {
  performance: AdaptivePerformanceContext;
  currentQuestion: AdaptivePracticeQuestion;
  studentAnswer: string;
  answeredHistory: Array<{ prompt: string; isCorrect: boolean; tier: AdaptiveTierId }>;
}

export interface SubmitAdaptiveStepResponse {
  isCorrect: boolean;
  scoreFraction: number;
  mistakeExplanation: string;
  detectedRepeatedMistake?: string;
  masteryBefore: number;
  masteryAfter: number;
  masteryDelta: number;
  nextTier: AdaptiveTierId;
  nextTierLabel: string;
  tierShifted: boolean;
  nextQuestion: AdaptivePracticeQuestion;
  modelUsed: string;
}

export interface LoopEngineTelemetrySnapshot {
  studiedTopics: string[];
  totalPracticeAnswers: number;
  totalMistakes: number;
  currentMastery: number;
  previousAccuracy: number;
  newAccuracy: number;
  improvementPercentage: number;
  weakConcepts: Array<{ topic: string; mastery: number; reason: string }>;
  resolvedConcepts: Array<{ topic: string; mastery: number }>;
  recentAnswers: Array<{ prompt: string; isCorrect: boolean; topic: string }>;
}

export interface LoopEngineAdaptRequest {
  snapshot: LoopEngineTelemetrySnapshot;
  focusTopic?: string;
}

export interface LoopTargetedQuestion {
  id: string;
  topic: string;
  prompt: string;
  expectedAnswer: string;
}

export interface LoopEngineAdaptResponse {
  targetTopic: string;
  simplifiedExplanation: string;
  additionalExamples: string[];
  targetedPracticeQuestions: LoopTargetedQuestion[];
  personalizedRecommendations: string[];
  modelUsed: string;
}

export interface LoopEngineReEvaluateRequest {
  question: LoopTargetedQuestion;
  studentAnswer: string;
  previousAccuracy: number;
  currentMastery: number;
}

export interface LoopEngineReEvaluateResponse {
  topic: string;
  isCorrect: boolean;
  scoreFraction: number;
  feedback: string;
  previousAccuracy: number;
  newAccuracy: number;
  improvementPercentage: number;
  masteryAfter: number;
  conceptResolved: boolean;
  modelUsed: string;
}

export type WeekdayShort = 'Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri' | 'Sat' | 'Sun';

export interface RevisionTaskItem {
  id: string;
  topic: string;
  subject: string;
  scheduledDay: WeekdayShort;
  durationMinutes: number;
  priorityScore: number;
  intervalDays: number;
  repetitionCount: number;
  nextReviewAt: string;
  status: 'pending' | 'completed';
  completedAt?: string;
  sourceReason: string;
}

export interface UpcomingExamItem {
  id: string;
  title: string;
  subject: string;
  examDate: string;
  topics: string[];
}

export interface RevisionPlannerState {
  tasks: RevisionTaskItem[];
  exams: UpcomingExamItem[];
  dailyBudgetMinutes: number;
  updatedAt: string;
}

export interface GenerateRevisionPlanRequest {
  dailyBudgetMinutes: number;
  topicMastery: Array<{ topic: string; subject: string; mastery: number; mistakeCount: number }>;
  exams: UpcomingExamItem[];
}

export interface GenerateRevisionPlanResponse {
  planRationale: string;
  tasks: Array<{
    topic: string;
    subject: string;
    scheduledDay: WeekdayShort;
    durationMinutes: number;
    priorityScore: number;
    sourceReason: string;
  }>;
  modelUsed: string;
}

export interface AnalyticsPerformancePayload {
  overallMastery: number;
  averageAccuracy: number;
  learningHours: number;
  quizzesCompleted: number;
  conceptsMastered: number;
  subjectMastery: Array<{ subject: string; mastery: number; accuracy: number }>;
  topicNodes: Array<{ topic: string; subject: string; mastery: number; mistakeCount: number }>;
  recentQuizzes: Array<{
    topic: string;
    subject: string;
    accuracy: number;
    timeTakenSeconds: number;
    completedAt: string;
  }>;
  revisionCompletedCount: number;
  revisionPendingCount: number;
  upcomingExams: UpcomingExamItem[];
}

export interface AnalyticsInsightsResponse {
  executiveSummary: string;
  strengths: string[];
  criticalGaps: string[];
  actionableRecommendations: string[];
  examReadinessNote: string;
  modelUsed: string;
}

export interface LearningSessionRecord {
  id: string;
  uid: string;
  type: 'tutor' | 'document' | 'quiz' | 'practice' | 'revision' | 'notes' | 'loop';
  subject: string;
  topic: string;
  durationMinutes: number;
  notes?: string;
  startedAt: string;
  endedAt: string;
  createdAt: string;
}

export interface IncorrectAnswerRecord {
  id: string;
  uid: string;
  topic: string;
  subject: string;
  prompt: string;
  userAnswer: string;
  correctAnswer: string;
  explanation?: string;
  recordedAt: string;
}

export interface TopicPerformanceRecord {
  topic: string;
  subject: string;
  mastery: number;
  accuracy: number;
  attempts: number;
  correctCount: number;
  incorrectCount: number;
  lastErrorPattern?: string;
  updatedAt: string;
}

export interface StudentPerformanceDocument {
  uid: string;
  overallMastery: number;
  averageAccuracy: number;
  quizzesCompleted: number;
  totalStudyMinutes: number;
  topicPerformance: Record<string, TopicPerformanceRecord>;
  weakConcepts: WeakConceptItem[];
  recentIncorrectAnswers: IncorrectAnswerRecord[];
  updatedAt: string;
}

export interface AchievementRecord {
  id: string;
  uid: string;
  badgeKey: string;
  title: string;
  description: string;
  category: 'streak' | 'mastery' | 'quiz' | 'consistency' | 'rag';
  unlockedAt: string;
}

export interface StudentLearningHistoryResponse {
  uid: string;
  profile: StudentProfileDocument | null;
  sessions: LearningSessionRecord[];
  quizzes: Array<QuizResultRecord & { uid: string }>;
  performance: StudentPerformanceDocument | null;
  revisionTasks: Array<RevisionTaskItem & { uid: string }>;
  achievements: AchievementRecord[];
  documentsCount: number;
}

export type FlashcardCategoryId =
  | 'definitions'
  | 'concepts'
  | 'formulas'
  | 'algorithms'
  | 'programming'
  | 'conceptual'
  | 'exam-prep';

export type SpacedRepetitionRating = 'again' | 'hard' | 'good' | 'easy';

export type FlashcardLearningStatus = 'new' | 'learning' | 'need_practice' | 'mastered';

export interface FlashcardRecord {
  cardId: string;
  userId: string;
  ownerUid: string;
  documentId?: string;
  fileName?: string;
  subject: string;
  topic: string;
  chapter?: string;
  category: FlashcardCategoryId;
  question: string;
  answer: string;
  explanation: string;
  difficulty: QuizDifficulty;
  sourcePage?: number;
  contentHash: string;
  bookmarked: boolean;
  learningStatus: FlashcardLearningStatus;
  reviewCount: number;
  correctStreak: number;
  easeFactor: number;
  intervalDays: number;
  lastDifficultyRating?: SpacedRepetitionRating;
  lastReviewedAt?: string;
  nextReviewAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface FlashcardReviewLog {
  reviewId: string;
  cardId: string;
  userId: string;
  rating: SpacedRepetitionRating;
  known: boolean;
  intervalBeforeDays: number;
  intervalAfterDays: number;
  nextReviewAt: string;
  reviewedAt: string;
}

export interface FlashcardAnalyticsSummary {
  totalCards: number;
  masteredCount: number;
  needPracticeCount: number;
  learningCount: number;
  bookmarkedCount: number;
  dueTodayCount: number;
  missedCount: number;
  recentlyMasteredCount: number;
  upcomingCount: number;
  reviewedTodayCount: number;
  dailyCompletionPercent: number;
  reviewAccuracy: number;
  studyStreakDays: number;
  weakTopics: string[];
  strongTopics: string[];
  studiedTopics: string[];
}

export interface GenerateFlashcardsRequest {
  sourceKind: 'pdf' | 'topic';
  documentId?: string;
  subject: string;
  topic: string;
  chapter?: string;
  category: FlashcardCategoryId;
  difficulty: QuizDifficulty;
  count: number;
}

export interface GenerateFlashcardsResponse {
  cards: FlashcardRecord[];
  generatedCount: number;
  skippedDuplicatesCount: number;
  modelUsed: string;
}

export interface FlashcardsDeckResponse {
  cards: FlashcardRecord[];
  dailyRevision: {
    dueToday: FlashcardRecord[];
    missed: FlashcardRecord[];
    recentlyMastered: FlashcardRecord[];
    upcoming: FlashcardRecord[];
  };
  analytics: FlashcardAnalyticsSummary;
}

export interface ReviewFlashcardRequest {
  rating: SpacedRepetitionRating;
}

export interface ReviewFlashcardResponse {
  card: FlashcardRecord;
  reviewLog: FlashcardReviewLog;
  analytics: FlashcardAnalyticsSummary;
}

export type TopicMasteryTier =
  | 'Mastered'
  | 'Strong'
  | 'Improving'
  | 'Needs Revision'
  | 'Weak'
  | 'Insufficient Data';

export interface LoopModuleSourceStats {
  tutorQuestionsCount: number;
  tutorTopics: string[];
  documentsCount: number;
  documentTopics: string[];
  notesCount: number;
  noteTopics: string[];
  quizzesCompleted: number;
  quizAverageAccuracy: number | null;
  flashcardsTotal: number;
  flashcardsReviewedCount: number;
  flashcardsMasteredCount: number;
  flashcardRatings: Record<SpacedRepetitionRating, number>;
  revisionCompletedCount: number;
  revisionPendingCount: number;
  learningSessionsCount: number;
}

export interface LoopTopicAnalysis {
  topicKey: string;
  topic: string;
  subject: string;
  tier: TopicMasteryTier;
  sufficientData: boolean;
  masteryScore: number | null;
  quizAccuracy: number | null;
  quizAttempts: number;
  quizQuestionsCount: number;
  recentAccuracy: number | null;
  previousAccuracy: number | null;
  trendDeltaPoints: number | null;
  flashcardAccuracy: number | null;
  flashcardReviewsCount: number;
  againHardCount: number;
  repeatedIncorrectCount: number;
  revisionCompletedCount: number;
  revisionPendingCount: number;
  notesCount: number;
  documentsCount: number;
  tutorMentionsCount: number;
  daysSinceLastActivity: number | null;
  lastActivityAt: string | null;
  evidenceSummary: string;
  classificationReason?: string;
}

export interface LoopWeaknessEvidence {
  topic: string;
  subject: string;
  tier: TopicMasteryTier;
  masteryScore: number | null;
  severity: 'high' | 'medium' | 'watch';
  reasons: string[];
}

export interface LoopModuleRecommendation {
  id: string;
  module: 'ai-tutor' | 'notes' | 'quizzes' | 'flashcards' | 'revision' | 'documents';
  title: string;
  topic: string;
  difficulty?: QuizDifficulty;
  reason: string;
  priority: 'high' | 'medium' | 'low';
}

export interface LoopAiFeedbackReport {
  whatDoingWell: string[];
  conceptsNeedingAttention: string[];
  whyStruggling: string;
  whatToStudyNext: string[];
  recommendedPracticeDifficulty: QuizDifficulty;
  suggestedRevisionActivities: string[];
  summaryNarrative: string;
  generatedAt: string;
  modelUsed: string;
  generatedWithGemini?: boolean;
  fallbackReason?: string;
}

export interface LoopProgressTimelinePoint {
  checkpointId: string;
  label: string;
  recordedAt: string;
  overallMastery: number | null;
  currentAccuracy: number | null;
  quizzesCompleted: number;
  flashcardsMastered: number;
  weakTopicsCount: number;
  triggerSource: 'analysis' | 'quiz' | 'flashcard' | 'initial';
}

export interface LoopIntelligenceAnalysisResponse {
  uid: string;
  hasSufficientHistory: boolean;
  insufficientDataReason?: string;
  currentMastery: number | null;
  previousAccuracy: number | null;
  currentAccuracy: number | null;
  improvementPoints: number | null;
  strongestTopics: Array<{ topic: string; subject: string; masteryScore: number }>;
  weakestTopics: Array<{ topic: string; subject: string; masteryScore: number; reason: string }>;
  recentlyImprovedConcepts: Array<{ topic: string; deltaPoints: number; currentMastery: number }>;
  decliningTopics?: Array<{ topic: string; deltaPoints: number; currentMastery: number }>;
  topicsRequiringAttention: Array<{ topic: string; tier: TopicMasteryTier; reason: string }>;
  moduleSources: LoopModuleSourceStats;
  topicMasteryMap: LoopTopicAnalysis[];
  weaknesses: LoopWeaknessEvidence[];
  recommendations: LoopModuleRecommendation[];
  aiFeedback: LoopAiFeedbackReport | null;
  timeline: LoopProgressTimelinePoint[];
  lastCalculatedAt: string;
  triggerSource: 'analysis' | 'quiz' | 'flashcard' | 'initial';
}

export type AdaptiveCycleStageId =
  | 'assess'
  | 'analyze'
  | 'personalize'
  | 'learn'
  | 'practice'
  | 'reassess'
  | 'improve';

export type AdaptiveLearningLevel =
  | 'Unassessed'
  | 'Foundational'
  | 'Developing'
  | 'Proficient'
  | 'Advanced'
  | 'Expert';

export interface AdaptiveCycleStageStatus {
  id: AdaptiveCycleStageId;
  step: string;
  label: string;
  status: 'completed' | 'active' | 'upcoming';
  summary: string;
}

export interface AdaptiveDifficultyRecommendation {
  topic: string;
  subject: string;
  currentTier: TopicMasteryTier;
  masteryScore: number | null;
  previousDifficulty: Exclude<QuizDifficulty, 'adaptive'> | null;
  recommendedDifficulty: Exclude<QuizDifficulty, 'adaptive'>;
  confidence: 'low' | 'medium' | 'high';
  preventedSuddenJump: boolean;
  reason: string;
}

export interface AdaptiveLearningPathStep {
  stepId: string;
  order: number;
  topic: string;
  subject: string;
  stage: AdaptiveCycleStageId;
  currentMastery: number | null;
  tier: TopicMasteryTier;
  learningObjective: string;
  recommendedDifficulty: Exclude<QuizDifficulty, 'adaptive'>;
  suggestedActivity: 'ai-tutor' | 'notes' | 'quizzes' | 'flashcards' | 'documents' | 'revision';
  activityLabel: string;
  estimatedMinutes: number;
  status: 'completed' | 'in_progress' | 'upcoming';
  nextStep: string;
  priority: 'high' | 'medium' | 'low';
  ragDocumentId?: string;
  ragDocumentTitle?: string;
  reason: string;
}

export interface AdaptiveRevisionRecommendation {
  topic: string;
  subject: string;
  dueFlashcardsCount: number;
  overdueRevisionTasksCount: number;
  nextReviewAt: string | null;
  priority: 'high' | 'medium' | 'low';
  alreadyScheduled: boolean;
  reason: string;
}

export interface AdaptiveLearningPlanResponse {
  uid: string;
  hasSufficientHistory: boolean;
  insufficientDataReason?: string;
  currentLevel: AdaptiveLearningLevel;
  overallMastery: number | null;
  overallRecommendedDifficulty: Exclude<QuizDifficulty, 'adaptive'>;
  activeStage: AdaptiveCycleStageId;
  cycleStages: AdaptiveCycleStageStatus[];
  difficultyRecommendations: AdaptiveDifficultyRecommendation[];
  learningPath: AdaptiveLearningPathStep[];
  weakTopicPriorities: LoopWeaknessEvidence[];
  revisionSchedule: AdaptiveRevisionRecommendation[];
  completedTasksCount: number;
  pendingTasksCount: number;
  nextRecommendedActivity: AdaptiveLearningPathStep | null;
  aiSummary: string;
  generatedWithGemini: boolean;
  fallbackReason?: string;
  timeline: LoopProgressTimelinePoint[];
  lastUpdatedAt: string;
}









