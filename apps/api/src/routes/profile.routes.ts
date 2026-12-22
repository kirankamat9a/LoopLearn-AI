import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import {
  createStudentProfile,
  getStudentLearningHistory,
  getStudentProfile,
  saveLearningPreferences,
  updateStudentProfile,
} from '../services/student/profile.service.js';

const learningStyleSchema = z.enum(['visual', 'socratic', 'hands-on', 'analytical']);

const profileCreateSchema = z.object({
  fullName: z.string().min(2).max(120),
  email: z.string().email(),
  photoURL: z.string().max(600).optional(),
  institution: z.string().max(160).optional(),
  college: z.string().max(160).optional(),
  department: z.string().max(120).optional().default(''),
  academicYear: z.string().max(60).optional().default(''),
  semester: z.string().max(60).optional(),
  subjects: z.array(z.string().max(80)).max(25).optional(),
  preferredLearningStyle: learningStyleSchema.optional().default('visual'),
  learningGoals: z.array(z.string().max(120)).max(12).optional().default([]),
  onboardingCompleted: z.boolean().optional().default(false),
  onboarding: z
    .object({
      subjects: z.array(z.string().max(80)).max(25),
      learningGoals: z.array(z.string().max(120)).max(12),
      difficultTopics: z.array(z.string().max(100)).max(20),
      dailyStudyMinutes: z.number().int().min(10).max(480),
      completedAt: z.string(),
    })
    .optional(),
  personalizedProfile: z
    .object({
      archetype: z.string().max(120),
      recommendedLoopCadence: z.string().max(160),
      adaptiveFocusMode: z.enum(['scaffold', 'balanced', 'accelerated']),
      priorityTopics: z.array(z.string().max(100)).max(20),
      weeklyTargetMinutes: z.number().int().min(70).max(3360),
    })
    .optional(),
});

const profileUpdateSchema = profileCreateSchema.partial();

const preferencesSchema = z.object({
  preferredLearningStyle: learningStyleSchema,
  learningGoals: z.array(z.string().max(120)).min(1).max(12),
});

export const profileRouter = Router();

profileRouter.use(requireAuth);

profileRouter.get('/me', async (req: AuthenticatedRequest, res, next) => {
  try {
    const profile = await getStudentProfile(req.user!.uid);
    res.json({ profile });
  } catch (error) {
    next(error);
  }
});

profileRouter.post('/me', async (req: AuthenticatedRequest, res, next) => {
  try {
    const parsed = profileCreateSchema.parse(req.body);
    const profile = await createStudentProfile(req.user!.uid, parsed);
    res.status(201).json({ profile });
  } catch (error) {
    next(error);
  }
});

profileRouter.put('/me', async (req: AuthenticatedRequest, res, next) => {
  try {
    const parsed = profileUpdateSchema.parse(req.body);
    const profile = await updateStudentProfile(req.user!.uid, {
      ...parsed,
      email: parsed.email ?? req.user!.email,
    });
    res.json({ profile });
  } catch (error) {
    next(error);
  }
});

profileRouter.patch('/preferences', async (req: AuthenticatedRequest, res, next) => {
  try {
    const parsed = preferencesSchema.parse(req.body);
    const profile = await saveLearningPreferences(req.user!.uid, parsed);
    res.json({ profile });
  } catch (error) {
    next(error);
  }
});

profileRouter.get('/history', async (req: AuthenticatedRequest, res, next) => {
  try {
    const history = await getStudentLearningHistory(req.user!.uid);
    res.json(history);
  } catch (error) {
    next(error);
  }
});
