import type { RagSearchHit, ServiceReadiness } from '@looplearn/shared';
import admin from 'firebase-admin';
import { AppError } from '../../errors/AppError.js';
import { assertOwnership } from '../../middleware/auth.js';
import { EMBEDDING_DIMENSION, embedSearchQuery } from '../ai/gemini.service.js';
import { getFirestoreClient, requireFirestoreClient } from '../firebase/admin.js';
import { extractVectorArray, vectorStore } from './vectorStore.js';

export const DEFAULT_VECTOR_TOP_K = 5;
export const DEFAULT_SIMILARITY_THRESHOLD = 0.35;

export const VECTOR_INDEX_GCLOUD_COMMAND =
  'gcloud firestore indexes composite create --project=looplearn-ai --collection-group=chunks --query-scope=COLLECTION --field-config=vector-config=\'{"dimension":"768","flat": "{}"}\',field-path=embedding';

export const VECTOR_INDEX_FIREBASE_COMMAND = 'firebase deploy --only firestore:indexes';

export interface SemanticVectorSearchOptions {
  ownerUid: string;
  query: string;
  documentId?: string;
  topK?: number;
  similarityThreshold?: number;
}

export interface SemanticVectorSearchResult {
  query: string;
  topK: number;
  similarityThreshold: number;
  dimensions: number;
  hits: RagSearchHit[];
}

function isMissingVectorIndexError(error: unknown): boolean {
  const err = error as { code?: number | string; message?: string };
  const msg = err?.message ?? String(error);
  return (
    err?.code === 9 ||
    msg.includes('FAILED_PRECONDITION') ||
    msg.includes('Missing vector index')
  );
}

/**
 * Performs native Cloud Firestore `findNearest()` semantic vector search with cosine distance,
 * generating a 768-dim RETRIEVAL_QUERY embedding and strictly enforcing student document ownership.
 */
export async function semanticVectorSearch(
  options: SemanticVectorSearchOptions,
): Promise<SemanticVectorSearchResult> {
  const db = requireFirestoreClient();
  const topK = Math.max(1, Math.min(20, options.topK ?? DEFAULT_VECTOR_TOP_K));
  const similarityThreshold =
    options.similarityThreshold ?? DEFAULT_SIMILARITY_THRESHOLD;

  const queryVector = await embedSearchQuery(options.query);
  const queryVectorField = admin.firestore.FieldValue.vector(queryVector);

  let targetDocumentIds: string[] = [];

  if (options.documentId) {
    const doc = await vectorStore.getDocumentForUser(options.documentId, options.ownerUid);
    if (!doc) {
      throw new AppError(404, 'DOCUMENT_NOT_FOUND', 'Document not found.');
    }
    assertOwnership(doc.ownerUid ?? doc.userId, options.ownerUid, 'document');
    targetDocumentIds = [doc.documentId];
  } else {
    const ownedDocs = await vectorStore.listDocumentsForUser(options.ownerUid);
    targetDocumentIds = ownedDocs.map((d) => d.documentId);
  }

  if (targetDocumentIds.length === 0) {
    return {
      query: options.query,
      topK,
      similarityThreshold,
      dimensions: queryVector.length,
      hits: [],
    };
  }

  try {
    const hitSnapshots = await Promise.all(
      targetDocumentIds.map((docId) =>
        db
          .collection('documents')
          .doc(docId)
          .collection('chunks')
          .findNearest({
            vectorField: 'embedding',
            queryVector: queryVectorField,
            limit: topK,
            distanceMeasure: 'COSINE',
            distanceResultField: 'vectorDistance',
          })
          .get(),
      ),
    );

    const allHits: RagSearchHit[] = [];
    for (const snap of hitSnapshots) {
      for (const docSnap of snap.docs) {
        const data = docSnap.data();
        const docOwner = String(data.ownerUid ?? data.userId ?? '');
        if (docOwner !== options.ownerUid) {
          continue;
        }
        const rawDistance =
          typeof data.vectorDistance === 'number' ? data.vectorDistance : 1;
        const similarity = Number(Math.max(0, Math.min(1, 1 - rawDistance)).toFixed(4));
        if (similarity < similarityThreshold) {
          continue;
        }

        const content =
          typeof data.text === 'string'
            ? data.text
            : typeof data.content === 'string'
              ? data.content
              : '';

        allHits.push({
          chunkId: String(data.chunkId ?? data.id ?? docSnap.id),
          documentId: String(data.documentId ?? ''),
          title: String(data.title ?? ''),
          pageNumber: Number(data.pageNumber ?? 1),
          content,
          score: similarity,
        });
      }
    }

    const sortedHits = allHits.sort((a, b) => b.score - a.score).slice(0, topK);

    console.info('[VectorSearch] Native Firestore findNearest() executed', {
      collectionGroup: 'chunks',
      vectorField: 'embedding',
      dimensions: queryVector.length,
      distanceMeasure: 'COSINE',
      ownerUid: options.ownerUid,
      documentCount: targetDocumentIds.length,
      hitsCount: sortedHits.length,
    });

    return {
      query: options.query,
      topK,
      similarityThreshold,
      dimensions: queryVector.length,
      hits: sortedHits,
    };
  } catch (error) {
    if (isMissingVectorIndexError(error)) {
      console.warn('[VectorSearch] Native findNearest() index pending — caller may use cosine fallback', {
        ownerUid: options.ownerUid,
        documentIds: targetDocumentIds,
      });
      throw new AppError(
        503,
        'VECTOR_INDEX_PENDING',
        'Firestore vector index is Pending for collection "chunks" (field "embedding", 768 dims, COSINE).',
        VECTOR_INDEX_GCLOUD_COMMAND,
      );
    }
    throw error;
  }
}

