import type {
  PersonalizedLearningProfile,
  PreferredLearningStyle,
  StudentOnboardingInput,
  StudentProfileDocument,
} from '@looplearn/shared';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { getCurrentIdToken, getFirebaseClientDb } from './firebase';

const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') ?? '';

const STYLE_ARCHETYPE: Record<PreferredLearningStyle, string> = {
  visual: 'Visual Pattern Architect',
  socratic: 'Socratic Deep-Thinker',
  'hands-on': 'Applied Systems Builder',
  analytical: 'First-Principles Analyst',
};

export function buildPersonalizedProfile(
  style: PreferredLearningStyle,
  onboarding: StudentOnboardingInput,
): PersonalizedLearningProfile {
  const weeklyTargetMinutes = onboarding.dailyStudyMinutes * 7;

  const adaptiveFocusMode: PersonalizedLearningProfile['adaptiveFocusMode'] =
    onboarding.difficultTopics.length >= 3
      ? 'scaffold'
      : onboarding.dailyStudyMinutes >= 60
        ? 'accelerated'
        : 'balanced';

  const recommendedLoopCadence =
    onboarding.dailyStudyMinutes <= 20
      ? '15-min Rapid Recall + 1 Diagnostic Probe'
      : onboarding.dailyStudyMinutes <= 45
        ? '25-min Deep Concept Loop + Adaptive Quiz'
        : '45-min Dual RAG Synthesis + Spaced Challenge';

  const priorityTopics =
    onboarding.difficultTopics.length > 0
      ? onboarding.difficultTopics.slice(0, 5)
      : onboarding.subjects.slice(0, 4);

  return {
    archetype: STYLE_ARCHETYPE[style],
    recommendedLoopCadence,
    adaptiveFocusMode,
    priorityTopics,
    weeklyTargetMinutes,
  };
}

export async function fetchStudentProfile(uid: string): Promise<StudentProfileDocument | null> {
  const db = getFirebaseClientDb();
  if (db) {
    const ref = doc(db, 'users', uid);
    const snapshot = await getDoc(ref);
    if (snapshot.exists()) {
      return snapshot.data() as StudentProfileDocument;
    }
  }

  // Fallback check against backend Firestore endpoint if available
  try {
    const token = await getCurrentIdToken();
    if (!token) return null;
    const response = await fetch(`${API_BASE}/api/profile/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) return null;
    const data = (await response.json()) as { profile: StudentProfileDocument | null };
    return data.profile;
  } catch {
    return null;
  }
}

export async function saveStudentProfile(
  profile: StudentProfileDocument,
): Promise<StudentProfileDocument> {
  const db = getFirebaseClientDb();
  if (!db) {
    throw new Error('Cloud Firestore is not initialized. Check your VITE_FIREBASE_* config.');
  }

  const resolvedName = (profile.name ?? profile.fullName).trim();
  const resolvedCollege = (profile.college ?? profile.institution).trim();

  const enriched: StudentProfileDocument = {
    ...profile,
    name: resolvedName,
    fullName: resolvedName,
    institution: resolvedCollege,
    college: resolvedCollege,
    learningPreferences: profile.learningPreferences ?? {
      preferredStyle: profile.preferredLearningStyle,
      goals: profile.learningGoals,
    },
    updatedAt: new Date().toISOString(),
  };

  const ref = doc(db, 'users', enriched.uid);
  await setDoc(ref, enriched, { merge: true });

  // Best-effort sync to Express backend if Firebase Admin is also configured
  try {
    const token = await getCurrentIdToken();
    if (token) {
      await fetch(`${API_BASE}/api/profile/me`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(enriched),
      });
    }
  } catch {
    // Primary persistence succeeded in Firestore; backend sync is optional
  }

  return enriched;
}
