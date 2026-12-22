import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import {
  deleteStudentNote,
  listStudentNotes,
  requireOwnedNote,
  saveStudentNote,
} from '../services/student/notesStorage.service.js';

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

const studyNoteSchema = z.object({
  noteId: z.string().min(1).max(120),
  title: z.string().min(1).max(240),
  format: noteFormatSchema,
  sourceKind: z.enum(['topic', 'pdf']),
  documentId: z.string().max(120).optional(),
  documentTitle: z.string().max(240).optional(),
  fileName: z.string().max(240).optional(),
  topic: z.string().max(240).optional(),
  chapter: z.string().max(240).optional(),
  personalizationSummary: z.string().max(600).optional(),
  recommendedRevision: z.array(z.string().max(300)).max(10).optional(),
  sections: z.array(
    z.object({
      id: z.string().min(1),
      heading: z.string().min(1).max(240),
      body: z.string().max(60_000),
      sourcePages: z.array(z.number().int().min(1)).default([]),
    }),
  ),
  flashcards: z
    .array(
      z.object({
        id: z.string().min(1),
        front: z.string().min(1).max(2000),
        back: z.string().min(1).max(4000),
        sourcePage: z.number().int().min(1).optional(),
      }),
    )
    .default([]),
  citations: z
    .array(
      z.object({
        documentId: z.string().optional(),
        fileName: z.string().optional(),
        documentTitle: z.string().optional(),
        chunkId: z.string().optional(),
        pageNumber: z.number().int().min(1),
        excerpt: z.string(),
        score: z.number(),
      }),
    )
    .default([]),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});

export const notesRouter = Router();

notesRouter.use(requireAuth);

notesRouter.get('/', async (req: AuthenticatedRequest, res, next) => {
  try {
    const notes = await listStudentNotes(req.user!.uid);
    res.json({ notes });
  } catch (error) {
    next(error);
  }
});

notesRouter.get('/:noteId', async (req: AuthenticatedRequest, res, next) => {
  try {
    const note = await requireOwnedNote(req.user!.uid, String(req.params.noteId));
    res.json({ note });
  } catch (error) {
    next(error);
  }
});

notesRouter.post('/', async (req: AuthenticatedRequest, res, next) => {
  try {
    const parsed = studyNoteSchema.parse(req.body);
    const note = await saveStudentNote(req.user!.uid, parsed);
    res.status(201).json({ note });
  } catch (error) {
    next(error);
  }
});

notesRouter.put('/:noteId', async (req: AuthenticatedRequest, res, next) => {
  try {
    const parsed = studyNoteSchema.parse({
      ...req.body,
      noteId: String(req.params.noteId),
    });
    const note = await saveStudentNote(req.user!.uid, parsed);
    res.json({ note });
  } catch (error) {
    next(error);
  }
});

notesRouter.delete('/:noteId', async (req: AuthenticatedRequest, res, next) => {
  try {
    const noteId = String(req.params.noteId);
    const deleted = await deleteStudentNote(req.user!.uid, noteId);
    if (!deleted) {
      await requireOwnedNote(req.user!.uid, noteId);
    }
    res.json({ deleted: true, noteId });
  } catch (error) {
    next(error);
  }
});
