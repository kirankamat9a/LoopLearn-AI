import { Router } from 'express';
import { z } from 'zod';
import { AppError } from '../errors/AppError.js';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import { computeAndPersistAdaptivePlan } from '../services/ai/adaptiveLearning.service.js';
import { buildRealStudentDashboard } from '../services/student/dashboard.service.js';
import {
  deleteRevisionTask,
  getLearningSessionById,
  getQuizById,
  getStudentPerformance,
  getUserDocumentById,
  getWeakConcepts,
  listAchievements,
  listLearningSessions,
  listQuizzes,
  listRevisionTasks,
  listUserDocuments,
  recordIncorrectAnswers,
  saveLearningSession,
  saveQuizScore,
  unlockAchievement,
  updateTopicMastery,
  upsertRevisionTask,
} from '../services/student/performance.service.js';

const quizDifficultySchema = z.enum([
  'beginner',
  'easy',
  'medium',
  'hard',
  'expert',
  'adaptive',
]);

const quizResultSchema = z.object({
  attemptId: z.string().min(1).max(120),
  quizId: z.string().min(1).max(120),
  subject: z.string().min(1).max(120),
  topic: z.string().min(1).max(200),
  documentId: z.string().max(120).optional(),
  fileName: z.string().max(240).optional(),
  difficulty: quizDifficultySchema,
  totalScore: z.number().min(0),
  maxScore: z.number().positive(),
  accuracy: z.number().min(0).max(100),
  correctCount: z.number().int().min(0),
  incorrectCount: z.number().int().min(0),
  timeTakenSeconds: z.number().int().min(0),
  strengths: z.array(z.string()).optional(),
  weakConcepts: z.array(z.string()).optional(),
  recommendedDifficulty: quizDifficultySchema.optional(),
  recommendations: z.array(z.string()).optional(),
  topicMastery: z.array(
    z.object({
      topic: z.string().min(1),
      correct: z.number().int().min(0),
      total: z.number().int().min(1),
      accuracy: z.number().min(0).max(100),
    }),
  ),
  questionResults: z.array(
    z.object({
      questionId: z.string().min(1),
      subtopic: z.string(),
      type: z.enum(['mcq', 'true-false', 'fill-blank', 'short-answer', 'conceptual']),
      prompt: z.string(),
      userAnswer: z.string(),
      correctAnswer: z.string(),
      isCorrect: z.boolean(),
      scoreFraction: z.number().min(0).max(1),
      explanation: z.string(),
      aiFeedback: z.string(),
      sourcePage: z.number().int().optional(),
    }),
  ),
  completedAt: z.string().min(1),
});

const incorrectAnswersSchema = z.object({
  subject: z.string().min(1).max(120),
  topic: z.string().min(1).max(200),
  incorrectItems: z
    .array(
      z.object({
        prompt: z.string().min(1).max(2000),
        userAnswer: z.string().max(2000),
        correctAnswer: z.string().min(1).max(2000),
        explanation: z.string().max(2000).optional(),
      }),
    )
    .min(1)
    .max(30),
});

const topicMasterySchema = z.object({
  subject: z.string().min(1).max(120),
  topic: z.string().min(1).max(200),
  mastery: z.number().min(0).max(100),
  accuracy: z.number().min(0).max(100).optional(),
  errorPattern: z.string().max(400).optional(),
});

const learningSessionSchema = z.object({
  type: z.enum(['tutor', 'document', 'quiz', 'practice', 'revision', 'notes', 'loop']),
  subject: z.string().min(1).max(120),
  topic: z.string().min(1).max(200),
  durationMinutes: z.number().min(1).max(600),
  notes: z.string().max(1000).optional(),
  startedAt: z.string().optional(),
  endedAt: z.string().optional(),
});

const revisionTaskSchema = z.object({
  id: z.string().min(1).max(120),
  topic: z.string().min(1).max(200),
  subject: z.string().min(1).max(120),
  scheduledDay: z.enum(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']),
  durationMinutes: z.number().int().min(5).max(300),
  priorityScore: z.number().min(0).max(100),
  intervalDays: z.number().int().min(1).max(90),
  repetitionCount: z.number().int().min(0),
  nextReviewAt: z.string().min(1),
  status: z.enum(['pending', 'completed']),
  completedAt: z.string().optional(),
  sourceReason: z.string().max(400),
});

const achievementSchema = z.object({
  badgeKey: z.string().min(2).max(80),
  title: z.string().min(2).max(120),
  description: z.string().min(2).max(400),
  category: z.enum(['streak', 'mastery', 'quiz', 'consistency', 'rag']),
});

export const studentRouter = Router();

// Enforce verified Firebase Authentication on all student database routes
studentRouter.use(requireAuth);

studentRouter.get('/dashboard', async (req: AuthenticatedRequest, res, next) => {
  try {
    const telemetry = await buildRealStudentDashboard(req.user!.uid);
    res.json({ telemetry });
  } catch (error) {
    next(error);
  }
});

studentRouter.get('/performance', async (req: AuthenticatedRequest, res, next) => {
  try {
    const performance = await getStudentPerformance(req.user!.uid);
    res.json({ performance });
  } catch (error) {
    next(error);
  }
});

studentRouter.get('/weak-concepts', async (req: AuthenticatedRequest, res, next) => {
  try {
    const weakConcepts = await getWeakConcepts(req.user!.uid);
    res.json({ weakConcepts });
  } catch (error) {
    next(error);
  }
});

studentRouter.patch('/performance/mastery', async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = topicMasterySchema.parse(req.body);
    const performance = await updateTopicMastery(req.user!.uid, body);
    res.json({ performance });
  } catch (error) {
    next(error);
  }
});

