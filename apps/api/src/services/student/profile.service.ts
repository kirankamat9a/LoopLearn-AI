import type {
  PreferredLearningStyle,
  StudentLearningHistoryResponse,
  StudentProfileDocument,
} from '@looplearn/shared';
import { AppError } from '../../errors/AppError.js';
import { requireFirestoreClient } from '../firebase/admin.js';
import {
  listAchievements,
  listLearningSessions,
  listQuizzes,
  listRevisionTasks,
  listUserDocuments,
  getStudentPerformance,
} from './performance.service.js';

export type ProfileCreateInput = {
  fullName: string;
  email: string;
  photoURL?: string;
  institution?: string;
  college?: string;
  department?: string;
  academicYear?: string;
  semester?: string;
  subjects?: string[];
  preferredLearningStyle?: PreferredLearningStyle;
  learningGoals?: string[];
  onboardingCompleted?: boolean;
  onboarding?: StudentProfileDocument['onboarding'];
  personalizedProfile?: StudentProfileDocument['personalizedProfile'];
};

export type ProfileUpdateInput = Partial<ProfileCreateInput>;

function cleanSubjectsList(list?: string[]): string[] {
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of list) {
    const trimmed = String(item ?? '').trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(trimmed);
    }
  }
  return out;
}

function normalizeProfileFields(
  uid: string,
  input: ProfileCreateInput,
  createdAt: string,
  now: string,
): StudentProfileDocument {
  const resolvedName = input.fullName.trim();
  const resolvedCollege = (input.college ?? input.institution ?? '').trim();
  const resolvedSemester = (input.semester ?? input.academicYear ?? '').trim();
  const resolvedSubjects = cleanSubjectsList(input.subjects ?? input.onboarding?.subjects);
  const preferredStyle = input.preferredLearningStyle ?? 'visual';
  const learningGoals = input.learningGoals ?? [];

  return {
    uid,
    name: resolvedName,
    fullName: resolvedName,
    email: input.email.trim(),
    ...(input.photoURL?.trim() ? { photoURL: input.photoURL.trim() } : {}),
    institution: resolvedCollege,
    college: resolvedCollege,
    department: (input.department ?? '').trim(),
    academicYear: resolvedSemester,
    semester: resolvedSemester,
    subjects: resolvedSubjects,
    preferredLearningStyle: preferredStyle,
    learningGoals,
    learningPreferences: {
      preferredStyle,
      goals: learningGoals,
      subjects: resolvedSubjects,
    },
    onboardingCompleted: input.onboardingCompleted ?? false,
    ...(input.onboarding ? { onboarding: { ...input.onboarding, subjects: resolvedSubjects.length ? resolvedSubjects : cleanSubjectsList(input.onboarding.subjects) } } : {}),
    ...(input.personalizedProfile ? { personalizedProfile: input.personalizedProfile } : {}),
    createdAt,
    updatedAt: now,
  };
}

export async function getStudentProfile(uid: string): Promise<StudentProfileDocument | null> {
  const db = requireFirestoreClient();
  const snap = await db.collection('users').doc(uid).get();
  if (!snap.exists) {
    return null;
  }
  return snap.data() as StudentProfileDocument;
}

/**
 * Creates a student profile document at `users/{uid}` without overwriting an existing student profile.
 */
export async function createStudentProfile(
  uid: string,
  input: ProfileCreateInput,
): Promise<StudentProfileDocument> {
  const db = requireFirestoreClient();
  const docRef = db.collection('users').doc(uid);
  const existing = await docRef.get();

  if (existing.exists) {
    throw new AppError(
      409,
      'PROFILE_ALREADY_EXISTS',
      'Student profile already exists; use update instead to avoid overwriting data.',
    );
  }

  const now = new Date().toISOString();
  const profile = normalizeProfileFields(uid, input, now, now);
  await docRef.set(profile);
  return profile;
}

/**
 * Safely creates or merges updates into `users/{uid}` while preserving existing fields and createdAt.
 */
