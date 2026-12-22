import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import { computeAndPersistAdaptivePlan } from '../services/ai/adaptiveLearning.service.js';
import {
  deleteUserFlashcard,
  generateAndStoreFlashcards,
  getFlashcardAnalytics,
  getFlashcardsDeck,
  getOwnedFlashcard,
  reviewFlashcard,
  toggleFlashcardBookmark,
} from '../services/student/flashcards.service.js';

const categorySchema = z.enum([
  'definitions',
  'concepts',
  'formulas',
  'algorithms',
  'programming',
  'conceptual',
  'exam-prep',
]);

const difficultySchema = z.enum([
  'beginner',
  'easy',
  'medium',
  'hard',
  'expert',
  'adaptive',
]);

const generateFlashcardsSchema = z.object({
  sourceKind: z.enum(['pdf', 'topic']),
  documentId: z.string().max(120).optional(),
  subject: z.string().min(1).max(120),
  topic: z.string().min(1).max(200),
  chapter: z.string().max(200).optional(),
  category: categorySchema.default('concepts'),
  difficulty: difficultySchema.default('adaptive'),
  count: z.number().int().min(1).max(20).default(6),
});

const bookmarkSchema = z.object({
  bookmarked: z.boolean(),
});

const reviewSchema = z.object({
  rating: z.enum(['again', 'hard', 'good', 'easy']),
});

export const flashcardsRouter = Router();

flashcardsRouter.use(requireAuth);

flashcardsRouter.get('/', async (req: AuthenticatedRequest, res, next) => {
  try {
    const deck = await getFlashcardsDeck(req.user!.uid);
    res.json(deck);
  } catch (error) {
    next(error);
  }
});

flashcardsRouter.get('/analytics/summary', async (req: AuthenticatedRequest, res, next) => {
  try {
    const analytics = await getFlashcardAnalytics(req.user!.uid);
    res.json({ analytics });
  } catch (error) {
    next(error);
  }
});

flashcardsRouter.post('/generate', async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = generateFlashcardsSchema.parse(req.body);
    const result = await generateAndStoreFlashcards(req.user!.uid, body);
    res.status(201).json(result);
  } catch (error) {
    next(error);
  }
});

flashcardsRouter.get('/:cardId', async (req: AuthenticatedRequest, res, next) => {
  try {
    const card = await getOwnedFlashcard(req.user!.uid, String(req.params.cardId));
    res.json({ card });
  } catch (error) {
    next(error);
  }
});

flashcardsRouter.patch('/:cardId/bookmark', async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = bookmarkSchema.parse(req.body);
    const card = await toggleFlashcardBookmark(
      req.user!.uid,
      String(req.params.cardId),
      body.bookmarked,
    );
    res.json({ card });
  } catch (error) {
    next(error);
  }
});

flashcardsRouter.post('/:cardId/review', async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = reviewSchema.parse(req.body);
    const result = await reviewFlashcard(
      req.user!.uid,
      String(req.params.cardId),
      body.rating,
    );
    void computeAndPersistAdaptivePlan(req.user!.uid, { includeAiSummary: false }).catch(() => {});
    res.json(result);
  } catch (error) {
    next(error);
  }
});

flashcardsRouter.delete('/:cardId', async (req: AuthenticatedRequest, res, next) => {
  try {
    const cardId = String(req.params.cardId);
    await deleteUserFlashcard(req.user!.uid, cardId);
    res.json({ deleted: true, cardId });
  } catch (error) {
    next(error);
  }
});
