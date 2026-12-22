import type { RagChunk, RagDocumentRecord, RagSearchHit } from '@looplearn/shared';
import admin from 'firebase-admin';
import { assertOwnership } from '../../middleware/auth.js';
import { getFirestoreClient } from '../firebase/admin.js';

function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || a.length !== b.length) {
    return 0;
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

/**
 * Unpacks a Firestore VectorValue (`.toArray()`) or raw numeric array into `number[]`.
 * Rejects string-encoded embeddings.
 */
export function extractVectorArray(raw: unknown): number[] | undefined {
  if (!raw || typeof raw === 'string') {
    return undefined;
  }
  if (Array.isArray(raw)) {
    return raw.every((n) => typeof n === 'number') ? raw : undefined;
  }
  if (typeof (raw as { toArray?: () => number[] }).toArray === 'function') {
    const arr = (raw as { toArray: () => number[] }).toArray();
    return Array.isArray(arr) ? arr : undefined;
  }
  return undefined;
}

function normalizeHydratedChunk(raw: Record<string, unknown>): RagChunk {
  const textContent =
    typeof raw.content === 'string'
      ? raw.content
      : typeof raw.text === 'string'
        ? raw.text
        : '';
  const unpackedEmbedding = extractVectorArray(raw.embedding);

  return {
    id: String(raw.id ?? raw.chunkId ?? ''),
    chunkId: String(raw.chunkId ?? raw.id ?? ''),
    documentId: String(raw.documentId ?? ''),
    ownerUid: String(raw.ownerUid ?? raw.userId ?? ''),
    userId: String(raw.userId ?? raw.ownerUid ?? ''),
    title: String(raw.title ?? ''),
    folder: String(raw.folder ?? 'General'),
    pageNumber: Number(raw.pageNumber ?? 1),
    content: textContent,
    text: textContent,
    chunkIndex: Number(raw.chunkIndex ?? 0),
    tokenEstimate: Number(raw.tokenEstimate ?? Math.ceil(textContent.length / 4)),
    ...(raw.extractionSource === 'ocr' || raw.extractionSource === 'pdf-text'
      ? { extractionSource: raw.extractionSource }
      : {}),
    ...(unpackedEmbedding ? { embedding: unpackedEmbedding } : {}),
    createdAt: String(raw.createdAt ?? new Date().toISOString()),
  };
}

/**
 * User-scoped Scalable Document & Firestore Vector Store:
 * - Stores document metadata in `documents/{documentId}`.
 * - Stores extracted chunks in `documents/{documentId}/chunks/{chunkId}` with native
 *   Cloud Firestore `FieldValue.vector(...)` embeddings (`768` dims).
 */
class VectorStore {
  private readonly chunks: RagChunk[] = [];
  private readonly documents = new Map<string, RagDocumentRecord>();
  private readonly hydratedUsers = new Set<string>();

  private cacheChunk(chunk: RagChunk): void {
    const idx = this.chunks.findIndex((c) => c.id === chunk.id);
    if (idx === -1) {
      this.chunks.push(chunk);
    } else {
      this.chunks[idx] = chunk;
    }
  }

  private async hydrateUserFromFirestore(ownerUid: string): Promise<void> {
    if (this.hydratedUsers.has(ownerUid)) return;
    const db = getFirestoreClient();
    if (!db) return;

    const [primaryDocSnap, legacyDocSnap] = await Promise.all([
      db.collection('documents').where('ownerUid', '==', ownerUid).get(),
      db.collection('rag_documents').where('ownerUid', '==', ownerUid).get(),
    ]);

    const userDocIds = new Set<string>();
    legacyDocSnap.forEach((doc) => {
      const record = doc.data() as RagDocumentRecord;
      this.documents.set(record.documentId, record);
      userDocIds.add(record.documentId);
    });
    primaryDocSnap.forEach((doc) => {
      const record = doc.data() as RagDocumentRecord;
      this.documents.set(record.documentId, record);
      userDocIds.add(record.documentId);
    });

    const docIdList = Array.from(userDocIds);
    const subcollectionSnaps = await Promise.all(
      docIdList.map((docId) =>
        db.collection('documents').doc(docId).collection('chunks').get(),
      ),
    );
    subcollectionSnaps.forEach((snap, idx) => {
      const docId = docIdList[idx];
      const existing = this.documents.get(docId);
      if (snap.empty && existing && existing.chunkCount > 0 && existing.processingStatus === 'ready') {
        this.documents.set(docId, {
          ...existing,
          chunkCount: 0,
          processingStatus: 'failed',
        });
      }
      snap.forEach((chunkDoc) => {
        this.cacheChunk(normalizeHydratedChunk(chunkDoc.data()));
      });
    });

    this.hydratedUsers.add(ownerUid);
  }

  async findExistingDocumentByHash(
    ownerUid: string,
    contentHash: string,
  ): Promise<RagDocumentRecord | null> {
    await this.hydrateUserFromFirestore(ownerUid);
    const cachedMatch = Array.from(this.documents.values()).find(
      (doc) =>
        doc.ownerUid === ownerUid &&
        doc.contentHash === contentHash &&
        doc.processingStatus === 'ready' &&
        doc.chunkCount > 0,
    );
    if (cachedMatch) {
      const existingCachedChunks = await this.getDocumentChunksForUser(
        cachedMatch.documentId,
        ownerUid,
      );
      if (existingCachedChunks.length > 0) {
        return cachedMatch;
      }
    }

    const db = getFirestoreClient();
    if (!db) return null;

    const snap = await db.collection('documents').where('ownerUid', '==', ownerUid).get();
    for (const docSnap of snap.docs) {
      const data = docSnap.data() as RagDocumentRecord;
      if (
        data.contentHash === contentHash &&
        data.processingStatus === 'ready' &&
        data.chunkCount > 0
      ) {
        // Verify chunk subcollection actually exists in Firestore before deduplicating
        const chunkCheckSnap = await db
          .collection('documents')
          .doc(data.documentId)
          .collection('chunks')
          .limit(1)
          .get();
        if (chunkCheckSnap.empty) {
          continue;
        }
        this.documents.set(data.documentId, data);
        return data;
      }
    }

    return null;
  }

  async addDocumentAndChunks(
    record: RagDocumentRecord,
    newChunks: RagChunk[],
  ): Promise<{ persistedToFirestore: boolean }> {
    const normalizedRecord: RagDocumentRecord = {
      ...record,
      userId: record.userId ?? record.ownerUid,
      fileName: record.fileName ?? `${record.title}.pdf`,
      fileSize: record.fileSize ?? 0,
      uploadDate: record.uploadDate ?? record.createdAt,
      processingStatus: record.processingStatus ?? 'ready',
    };

    const db = getFirestoreClient();
    if (!db) {
      this.documents.set(normalizedRecord.documentId, normalizedRecord);
      for (const chunk of newChunks) {
        this.cacheChunk({
          ...chunk,
          chunkId: chunk.chunkId ?? chunk.id,
          userId: chunk.userId ?? chunk.ownerUid,
          text: chunk.text ?? chunk.content,
        });
      }
      return { persistedToFirestore: false };
    }

    const cleanMetadata = normalizedRecord.metadata
      ? Object.fromEntries(
          Object.entries(normalizedRecord.metadata).filter(([, v]) => v !== undefined),
        )
      : undefined;
    const firestoreRecord = {
      ...normalizedRecord,
      ...(cleanMetadata && Object.keys(cleanMetadata).length > 0
        ? { metadata: cleanMetadata }
        : {}),
    };
    if (!cleanMetadata || Object.keys(cleanMetadata).length === 0) {
      delete firestoreRecord.metadata;
    }

    // Write chunk subcollection documents FIRST in smaller 200-item batches so parent doc
    // is never marked `ready` unless all chunks & vectors are safely persisted in Firestore.
    const writtenRefs: FirebaseFirestore.DocumentReference[] = [];
    try {
      for (let i = 0; i < newChunks.length; i += 200) {
        const slice = newChunks.slice(i, i + 200);
        const batch = db.batch();
        for (const chunk of slice) {
          const vectorValue =
            chunk.embedding && chunk.embedding.length > 0
              ? admin.firestore.FieldValue.vector(chunk.embedding)
              : undefined;

          const firestoreChunk: Record<string, unknown> = {
            id: chunk.id,
            chunkId: chunk.chunkId ?? chunk.id,
            documentId: chunk.documentId,
            ownerUid: chunk.ownerUid,
            userId: chunk.userId ?? chunk.ownerUid,
            title: chunk.title,
            folder: chunk.folder,
            pageNumber: chunk.pageNumber,
            chunkIndex: chunk.chunkIndex,
            text: chunk.text ?? chunk.content,
            content: chunk.content,
            tokenEstimate: chunk.tokenEstimate,
            ...(chunk.extractionSource ? { extractionSource: chunk.extractionSource } : {}),
            createdAt: chunk.createdAt,
          };
          if (vectorValue) {
            firestoreChunk.embedding = vectorValue;
          }

          const subRef = db
            .collection('documents')
            .doc(normalizedRecord.documentId)
            .collection('chunks')
            .doc(chunk.id);
          batch.set(subRef, firestoreChunk, { merge: true });
          writtenRefs.push(subRef);
        }
        await batch.commit();
      }

      await Promise.all([
        db.collection('documents').doc(normalizedRecord.documentId).set(firestoreRecord, { merge: true }),
        db.collection('rag_documents').doc(normalizedRecord.documentId).set(firestoreRecord, { merge: true }),
      ]);
    } catch (err) {
      // Clean up any partial chunk writes so orphaned half-indexed documents never persist
      for (let i = 0; i < writtenRefs.length; i += 200) {
        const cleanupBatch = db.batch();
        writtenRefs.slice(i, i + 200).forEach((ref) => cleanupBatch.delete(ref));
        await cleanupBatch.commit().catch(() => {});
      }
      throw err;
    }

    this.documents.set(normalizedRecord.documentId, normalizedRecord);
    for (const chunk of newChunks) {
      this.cacheChunk({
        ...chunk,
        chunkId: chunk.chunkId ?? chunk.id,
        userId: chunk.userId ?? chunk.ownerUid,
        text: chunk.text ?? chunk.content,
      });
    }

    return { persistedToFirestore: true };
  }

  async listDocumentsForUser(ownerUid: string): Promise<RagDocumentRecord[]> {
    const db = getFirestoreClient();
    if (db) {
      const [byOwnerSnap, byUserIdSnap, legacySnap] = await Promise.all([
        db.collection('documents').where('ownerUid', '==', ownerUid).get(),
        db.collection('documents').where('userId', '==', ownerUid).get(),
        db.collection('rag_documents').where('ownerUid', '==', ownerUid).get(),
      ]);

      const merged = new Map<string, RagDocumentRecord>();
      const ingestSnap = (snap: FirebaseFirestore.QuerySnapshot) => {
        snap.forEach((doc) => {
          const data = doc.data() as RagDocumentRecord;
          const docId = data.documentId || doc.id;
          const normalized: RagDocumentRecord = {
            ...data,
            documentId: docId,
            ownerUid: data.ownerUid ?? data.userId ?? ownerUid,
            userId: data.userId ?? data.ownerUid ?? ownerUid,
            lastOpenedAt: data.lastOpenedAt ?? data.uploadDate ?? new Date().toISOString(),
          };
          merged.set(docId, normalized);
          this.documents.set(docId, normalized);
        });
      };

      ingestSnap(legacySnap);
      ingestSnap(byUserIdSnap);
      ingestSnap(byOwnerSnap);

      return Array.from(merged.values()).sort((a, b) =>
        (b.lastOpenedAt ?? b.uploadDate ?? '').localeCompare(a.lastOpenedAt ?? a.uploadDate ?? ''),
      );
    }

    return Array.from(this.documents.values())
      .filter((doc) => (doc.ownerUid ?? doc.userId) === ownerUid)
      .sort((a, b) =>
        (b.lastOpenedAt ?? b.uploadDate ?? '').localeCompare(a.lastOpenedAt ?? a.uploadDate ?? ''),
      );
  }

  async getDocumentForUser(
    documentId: string,
    ownerUid: string,
  ): Promise<RagDocumentRecord | null> {
    await this.hydrateUserFromFirestore(ownerUid);
    const cached = this.documents.get(documentId);
    if (cached) {
      assertOwnership(cached.ownerUid ?? cached.userId, ownerUid, 'document');
      return cached;
    }

    const db = getFirestoreClient();
    if (!db) {
      return null;
    }

    const snap = await db.collection('documents').doc(documentId).get();
    if (!snap.exists) {
      return null;
    }

    const record = snap.data() as RagDocumentRecord;
    assertOwnership(record.ownerUid ?? record.userId, ownerUid, 'document');
    this.documents.set(documentId, record);
    return record;
  }

  async getDocumentChunksForUser(documentId: string, ownerUid: string): Promise<RagChunk[]> {
    const doc = await this.getDocumentForUser(documentId, ownerUid);
    if (!doc) {
      return [];
    }

    const db = getFirestoreClient();
    if (db) {
      const snap = await db
        .collection('documents')
        .doc(documentId)
        .collection('chunks')
        .get();
      if (!snap.empty) {
        const subChunks = snap.docs.map((d) => normalizeHydratedChunk(d.data()));
        subChunks.forEach((c) => this.cacheChunk(c));
        return subChunks.sort((a, b) => a.chunkIndex - b.chunkIndex);
      }
      for (let i = this.chunks.length - 1; i >= 0; i -= 1) {
        if (this.chunks[i].documentId === documentId && this.chunks[i].ownerUid === ownerUid) {
          this.chunks.splice(i, 1);
        }
      }
      return [];
    }

    return this.chunks
      .filter((c) => c.documentId === documentId && c.ownerUid === ownerUid)
      .sort((a, b) => a.chunkIndex - b.chunkIndex);
  }

  async deleteDocumentForUser(documentId: string, ownerUid: string): Promise<boolean> {
    const doc = await this.getDocumentForUser(documentId, ownerUid);
    if (!doc) return false;

    this.documents.delete(documentId);
    for (let i = this.chunks.length - 1; i >= 0; i -= 1) {
      if (this.chunks[i].documentId === documentId && this.chunks[i].ownerUid === ownerUid) {
        this.chunks.splice(i, 1);
      }
    }

    const db = getFirestoreClient();
    if (db) {
      const subChunkSnap = await db
        .collection('documents')
        .doc(documentId)
        .collection('chunks')
        .get();
      for (let i = 0; i < subChunkSnap.docs.length; i += 400) {
        const batch = db.batch();
        subChunkSnap.docs.slice(i, i + 400).forEach((s) => batch.delete(s.ref));
        await batch.commit();
      }

      await Promise.all([
        db.collection('documents').doc(documentId).delete(),
        db.collection('rag_documents').doc(documentId).delete(),
      ]);

      const legacyChunkSnap = await db
        .collection('rag_chunks')
        .where('documentId', '==', documentId)
        .where('ownerUid', '==', ownerUid)
        .get();
      if (!legacyChunkSnap.empty) {
        const batch = db.batch();
        legacyChunkSnap.forEach((snap) => batch.delete(snap.ref));
        await batch.commit();
      }
    }

    return true;
  }

  async searchByEmbedding(
    queryEmbedding: number[],
    options: { topK?: number; documentId?: string; documentIds?: string[]; ownerUid?: string } = {},
  ): Promise<RagSearchHit[]> {
    const topK = options.topK ?? 5;

    if (!options.ownerUid) {
      return [];
    }

    const db = getFirestoreClient();
    let pool: RagChunk[] = [];

    if (db) {
      let targetDocIds: string[] = [];
      if (options.documentIds && options.documentIds.length > 0) {
        targetDocIds = Array.from(new Set(options.documentIds));
      } else if (options.documentId) {
        targetDocIds = [options.documentId];
      } else {
        const docs = await this.listDocumentsForUser(options.ownerUid);
        targetDocIds = docs.map((d) => d.documentId);
      }

      const perDocChunks = await Promise.all(
        targetDocIds.map((docId) =>
          this.getDocumentChunksForUser(docId, options.ownerUid!).catch(() => [] as RagChunk[]),
        ),
      );
      pool = perDocChunks.flat();
    } else {
      const allowedSet =
        options.documentIds && options.documentIds.length > 0
          ? new Set(options.documentIds)
          : options.documentId
            ? new Set([options.documentId])
            : null;
      pool = this.chunks.filter(
        (chunk) =>
          chunk.ownerUid === options.ownerUid && (!allowedSet || allowedSet.has(chunk.documentId)),
      );
    }

    return pool
      .filter((chunk) => Array.isArray(chunk.embedding) && chunk.embedding.length > 0)
      .map((chunk) => ({
        chunkId: chunk.id,
        documentId: chunk.documentId,
        title: chunk.title,
        pageNumber: chunk.pageNumber,
        content: chunk.content,
        score: cosineSimilarity(queryEmbedding, chunk.embedding!),
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, topK);
  }

  getChunkCountForUser(ownerUid?: string): number {
    if (!ownerUid) return 0;
    return this.chunks.filter((c) => c.ownerUid === ownerUid).length;
  }
}

export const vectorStore = new VectorStore();