export interface VectorDatabaseHealth {
  vectorStorage: ServiceReadiness;
  vectorSearch: ServiceReadiness;
  vectorIndex: ServiceReadiness;
}

/**
 * Verifies real Firestore FieldValue.vector storage (768-dim write/read/unpack)
 * and runs a real `findNearest()` probe to determine whether the Firestore vector
 * index is Ready or Pending.
 */
export async function verifyVectorDatabaseHealth(): Promise<VectorDatabaseHealth> {
  const checkedAt = new Date().toISOString();
  const db = getFirestoreClient();

  if (!db) {
    return {
      vectorStorage: {
        configured: false,
        status: 'unconfigured',
        statusLabel: 'Not Configured',
        checkedAt,
        detail: 'Requires Firebase Admin / Cloud Firestore configuration.',
      },
      vectorSearch: {
        configured: false,
        status: 'unconfigured',
        statusLabel: 'Not Configured',
        checkedAt,
        detail: 'Requires Cloud Firestore vector database.',
      },
      vectorIndex: {
        configured: false,
        status: 'unconfigured',
        statusLabel: 'Not Configured',
        checkedAt,
        detail: `Pending Firestore configuration. Index command: ${VECTOR_INDEX_GCLOUD_COMMAND}`,
      },
    };
  }

  const probeCol = db.collection('documents').doc('__vector_health_probe').collection('chunks');
  const probeRef = probeCol.doc('probe_768');
  const unitVec = Array.from({ length: EMBEDDING_DIMENSION }, (_, i) =>
    i === 0 ? 1 : 0,
  );

  let vectorStorage: ServiceReadiness;
  let vectorSearch: ServiceReadiness;
  let vectorIndex: ServiceReadiness;

  try {
    await probeRef.set({
      id: 'probe_768',
      documentId: '__vector_health_probe',
      userId: '__system_health',
      ownerUid: '__system_health',
      pageNumber: 1,
      chunkIndex: 0,
      text: 'LoopLearn AI 768-dim vector storage probe',
      embedding: admin.firestore.FieldValue.vector(unitVec),
      createdAt: checkedAt,
    });

    const snap = await probeRef.get();
    const unpacked = snap.exists ? extractVectorArray(snap.data()?.embedding) : undefined;
    const storageOk = Boolean(unpacked && unpacked.length === EMBEDDING_DIMENSION);

    vectorStorage = storageOk
      ? {
          configured: true,
          status: 'ready',
          statusLabel: 'Working',
          checkedAt,
          detail: `Firestore FieldValue.vector working (${EMBEDDING_DIMENSION}-dim read/write verified).`,
        }
      : {
          configured: false,
          status: 'degraded',
          statusLabel: 'Failed',
          checkedAt,
          detail: 'Failed to unpack 768-dimensional VectorValue from Firestore.',
        };

    try {
      await probeCol
        .findNearest({
          vectorField: 'embedding',
          queryVector: admin.firestore.FieldValue.vector(unitVec),
          limit: 1,
          distanceMeasure: 'COSINE',
          distanceResultField: 'vectorDistance',
        })
        .get();

      vectorIndex = {
        configured: true,
        status: 'ready',
        statusLabel: 'Connected',
        checkedAt,
        detail: 'Vector Index Ready (chunks.embedding, 768 dims, COSINE).',
      };
      vectorSearch = {
        configured: true,
        status: 'ready',
        statusLabel: 'Connected',
        checkedAt,
        detail: 'Native Firestore findNearest() semantic vector search connected.',
      };
    } catch (searchError) {
      if (isMissingVectorIndexError(searchError)) {
        vectorIndex = {
          configured: false,
          status: 'unconfigured',
          statusLabel: 'Pending',
          checkedAt,
          detail: `Pending composite vector index for chunks.embedding (768 dims). CLI command: ${VECTOR_INDEX_GCLOUD_COMMAND}`,
        };
        vectorSearch = {
          configured: storageOk,
          status: storageOk ? 'degraded' : 'unconfigured',
          statusLabel: storageOk ? 'Working' : 'Pending',
          checkedAt,
          detail: storageOk
            ? 'Cosine-similarity vector retrieval working over Firestore 768-dim vectors; native findNearest() index is Pending.'
            : 'Vector Search unavailable until Firestore vector index is created (Pending).',
        };
      } else {
        const msg = searchError instanceof Error ? searchError.message : String(searchError);
        vectorIndex = {
          configured: false,
          status: 'degraded',
          statusLabel: 'Failed',
          checkedAt,
          detail: `Index check error: ${msg.slice(0, 140)}`,
        };
        vectorSearch = {
          configured: false,
          status: 'degraded',
          statusLabel: 'Failed',
          checkedAt,
          detail: `Vector search error: ${msg.slice(0, 140)}`,
        };
      }
    }
  } catch (storageError) {
    const msg = storageError instanceof Error ? storageError.message : String(storageError);
    vectorStorage = {
      configured: false,
      status: 'degraded',
      checkedAt,
      detail: `Vector storage error: ${msg.slice(0, 140)}`,
    };
    vectorIndex = {
      configured: false,
      status: 'degraded',
      checkedAt,
      detail: 'Vector index check skipped due to storage error.',
    };
    vectorSearch = {
      configured: false,
      status: 'degraded',
      checkedAt,
      detail: 'Vector search unavailable due to storage error.',
    };
  } finally {
    await probeRef.delete().catch(() => {});
  }

  return {
    vectorStorage,
    vectorSearch,
    vectorIndex,
  };
}
