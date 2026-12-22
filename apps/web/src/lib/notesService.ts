import type { StudyNoteDocument } from '@looplearn/shared';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  orderBy,
  query,
  setDoc,
} from 'firebase/firestore';
import { apiClient } from './apiClient';
import { getFirebaseClientDb } from './firebase';

import { purgeLegacyClientCaches } from './studentSubjects';

function scopedCacheKey(uid: string | undefined): string {
  return `looplearn_notes_cache_v2_${uid || 'anon'}`;
}

function readLocalCache(uid: string | undefined): StudyNoteDocument[] {
  purgeLegacyClientCaches();
  if (!uid) return [];
  try {
    const raw = localStorage.getItem(scopedCacheKey(uid));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as StudyNoteDocument[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalCache(uid: string | undefined, notes: StudyNoteDocument[]): void {
  if (!uid) return;
  try {
    localStorage.setItem(scopedCacheKey(uid), JSON.stringify(notes));
  } catch {
    // Ignore storage quota issues
  }
}

export async function loadSavedNotes(uid: string | undefined): Promise<StudyNoteDocument[]> {
  purgeLegacyClientCaches();
  if (!uid) {
    return [];
  }

  const db = getFirebaseClientDb();
  if (db) {
    try {
      const q = query(collection(db, 'users', uid, 'notes'), orderBy('updatedAt', 'desc'));
      const snap = await getDocs(q);
      const notes: StudyNoteDocument[] = [];
      snap.forEach((d) => notes.push(d.data() as StudyNoteDocument));
      if (notes.length > 0) {
        writeLocalCache(uid, notes);
        return notes;
      }
    } catch {
      // Fall through cleanly to secured backend API
    }
  }

  try {
    const apiRes = await apiClient.listNotes();
    writeLocalCache(uid, apiRes.notes);
    return apiRes.notes;
  } catch {
    return readLocalCache(uid);
  }
}

function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const clean: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        clean[k] = stripUndefinedDeep(v);
      }
    }
    return clean as T;
  }
  return value;
}

export async function saveStudyNote(
  uid: string | undefined,
  note: StudyNoteDocument,
): Promise<StudyNoteDocument> {
  const updated: StudyNoteDocument = stripUndefinedDeep({
    ...note,
    updatedAt: new Date().toISOString(),
  });

  const cached = readLocalCache(uid);
  const nextCache = [updated, ...cached.filter((n) => n.noteId !== updated.noteId)];
  writeLocalCache(uid, nextCache);

  if (!uid) return updated;

  // Primary save via secured Express backend Admin SDK (writes both notes/{noteId} & users/{uid}/notes/{noteId})
  try {
    const apiSaved = await apiClient.saveNote(updated);
    return apiSaved.note;
  } catch {
    // Fallback to client Firestore SDK if backend write didn't complete
    const db = getFirebaseClientDb();
    if (db) {
      const ref = doc(db, 'users', uid, 'notes', updated.noteId);
      await setDoc(ref, updated, { merge: true });
    }
    return updated;
  }
}

export async function deleteStudyNote(
  uid: string | undefined,
  noteId: string,
): Promise<void> {
  const cached = readLocalCache(uid).filter((n) => n.noteId !== noteId);
  writeLocalCache(uid, cached);

  if (!uid) return;
  const db = getFirebaseClientDb();
  if (db) {
    await deleteDoc(doc(db, 'users', uid, 'notes', noteId));
  }
  void apiClient.deleteNote(noteId).catch(() => {});
}
