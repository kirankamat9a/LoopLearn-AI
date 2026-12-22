import { Router } from 'express';
import { z } from 'zod';
import { isGeminiConfigured } from '../config/env.js';
import { ServiceNotConfiguredError } from '../errors/AppError.js';
import { attachOptionalUser, requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import {
  computeAndPersistAdaptivePlan,
  getOrComputeAdaptivePlan,
  updateAdaptiveStepStatus,
} from '../services/ai/adaptiveLearning.service.js';
import { runClosedLoopEvaluation } from '../services/ai/adaptiveLoop.service.js';
import {
  startAdaptivePracticeSession,
  submitAdaptivePracticeStep,
} from '../services/ai/adaptivePractice.service.js';
import {
  generatePerformanceInsights,
  generateSmartRevisionPlan,
} from '../services/ai/intelligenceReports.service.js';
import {
  computeAndPersistLoopAnalysis,
  getOrComputeLoopAnalysis,
} from '../services/ai/loopAnalysis.service.js';
import {
  reEvaluateAfterAdaptation,
  runLoopAdaptation,
} from '../services/ai/loopIntelligence.service.js';
import {
  generateStructuredNotes,
  regenerateNoteSection,
} from '../services/ai/notesStudio.service.js';
import {
  evaluateQuizAttempt,
  generateDynamicQuiz,
} from '../services/ai/quizArena.service.js';
import {
  getTutorConversationHistory,
  runStreamingTutorTurn,
  runTutorTurn,
  startNewTutorConversation,
} from '../services/ai/tutorStudio.service.js';

const loopProbeSchema = z.object({
  concept: z.string().min(2).max(160),
  learnerResponse: z.string().min(3).max(4000),
  currentMastery: z.number().min(0).max(100),
  documentId: z.string().optional(),
});

const tutorStreamSchema = z.object({
  prompt: z.string().min(1).max(4000),
  mode: z.enum([
    'explain-simply',
    'deep-concept',
    'exam-prep',
    'step-by-step',
    'programming-mentor',
    'socratic',
  ]),
  context: z.object({
    studentName: z.string().max(120).optional(),
    academicLevel: z.string().max(100).optional(),
    department: z.string().max(120).optional(),
    currentSubject: z.string().min(1).max(120),
    weakConcepts: z.array(z.string().max(120)).max(15).default([]),
    learningStyle: z.enum(['visual', 'socratic', 'hands-on', 'analytical']).optional(),
    learningGoals: z.array(z.string().max(120)).max(10).optional(),
  }),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().max(8000),
      }),
    )
    .max(20)
    .default([]),
  documentId: z.string().optional(),
  conversationId: z.string().max(120).optional(),
});

function resolveTutorScopeUid(req: AuthenticatedRequest): string | undefined {
  const sessionHeader = req.header('x-session-id')?.trim();
  return req.user?.uid ?? (sessionHeader ? `session:${sessionHeader}` : undefined);
}

const noteFormatSchema = z.enum([
  'short-revision',
  'detailed',
  'vtu-exam',
  'exam-oriented',
  'definitions',
  'key-concepts',
  'formula-sheet',
  'important-questions',
  'chapter-summary',
  'concept-summary',
  'flashcards',
]);

const generateNotesSchema = z.object({
  sourceKind: z.enum(['topic', 'pdf']),
  format: noteFormatSchema,
  topic: z.string().max(200).optional(),
  chapter: z.string().max(200).optional(),
  documentId: z.string().max(120).optional(),
  focusPrompt: z.string().max(1000).optional(),
  personalization: z
    .object({
      academicLevel: z.string().max(120).optional(),
      learningStyle: z.enum(['visual', 'socratic', 'hands-on', 'analytical']).optional(),
      weakConcepts: z.array(z.string().max(120)).max(15).optional(),
      recentQuizTopics: z
        .array(z.object({ topic: z.string(), accuracy: z.number() }))
        .max(10)
        .optional(),
    })
    .optional(),
});

const regenerateSectionSchema = z.object({
  noteTitle: z.string().min(1).max(200),
  format: noteFormatSchema,
  sectionHeading: z.string().min(1).max(200),
  currentBody: z.string().max(20_000),
  instruction: z.string().max(500).optional(),
  documentId: z.string().max(120).optional(),
});

const quizDifficultySchema = z.enum([
  'beginner',
  'easy',
  'medium',
  'hard',
  'expert',
  'adaptive',
]);

