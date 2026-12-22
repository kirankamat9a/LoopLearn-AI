import type { TutorAnswerEnrichment, TutorModeId } from '@looplearn/shared';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { getFirebaseClientDb } from './firebase';

export interface TutorMessageRecord {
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

export async function loadTutorMessages(uid: string | undefined): Promise<TutorMessageRecord[]> {
  if (!uid) return [];
  const db = getFirebaseClientDb();
  if (!db) return [];

  try {
    const ref = doc(db, 'users', uid, 'tutor', 'active_thread');
    const snap = await getDoc(ref);
    if (!snap.exists()) return [];
    const data = snap.data() as { messages?: TutorMessageRecord[] };
    return Array.isArray(data.messages) ? data.messages : [];
  } catch {
    return [];
  }
}

export async function saveTutorMessages(
  uid: string | undefined,
  messages: TutorMessageRecord[],
): Promise<void> {
  if (!uid) return;
  const db = getFirebaseClientDb();
  if (!db) return;

  try {
    const ref = doc(db, 'users', uid, 'tutor', 'active_thread');
    // Keep last 40 turns cleanly inside Firestore document limits
    await setDoc(
      ref,
      {
        messages: messages.slice(-40),
        updatedAt: new Date().toISOString(),
      },
      { merge: true },
    );
  } catch {
    // Non-blocking persistence
  }
}
