import crypto from 'node:crypto';
import type { RagChatMessageRecord, RagConversationRecord } from '@looplearn/shared';
import { AppError } from '../../errors/AppError.js';
import { assertOwnership } from '../../middleware/auth.js';
import { getFirestoreClient } from '../firebase/admin.js';

const memoryThreads = new Map<string, Map<string, RagConversationRecord>>();

function getUserCache(uid: string): Map<string, RagConversationRecord> {
  let map = memoryThreads.get(uid);
  if (!map) {
    map = new Map();
    memoryThreads.set(uid, map);
  }
  return map;
}

export async function listRagConversations(uid: string): Promise<RagConversationRecord[]> {
  const db = getFirestoreClient();
  const userCache = getUserCache(uid);

  if (db) {
    const snap = await db.collection('users').doc(uid).collection('rag_conversations').get();
    for (const d of snap.docs) {
      const rec = d.data() as RagConversationRecord;
      if (rec.ownerUid === uid) {
        userCache.set(rec.conversationId, rec);
      }
    }
  }

  return Array.from(userCache.values())
    .filter((c) => c.ownerUid === uid)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function getRagConversation(
  uid: string,
  conversationId: string,
): Promise<RagConversationRecord | null> {
  const userCache = getUserCache(uid);
  const cached = userCache.get(conversationId);
  if (cached) {
    assertOwnership(cached.ownerUid, uid, 'RAG conversation');
    return cached;
  }

  const db = getFirestoreClient();
  if (!db) {
    return null;
  }

  const snap = await db
    .collection('users')
    .doc(uid)
    .collection('rag_conversations')
    .doc(conversationId)
    .get();

  if (!snap.exists) {
    return null;
  }

  const record = snap.data() as RagConversationRecord;
  assertOwnership(record.ownerUid, uid, 'RAG conversation');
  userCache.set(conversationId, record);
  return record;
}

export async function createRagConversation(
  uid: string,
  input: { title?: string; documentIds?: string[] } = {},
): Promise<RagConversationRecord> {
  const now = new Date().toISOString();
  const conversationId = `ragconv_${crypto.randomUUID().slice(0, 12)}`;
  const record: RagConversationRecord = {
    conversationId,
    ownerUid: uid,
    title: input.title?.trim() || 'Document Study Session',
    documentIds: input.documentIds ?? [],
    messages: [],
    createdAt: now,
    updatedAt: now,
  };

  getUserCache(uid).set(conversationId, record);

  const db = getFirestoreClient();
  if (db) {
    await db
      .collection('users')
      .doc(uid)
      .collection('rag_conversations')
      .doc(conversationId)
      .set(record);
  }

  return record;
}

export async function appendRagConversationMessages(
  uid: string,
  conversationId: string,
  documentIds: string[],
  newMessages: RagChatMessageRecord[],
): Promise<RagConversationRecord> {
  const existing = await getRagConversation(uid, conversationId);
  const now = new Date().toISOString();

  const mergedDocs = Array.from(
    new Set([...(existing?.documentIds ?? []), ...documentIds]),
  );

  const firstUserText = newMessages.find((m) => m.role === 'user')?.content;
  const title =
    existing && existing.messages.length > 0
      ? existing.title
      : firstUserText
        ? firstUserText.slice(0, 56) + (firstUserText.length > 56 ? '…' : '')
        : existing?.title ?? 'Document Study Session';

  const updated: RagConversationRecord = {
    conversationId,
    ownerUid: uid,
    title,
    documentIds: mergedDocs,
    messages: [...(existing?.messages ?? []), ...newMessages].slice(-50),
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };

  getUserCache(uid).set(conversationId, updated);

  const db = getFirestoreClient();
  if (db) {
    await db
      .collection('users')
      .doc(uid)
      .collection('rag_conversations')
      .doc(conversationId)
      .set(updated, { merge: true });
  }

  return updated;
}

export async function clearOrDeleteRagConversation(
  uid: string,
  conversationId: string,
  clearOnly = false,
): Promise<{ cleared: boolean; deleted: boolean }> {
  const existing = await getRagConversation(uid, conversationId);
  if (!existing) {
    throw new AppError(404, 'CONVERSATION_NOT_FOUND', 'RAG conversation not found.');
  }

  const db = getFirestoreClient();
  if (clearOnly) {
    const clearedRecord: RagConversationRecord = {
      ...existing,
      messages: [],
      updatedAt: new Date().toISOString(),
    };
    getUserCache(uid).set(conversationId, clearedRecord);
    if (db) {
      await db
        .collection('users')
        .doc(uid)
        .collection('rag_conversations')
        .doc(conversationId)
        .set(clearedRecord, { merge: true });
    }
    return { cleared: true, deleted: false };
  }

  getUserCache(uid).delete(conversationId);
  if (db) {
    await db
      .collection('users')
      .doc(uid)
      .collection('rag_conversations')
      .doc(conversationId)
      .delete();
  }
  return { cleared: true, deleted: true };
}