const generateQuizSchema = z.object({
  sourceKind: z.enum(['topic', 'pdf']),
  subject: z.string().min(1).max(120),
  topic: z.string().min(1).max(200),
  difficulty: quizDifficultySchema,
  questionType: z.enum([
    'mcq',
    'true-false',
    'fill-blank',
    'short-answer',
    'conceptual',
    'mixed',
  ]),
  questionCount: z.number().int().min(1).max(15),
  documentId: z.string().max(120).optional(),
  currentMastery: z.number().min(0).max(100).optional(),
});

const evaluateQuizSchema = z.object({
  quizId: z.string().min(1),
  subject: z.string().min(1).max(120),
  topic: z.string().min(1).max(200),
  difficulty: quizDifficultySchema,
  documentId: z.string().max(120).optional(),
  fileName: z.string().max(240).optional(),
  timeTakenSeconds: z.number().int().min(0),
  questions: z
    .array(
      z.object({
        id: z.string(),
        type: z.enum(['mcq', 'true-false', 'fill-blank', 'short-answer', 'conceptual']),
        subtopic: z.string(),
        difficulty: quizDifficultySchema.optional(),
        prompt: z.string(),
        options: z.array(z.string()).optional(),
        correctAnswer: z.string(),
        explanation: z.string(),
        hint: z.string().optional(),
        sourcePage: z.number().int().optional(),
      }),
    )
    .min(1),
  answers: z.array(
    z.object({
      questionId: z.string(),
      userAnswer: z.string(),
    }),
  ),
});

const adaptivePerformanceSchema = z.object({
  subject: z.string().min(1).max(120),
  topic: z.string().min(1).max(200),
  historicalAccuracy: z.number().min(0).max(100),
  recentQuizScores: z.array(z.number().min(0).max(100)).max(20).default([]),
  repeatedMistakes: z.array(z.string().max(300)).max(20).default([]),
  incorrectExamples: z
    .array(
      z.object({
        prompt: z.string().max(1000),
        mistake: z.string().max(1000),
      }),
    )
    .max(10)
    .default([]),
  previousDifficulties: z
    .array(z.enum(['beginner', 'intermediate', 'advanced', 'expert']))
    .max(20)
    .default([]),
});

const startPracticeSchema = z.object({
  performance: adaptivePerformanceSchema,
});

const submitPracticeStepSchema = z.object({
  performance: adaptivePerformanceSchema,
  currentQuestion: z.object({
    id: z.string(),
    topic: z.string(),
    tier: z.enum(['beginner', 'intermediate', 'advanced', 'expert']),
    format: z.enum(['mcq', 'short-answer', 'conceptual']),
    prompt: z.string(),
    options: z.array(z.string()).optional(),
    expectedAnswer: z.string(),
    hint: z.string().optional(),
  }),
  studentAnswer: z.string().min(1).max(4000),
  answeredHistory: z
    .array(
      z.object({
        prompt: z.string(),
        isCorrect: z.boolean(),
        tier: z.enum(['beginner', 'intermediate', 'advanced', 'expert']),
      }),
    )
    .max(30)
    .default([]),
});

const loopAdaptSchema = z.object({
  snapshot: z.object({
    studiedTopics: z.array(z.string()).max(30),
    totalPracticeAnswers: z.number().int().min(0),
    totalMistakes: z.number().int().min(0),
    currentMastery: z.number().min(0).max(100),
    previousAccuracy: z.number().min(0).max(100),
    newAccuracy: z.number().min(0).max(100),
    improvementPercentage: z.number(),
    weakConcepts: z
      .array(
        z.object({
          topic: z.string(),
          mastery: z.number(),
          reason: z.string(),
        }),
      )
      .max(20),
    resolvedConcepts: z
      .array(
        z.object({
          topic: z.string(),
          mastery: z.number(),
        }),
      )
      .max(20),
    recentAnswers: z
      .array(
        z.object({
          prompt: z.string(),
          isCorrect: z.boolean(),
          topic: z.string(),
        }),
      )
      .max(20),
  }),
  focusTopic: z.string().max(200).optional(),
});

const loopReEvaluateSchema = z.object({
  question: z.object({
    id: z.string(),
    topic: z.string(),
    prompt: z.string(),
    expectedAnswer: z.string(),
  }),
  studentAnswer: z.string().min(1).max(4000),
  previousAccuracy: z.number().min(0).max(100),
  currentMastery: z.number().min(0).max(100),
});

