import type { QuizResultRecord } from '@looplearn/shared';
import {
  collection,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  setDoc,
} from 'firebase/firestore';
import { apiClient } from './apiClient';
import { getFirebaseClientDb } from './firebase';

import { purgeLegacyClientCaches } from './studentSubjects';

function scopedQuizKey(uid: string | undefined): string {
  return `looplearn_quiz_results_v2_${uid || 'anon'}`;
}

function readLocalResults(uid: string | undefined): QuizResultRecord[] {
  purgeLegacyClientCaches();
  if (!uid) return [];
  try {
    const raw = localStorage.getItem(scopedQuizKey(uid));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as QuizResultRecord[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function loadQuizResults(uid: string | undefined): Promise<QuizResultRecord[]> {
  purgeLegacyClientCaches();
  if (!uid) return [];

  const merged = new Map<string, QuizResultRecord>();

  // Authoritative backend quizzes collection (submitted & evaluated quizzes only)
  try {
    const res = await apiClient.listQuizzes();
    for (const q of res.quizzes ?? []) {
      merged.set(q.attemptId, q);
    }
  } catch {
    // Fall back gracefully if backend is unreachable
  }

  // Merge any client-persisted quiz_results not yet in backend list
  const db = getFirebaseClientDb();
  if (db) {
    try {
      const q = query(
        collection(db, 'users', uid, 'quiz_results'),
        orderBy('completedAt', 'desc'),
        limit(15),
      );
      const snap = await getDocs(q);
      snap.forEach((d) => {
        const rec = d.data() as QuizResultRecord;
        if (rec?.attemptId && !merged.has(rec.attemptId)) {
          merged.set(rec.attemptId, rec);
        }
      });
    } catch {
      // Ignore client Firestore permission/index fallback
    }
  }

  if (merged.size === 0) {
    return readLocalResults(uid);
  }

  return Array.from(merged.values()).sort((a, b) =>
    (b.completedAt ?? '').localeCompare(a.completedAt ?? ''),
  );
}

export async function saveQuizResult(
  uid: string | undefined,
  result: QuizResultRecord,
): Promise<{ savedToFirestore: boolean }> {
  if (!uid) {
    return { savedToFirestore: false };
  }
  try {
    const local = readLocalResults(uid);
    localStorage.setItem(scopedQuizKey(uid), JSON.stringify([result, ...local].slice(0, 15)));
  } catch {
    // Ignore storage errors
  }

  let savedToFirestore = false;
  const db = getFirebaseClientDb();
  if (db) {
    try {
      await setDoc(doc(db, 'users', uid, 'quiz_results', result.attemptId), result);
      savedToFirestore = true;
    } catch {
      savedToFirestore = false;
    }
  }

  // Sync quiz score + performance metrics to secured backend only if evaluate endpoint did not already persist it
  if (!result.persistedToFirestore) {
    try {
      await apiClient.saveQuizScore(result);
      savedToFirestore = true;
    } catch {
      // Fallback gracefully if offline
    }
  } else {
    savedToFirestore = true;
  }

  return { savedToFirestore };
}
