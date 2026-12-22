import type { DashboardTelemetry, StudentProfileDocument } from '@looplearn/shared';
import { saveStudentProfile } from './studentProfileService';

const LEGACY_CACHE_KEYS = [
  'looplearn_notes_cache_v1',
  'looplearn_quiz_results_v1',
  'looplearn_adaptive_practice_v1',
  'looplearn_revision_planner_v1',
  'looplearn_subjects_v1',
];

const IGNORED_GENERIC_LABELS = new Set([
  'general',
  'documents',
  'lectures',
  'uploaded study material',
]);

export function purgeLegacyClientCaches(): void {
  try {
    for (const key of LEGACY_CACHE_KEYS) {
      localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage access failures
  }
}

export function cleanSubjectList(rawList: Array<string | undefined | null>): string[] {
  const seen = new Map<string, string>();
  for (const entry of rawList) {
    const trimmed = String(entry ?? '').trim();
    if (!trimmed) continue;
    const low = trimmed.toLowerCase();
    if (IGNORED_GENERIC_LABELS.has(low)) continue;
    if (!seen.has(low)) {
      seen.set(low, trimmed);
    }
  }
  return Array.from(seen.values());
}

/**
 * Single synchronized source of truth for student subjects across the entire LoopLearn AI website.
 * Strictly built from real profile subjects + actual Firestore study records (never hardcoded defaults).
 */
export function deriveStudentSubjects(
  profile?: StudentProfileDocument | null,
  telemetry?: DashboardTelemetry | null,
  extraSubjects: string[] = [],
): string[] {
  return cleanSubjectList([
    ...(telemetry?.subjects ?? []),
    ...(profile?.subjects ?? []),
    ...(profile?.learningPreferences?.subjects ?? []),
    ...(profile?.onboarding?.subjects ?? []),
    ...(telemetry?.subjectPerformance.map((s) => s.subject) ?? []),
    ...(telemetry?.weakConcepts.map((w) => w.subject) ?? []),
    ...extraSubjects,
  ]);
}

export async function addStudentSubject(
  profile: StudentProfileDocument,
  subjectName: string,
): Promise<StudentProfileDocument> {
  const cleaned = subjectName.trim();
  if (!cleaned) {
    throw new Error('Enter a valid subject name.');
  }

  const nextSubjects = cleanSubjectList([
    ...(profile.subjects ?? []),
    ...(profile.learningPreferences?.subjects ?? []),
    ...(profile.onboarding?.subjects ?? []),
    cleaned,
  ]);

  return saveStudentProfile({
    ...profile,
    subjects: nextSubjects,
    learningPreferences: {
      preferredStyle: profile.preferredLearningStyle,
      goals: profile.learningGoals ?? [],
      subjects: nextSubjects,
    },
    ...(profile.onboarding
      ? {
          onboarding: {
            ...profile.onboarding,
            subjects: nextSubjects,
          },
        }
      : {}),
  });
}

export async function removeStudentSubject(
  profile: StudentProfileDocument,
  subjectName: string,
): Promise<StudentProfileDocument> {
  const target = subjectName.trim().toLowerCase();
  const filterOut = (arr?: string[]) =>
    cleanSubjectList(arr ?? []).filter((s) => s.toLowerCase() !== target);

  const nextSubjects = filterOut([
    ...(profile.subjects ?? []),
    ...(profile.learningPreferences?.subjects ?? []),
    ...(profile.onboarding?.subjects ?? []),
  ]);

  return saveStudentProfile({
    ...profile,
    subjects: nextSubjects,
    learningPreferences: {
      preferredStyle: profile.preferredLearningStyle,
      goals: profile.learningGoals ?? [],
      subjects: nextSubjects,
    },
    ...(profile.onboarding
      ? {
          onboarding: {
            ...profile.onboarding,
            subjects: nextSubjects,
          },
        }
      : {}),
  });
}