const revisionPlanSchema = z.object({
  dailyBudgetMinutes: z.number().int().min(10).max(480),
  topicMastery: z
    .array(
      z.object({
        topic: z.string(),
        subject: z.string(),
        mastery: z.number(),
        mistakeCount: z.number(),
      }),
    )
    .max(40),
  exams: z
    .array(
      z.object({
        id: z.string(),
        title: z.string(),
        subject: z.string(),
        examDate: z.string(),
        topics: z.array(z.string()),
      }),
    )
    .max(20),
});

const analyticsInsightsSchema = z.object({
  overallMastery: z.number(),
  averageAccuracy: z.number(),
  learningHours: z.number(),
  quizzesCompleted: z.number(),
  conceptsMastered: z.number(),
  subjectMastery: z.array(
    z.object({
      subject: z.string(),
      mastery: z.number(),
      accuracy: z.number(),
    }),
  ),
  topicNodes: z.array(
    z.object({
      topic: z.string(),
      subject: z.string(),
      mastery: z.number(),
      mistakeCount: z.number(),
    }),
  ),
  recentQuizzes: z.array(
    z.object({
      topic: z.string(),
      subject: z.string(),
      accuracy: z.number(),
      timeTakenSeconds: z.number(),
      completedAt: z.string(),
    }),
  ),
  revisionCompletedCount: z.number(),
  revisionPendingCount: z.number(),
  upcomingExams: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      subject: z.string(),
      examDate: z.string(),
      topics: z.array(z.string()),
    }),
  ),
});

export const aiRouter = Router();

aiRouter.post('/loop-probe', attachOptionalUser, async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = loopProbeSchema.parse(req.body);
    const result = await runClosedLoopEvaluation(body, req.user?.uid);
    res.json(result);
  } catch (error) {
    next(error);
  }
});

aiRouter.post('/tutor', attachOptionalUser, async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = tutorStreamSchema.parse(req.body);
    if (req.user?.uid && body.context.weakConcepts.length === 0) {
      try {
        const analysis = await getOrComputeLoopAnalysis(req.user.uid);
        if (analysis.weaknesses.length > 0) {
          body.context.weakConcepts = analysis.weaknesses.map((w) => w.topic).slice(0, 5);
        }
      } catch {
        // Non-blocking adaptive context enrichment
      }
    }
    const result = await runTutorTurn(body, resolveTutorScopeUid(req));
    res.json(result);
  } catch (error) {
    next(error);
  }
});

aiRouter.get('/tutor/history', attachOptionalUser, async (req: AuthenticatedRequest, res, next) => {
  try {
    const conversationId =
      typeof req.query.conversationId === 'string' ? req.query.conversationId : undefined;
    const history = await getTutorConversationHistory(resolveTutorScopeUid(req), conversationId);
    res.json(history);
  } catch (error) {
    next(error);
  }
});

aiRouter.post(
  '/tutor/conversations/new',
  attachOptionalUser,
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const result = await startNewTutorConversation(resolveTutorScopeUid(req));
      res.json(result);
    } catch (error) {
      next(error);
    }
  },
);

aiRouter.post('/tutor/stream', attachOptionalUser, async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = tutorStreamSchema.parse(req.body);
    if (req.user?.uid && body.context.weakConcepts.length === 0) {
      try {
        const analysis = await getOrComputeLoopAnalysis(req.user.uid);
        if (analysis.weaknesses.length > 0) {
          body.context.weakConcepts = analysis.weaknesses.map((w) => w.topic).slice(0, 5);
        }
      } catch {
        // Non-blocking adaptive context enrichment
      }
    }

    if (!isGeminiConfigured()) {
      throw new ServiceNotConfiguredError('Gemini AI', 'GEMINI_API_KEY');
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const controller = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) {
        controller.abort();
      }
    });

    const sendEvent = (event: string, data: unknown) => {
      if (res.writableEnded) return;
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    try {
      await runStreamingTutorTurn(
        body,
        {
          onContext: (info) => sendEvent('context', info),
          onDelta: (text) => sendEvent('delta', { text }),
          onEnrichment: (enrichment) => sendEvent('enrichment', enrichment),
        },
        controller.signal,
        resolveTutorScopeUid(req),
      );
      sendEvent('done', { ok: true });
      res.end();
    } catch (streamError) {
      const message =
        streamError instanceof Error ? streamError.message : 'Streaming failed.';
      sendEvent('error', { code: 'GEMINI_STREAM_ERROR', message });
      res.end();
    }
  } catch (error) {
    next(error);
  }
});