studentRouter.post('/performance/incorrect', async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = incorrectAnswersSchema.parse(req.body);
    const performance = await recordIncorrectAnswers(req.user!.uid, body);
    res.status(201).json({ performance });
  } catch (error) {
    next(error);
  }
});

studentRouter.get('/quizzes', async (req: AuthenticatedRequest, res, next) => {
  try {
    const quizzes = await listQuizzes(req.user!.uid);
    res.json({ quizzes });
  } catch (error) {
    next(error);
  }
});

studentRouter.get('/quizzes/:attemptId', async (req: AuthenticatedRequest, res, next) => {
  try {
    const quiz = await getQuizById(req.user!.uid, String(req.params.attemptId));
    if (!quiz) {
      throw new AppError(404, 'QUIZ_NOT_FOUND', 'Quiz attempt not found.');
    }
    res.json({ quiz });
  } catch (error) {
    next(error);
  }
});

studentRouter.post('/quizzes', async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = quizResultSchema.parse(req.body);
    const result = await saveQuizScore(req.user!.uid, body);
    void computeAndPersistAdaptivePlan(req.user!.uid, { includeAiSummary: false }).catch(() => {});
    res.status(201).json(result);
  } catch (error) {
    next(error);
  }
});

studentRouter.get('/sessions', async (req: AuthenticatedRequest, res, next) => {
  try {
    const sessions = await listLearningSessions(req.user!.uid);
    res.json({ sessions });
  } catch (error) {
    next(error);
  }
});

studentRouter.get('/sessions/:sessionId', async (req: AuthenticatedRequest, res, next) => {
  try {
    const session = await getLearningSessionById(req.user!.uid, String(req.params.sessionId));
    if (!session) {
      throw new AppError(404, 'SESSION_NOT_FOUND', 'Learning session not found.');
    }
    res.json({ session });
  } catch (error) {
    next(error);
  }
});

studentRouter.post('/sessions', async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = learningSessionSchema.parse(req.body);
    const session = await saveLearningSession(req.user!.uid, body);
    res.status(201).json({ session });
  } catch (error) {
    next(error);
  }
});

studentRouter.get('/documents', async (req: AuthenticatedRequest, res, next) => {
  try {
    const documents = await listUserDocuments(req.user!.uid);
    res.json({ documents });
  } catch (error) {
    next(error);
  }
});

studentRouter.get('/documents/:documentId', async (req: AuthenticatedRequest, res, next) => {
  try {
    const document = await getUserDocumentById(req.user!.uid, String(req.params.documentId));
    res.json({ document });
  } catch (error) {
    next(error);
  }
});

studentRouter.get('/revision-tasks', async (req: AuthenticatedRequest, res, next) => {
  try {
    const tasks = await listRevisionTasks(req.user!.uid);
    res.json({ tasks });
  } catch (error) {
    next(error);
  }
});

studentRouter.put('/revision-tasks', async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = revisionTaskSchema.parse(req.body);
    const task = await upsertRevisionTask(req.user!.uid, body);
    res.json({ task });
  } catch (error) {
    next(error);
  }
});

studentRouter.delete('/revision-tasks/:taskId', async (req: AuthenticatedRequest, res, next) => {
  try {
    const deleted = await deleteRevisionTask(req.user!.uid, String(req.params.taskId));
    if (!deleted) {
      throw new AppError(404, 'REVISION_TASK_NOT_FOUND', 'Revision task not found.');
    }
    res.json({ deleted: true, taskId: String(req.params.taskId) });
  } catch (error) {
    next(error);
  }
});

studentRouter.get('/achievements', async (req: AuthenticatedRequest, res, next) => {
  try {
    const achievements = await listAchievements(req.user!.uid);
    res.json({ achievements });
  } catch (error) {
    next(error);
  }
});

studentRouter.post('/achievements', async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = achievementSchema.parse(req.body);
    const result = await unlockAchievement(req.user!.uid, body);
    res.status(result.newlyUnlocked ? 201 : 200).json(result);
  } catch (error) {
    next(error);
  }
});