export async function updateStudentProfile(
  uid: string,
  patch: ProfileUpdateInput,
): Promise<StudentProfileDocument> {
  const db = requireFirestoreClient();
  const docRef = db.collection('users').doc(uid);
  const existingSnap = await docRef.get();
  const existing = existingSnap.exists ? (existingSnap.data() as Partial<StudentProfileDocument>) : null;
  const now = new Date().toISOString();

  const mergedInput: ProfileCreateInput = {
    fullName: patch.fullName ?? existing?.fullName ?? existing?.name ?? 'Student',
    email: patch.email ?? existing?.email ?? '',
    photoURL: patch.photoURL ?? existing?.photoURL,
    institution: patch.institution ?? patch.college ?? existing?.institution ?? existing?.college ?? '',
    college: patch.college ?? patch.institution ?? existing?.college ?? existing?.institution ?? '',
    department: patch.department ?? existing?.department ?? '',
    academicYear: patch.academicYear ?? patch.semester ?? existing?.academicYear ?? existing?.semester ?? '',
    semester: patch.semester ?? patch.academicYear ?? existing?.semester ?? existing?.academicYear ?? '',
    subjects: patch.subjects ?? existing?.subjects ?? existing?.learningPreferences?.subjects ?? existing?.onboarding?.subjects ?? [],
    preferredLearningStyle:
      patch.preferredLearningStyle ?? existing?.preferredLearningStyle ?? 'visual',
    learningGoals: patch.learningGoals ?? existing?.learningGoals ?? [],
    onboardingCompleted: patch.onboardingCompleted ?? existing?.onboardingCompleted ?? false,
    onboarding: patch.onboarding ?? existing?.onboarding,
    personalizedProfile: patch.personalizedProfile ?? existing?.personalizedProfile,
  };

  if (!mergedInput.email) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Student email is required to initialize profile.');
  }

  const document = normalizeProfileFields(uid, mergedInput, existing?.createdAt ?? now, now);
  await docRef.set(document, { merge: true });
  return document;
}

/**
 * Updates only learning preferences (`preferredLearningStyle`, `learningGoals`, `learningPreferences`)
 * on `users/{uid}` without disturbing other student profile fields.
 */
export async function saveLearningPreferences(
  uid: string,
  preferences: {
    preferredLearningStyle: PreferredLearningStyle;
    learningGoals: string[];
  },
): Promise<StudentProfileDocument> {
  const db = requireFirestoreClient();
  const docRef = db.collection('users').doc(uid);
  const existing = await docRef.get();

  if (!existing.exists) {
    throw new AppError(404, 'PROFILE_NOT_FOUND', 'Student profile not found for this user.');
  }

  const now = new Date().toISOString();
  const updatePayload = {
    preferredLearningStyle: preferences.preferredLearningStyle,
    learningGoals: preferences.learningGoals,
    learningPreferences: {
      preferredStyle: preferences.preferredLearningStyle,
      goals: preferences.learningGoals,
    },
    updatedAt: now,
  };

  await docRef.set(updatePayload, { merge: true });
  const refreshed = await docRef.get();
  return refreshed.data() as StudentProfileDocument;
}

/**
 * Retrieves unified student learning history across Firestore collections strictly scoped to `uid`.
 */
export async function getStudentLearningHistory(
  uid: string,
): Promise<StudentLearningHistoryResponse> {
  const [profile, sessions, quizzes, performance, revisionTasks, achievements, documents] =
    await Promise.all([
      getStudentProfile(uid),
      listLearningSessions(uid, 30),
      listQuizzes(uid, 30),
      getStudentPerformance(uid),
      listRevisionTasks(uid),
      listAchievements(uid),
      listUserDocuments(uid),
    ]);

  return {
    uid,
    profile,
    sessions,
    quizzes,
    performance,
    revisionTasks,
    achievements,
    documentsCount: documents.length,
  };
}