aiRouter.post('/notes/generate', attachOptionalUser, async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = generateNotesSchema.parse(req.body);
    const result = await generateStructuredNotes(body, req.user?.uid);
    res.json(result);
  } catch (error) {
    next(error);
  }
});

aiRouter.post(
  '/notes/regenerate-section',
  attachOptionalUser,
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = regenerateSectionSchema.parse(req.body);
      const result = await regenerateNoteSection(body, req.user?.uid);
      res.json(result);
    } catch (error) {
      next(error);
    }
  },
);

aiRouter.post('/quiz/generate', attachOptionalUser, async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = generateQuizSchema.parse(req.body);
    const result = await generateDynamicQuiz(body, req.user?.uid);
    res.json(result);
  } catch (error) {
    next(error);
  }
});

aiRouter.post('/quiz/evaluate', attachOptionalUser, async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = evaluateQuizSchema.parse(req.body);
    const result = await evaluateQuizAttempt(body, req.user?.uid);
    res.json(result);
  } catch (error) {
    next(error);
  }
});

aiRouter.post('/practice/start', attachOptionalUser, async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = startPracticeSchema.parse(req.body);
    const result = await startAdaptivePracticeSession(body, req.user?.uid);
    res.json(result);
  } catch (error) {
    next(error);
  }
});

aiRouter.post('/practice/step', attachOptionalUser, async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = submitPracticeStepSchema.parse(req.body);
    const result = await submitAdaptivePracticeStep(body, req.user?.uid);
    res.json(result);
  } catch (error) {
    next(error);
  }
});

aiRouter.get('/loop-engine/analysis', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const analysis = await getOrComputeLoopAnalysis(req.user!.uid);
    res.json({ analysis });
  } catch (error) {
    next(error);
  }
});

aiRouter.post('/loop-engine/analyze', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const schema = z.object({ includeAiFeedback: z.boolean().optional().default(true) });
    const body = schema.parse(req.body ?? {});
    const analysis = await computeAndPersistLoopAnalysis(req.user!.uid, {
      includeAiFeedback: body.includeAiFeedback,
      triggerSource: 'analysis',
    });
    res.json({ analysis });
  } catch (error) {
    next(error);
  }
});

aiRouter.post(
  '/loop-engine/adapt',
  attachOptionalUser,
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = loopAdaptSchema.parse(req.body);
      const result = await runLoopAdaptation(body, req.user?.uid);
      res.json(result);
    } catch (error) {
      next(error);
    }
  },
);

aiRouter.post(
  '/loop-engine/re-evaluate',
  attachOptionalUser,
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = loopReEvaluateSchema.parse(req.body);
      const result = await reEvaluateAfterAdaptation(body);
      res.json(result);
    } catch (error) {
      next(error);
    }
  },
);

aiRouter.get('/adaptive-learning/plan', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const plan = await getOrComputeAdaptivePlan(req.user!.uid);
    res.json({ plan });
  } catch (error) {
    next(error);
  }
});

aiRouter.post('/adaptive-learning/plan', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const schema = z.object({
      syncRevision: z.boolean().optional().default(false),
      includeAiSummary: z.boolean().optional().default(true),
    });
    const body = schema.parse(req.body ?? {});
    const plan = await computeAndPersistAdaptivePlan(req.user!.uid, body);
    res.json({ plan });
  } catch (error) {
    next(error);
  }
});

aiRouter.patch('/adaptive-learning/steps/:stepId', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const schema = z.object({
      status: z.enum(['completed', 'in_progress', 'upcoming']),
    });
    const body = schema.parse(req.body ?? {});
    const plan = await updateAdaptiveStepStatus(
      req.user!.uid,
      String(req.params.stepId),
      body.status,
    );
    res.json({ plan });
  } catch (error) {
    next(error);
  }
});

aiRouter.post(
  '/revision/generate-plan',
  attachOptionalUser,
  async (req, res, next) => {
    try {
      const body = revisionPlanSchema.parse(req.body);
      const result = await generateSmartRevisionPlan(body);
      res.json(result);
    } catch (error) {
      next(error);
    }
  },
);

aiRouter.post(
  '/analytics/insights',
  attachOptionalUser,
  async (req, res, next) => {
    try {
      const body = analyticsInsightsSchema.parse(req.body);
      const result = await generatePerformanceInsights(body);
      res.json(result);
    } catch (error) {
      next(error);
    }
  },
);
