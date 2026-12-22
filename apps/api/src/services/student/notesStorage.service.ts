import type { StudyNoteDocument } from '@looplearn/shared';
import { AppError } from '../../errors/AppError.js';
import { assertOwnership } from '../../middleware/auth.js';
import { requireFirestoreClient } from '../firebase/admin.js';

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

export async function listStudentNotes(uid: string): Promise<StudyNoteDocument[]> {
  const db = requireFirestoreClient();
  const snap = await db.collection('notes').where('ownerUid', '==', uid).get();
  const notes = snap.docs.map((d) => d.data() as StudyNoteDocument);
  return notes.sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''));
}

export async function getStudentNoteById(
  uid: string,
  noteId: string,
): Promise<StudyNoteDocument | null> {
  const db = requireFirestoreClient();
  const snap = await db.collection('notes').doc(noteId).get();
  if (!snap.exists) {
    return null;
  }
  const note = snap.data() as StudyNoteDocument;
  assertOwnership(note.ownerUid ?? note.userId, uid, 'study note');
  return note;
}

export async function saveStudentNote(
  uid: string,
  noteInput: StudyNoteDocument,
): Promise<StudyNoteDocument> {
  const db = requireFirestoreClient();
  const docRef = db.collection('notes').doc(noteInput.noteId);
  const existing = await docRef.get();

  if (existing.exists) {
    const data = existing.data() as StudyNoteDocument;
    assertOwnership(data.ownerUid ?? data.userId, uid, 'study note');
  }

  const now = new Date().toISOString();
  const payload: StudyNoteDocument = stripUndefinedDeep({
    ...noteInput,
    ownerUid: uid,
    userId: uid,
    createdAt: existing.exists
      ? ((existing.data() as StudyNoteDocument).createdAt ?? noteInput.createdAt ?? now)
      : noteInput.createdAt ?? now,
    updatedAt: now,
  });

  await Promise.all([
    docRef.set(payload, { merge: true }),
    db.collection('users').doc(uid).collection('notes').doc(payload.noteId).set(payload, {
      merge: true,
    }),
  ]);

  return payload;
}

export async function deleteStudentNote(uid: string, noteId: string): Promise<boolean> {
  const db = requireFirestoreClient();
  const docRef = db.collection('notes').doc(noteId);
  const existing = await docRef.get();

  if (!existing.exists) {
    return false;
  }
  const data = existing.data() as StudyNoteDocument;
  assertOwnership(data.ownerUid ?? data.userId, uid, 'study note');

  await Promise.all([
    docRef.delete(),
    db.collection('users').doc(uid).collection('notes').doc(noteId).delete(),
  ]);

  return true;
}

export async function requireOwnedNote(
  uid: string,
  noteId: string,
): Promise<StudyNoteDocument> {
  const note = await getStudentNoteById(uid, noteId);
  if (!note) {
    throw new AppError(404, 'NOTE_NOT_FOUND', 'Study note not found.');
  }
  return note;
}
