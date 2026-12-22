import crypto from 'node:crypto';
import type {
  IngestDocumentResponse,
  PdfDocumentMetadata,
  PdfIngestionJobStatus,
  PdfOcrMetadata,
  PdfProcessingStatus,
  RagChunk,
  RagDocumentRecord,
  RagPageContent,
} from '@looplearn/shared';
import { AppError } from '../../errors/AppError.js';
import { assertOwnership } from '../../middleware/auth.js';
import { EMBEDDING_DIMENSION, embedDocumentChunk } from '../ai/gemini.service.js';
import { chunkPages, chunkText } from './chunker.js';
import { extractPdfFromBuffer, validatePdfBuffer } from './pdfExtractor.service.js';
import { vectorStore } from './vectorStore.js';

const EMBED_BATCH_SIZE = 5;
const JOB_RETENTION_MS = 60 * 60 * 1000;

export interface PersistDocumentParams {
  ownerUid: string;
  title: string;
  fileName: string;
  fileSize: number;
  folder: string;
  sourceType: 'pdf' | 'markdown' | 'notes';
  pageCount: number;
  metadata?: PdfDocumentMetadata;
  pages?: RagPageContent[];
  content?: string;
  requiresOcr?: boolean;
  ocrReport?: PdfOcrMetadata;
  chunkSize?: number;
  chunkOverlap?: number;
  generateEmbeddings: boolean;
  onProgress?: (update: Partial<PdfIngestionJobStatus>) => void;
}

const ingestionJobs = new Map<string, PdfIngestionJobStatus>();

function pruneExpiredJobs(): void {
  const cutoff = Date.now() - JOB_RETENTION_MS;
  for (const [id, job] of ingestionJobs.entries()) {
    const updatedMs = new Date(job.updatedAt).getTime();
    if (
      (job.stage === 'completed' || job.stage === 'failed') &&
      Number.isFinite(updatedMs) &&
      updatedMs < cutoff
    ) {
      ingestionJobs.delete(id);
    }
  }
}

export function getIngestionJobForUser(jobId: string, requesterUid: string): PdfIngestionJobStatus {
  pruneExpiredJobs();
  const job = ingestionJobs.get(jobId);
  if (!job) {
    throw new AppError(404, 'INGESTION_JOB_NOT_FOUND', 'PDF ingestion job not found or expired.');
  }
  assertOwnership(job.ownerUid, requesterUid, 'ingestion job');
  return job;
}

function updateJob(jobId: string, patch: Partial<PdfIngestionJobStatus>): void {
  const current = ingestionJobs.get(jobId);
  if (!current) return;
  ingestionJobs.set(jobId, {
    ...current,
    ...patch,
    updatedAt: new Date().toISOString(),
  });
}

function yieldEventLoop(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

/**
 * Shared ingestion pipeline: deduplicates by contentHash, splits pages into overlapping chunks
 * preserving page numbers, generates 768-dim Gemini embeddings in controlled concurrent batches,
 * and stores document metadata + chunk vectors in Cloud Firestore.
 */
export async function persistDocumentChunks(
  params: PersistDocumentParams,
): Promise<IngestDocumentResponse> {
  const normalizedSource = params.pages
    ? params.pages.map((p) => `${p.pageNumber}:${p.text.trim()}`).join('\n')
    : (params.content ?? '').trim();

  const contentHash = crypto
    .createHash('sha256')
    .update(
      `${normalizedSource}|size=${params.chunkSize ?? 900}|overlap=${params.chunkOverlap ?? 140}`,
    )
    .digest('hex');

  if (!params.requiresOcr) {
    const existingDoc = await vectorStore.findExistingDocumentByHash(
      params.ownerUid,
      contentHash,
    );
    if (existingDoc) {
      const existingChunks = await vectorStore.getDocumentChunksForUser(
        existingDoc.documentId,
        params.ownerUid,
      );
      const alreadyHasEmbeddings =
        existingChunks.length > 0 &&
        existingChunks.every(
          (c) => Array.isArray(c.embedding) && c.embedding.length === EMBEDDING_DIMENSION,
        );

      if (existingChunks.length > 0 && (!params.generateEmbeddings || alreadyHasEmbeddings)) {
        return {
          document: existingDoc,
          embeddedWithGemini: alreadyHasEmbeddings,
          persistedToFirestore: true,
          deduplicated: true,
          ...(existingDoc.ocrMetadata ? { ocrReport: existingDoc.ocrMetadata } : {}),
          chunks: existingChunks.map((c) => ({
            id: c.id,
            pageNumber: c.pageNumber,
            chunkIndex: c.chunkIndex,
            content: c.content,
            tokenEstimate: c.tokenEstimate,
          })),
        };
      }
    }
  }

  const documentId = crypto.randomUUID();
  const createdAt = new Date().toISOString();

  if (params.requiresOcr) {
    const ocrDoc: RagDocumentRecord = {
      documentId,
      ownerUid: params.ownerUid,
      userId: params.ownerUid,
      title: params.title,
      fileName: params.fileName,
      fileSize: params.fileSize,
      folder: params.folder,
      sourceType: params.sourceType,
      pageCount: params.pageCount,
      chunkCount: 0,
      uploadDate: createdAt,
      processingStatus: 'ocr_required',
      requiresOcr: true,
      ...(params.ocrReport ? { ocrMetadata: params.ocrReport } : {}),
      ...(params.metadata ? { metadata: params.metadata } : {}),
      createdAt,
      lastOpenedAt: createdAt,
    };

    const { persistedToFirestore } = await vectorStore.addDocumentAndChunks(ocrDoc, []);
    return {
      document: ocrDoc,
      embeddedWithGemini: false,
      persistedToFirestore,
      ...(params.ocrReport ? { ocrReport: params.ocrReport } : {}),
      chunks: [],
    };
  }

  params.onProgress?.({
    stage: 'chunking',
    stageLabel: 'Creating chunks',
    detail: `Splitting ${params.pageCount} page(s) into overlapping semantic chunks...`,
    progressPercent: 75,
  });

  const chunkOptions = {
    maxChars: params.chunkSize,
    overlapChars: params.chunkOverlap,
  };

  const rawChunks = params.pages
    ? chunkPages(params.pages, chunkOptions)
    : chunkText(params.content ?? '', chunkOptions);

  if (rawChunks.length === 0) {
    throw new AppError(
      400,
      'NO_TEXT_EXTRACTED',
      'No readable text chunks could be extracted from this document.',
    );
  }

  params.onProgress?.({
    stage: 'embedding',
    stageLabel: 'Generating embeddings',
    detail: `Generating 768-dim Gemini vectors (0/${rawChunks.length} chunks)...`,
    progressPercent: 80,
    chunksProcessed: 0,
    chunksTotal: rawChunks.length,
  });

  const embeddedChunks: RagChunk[] = [];
  for (let i = 0; i < rawChunks.length; i += EMBED_BATCH_SIZE) {
    const batch = rawChunks.slice(i, i + EMBED_BATCH_SIZE);
    const batchEmbeddings = params.generateEmbeddings
      ? await Promise.all(batch.map((c) => embedDocumentChunk(c.content)))
      : batch.map(() => undefined);

    batch.forEach((chunk, idx) => {
      const chunkId = `${documentId}_chunk_${String(chunk.chunkIndex).padStart(4, '0')}`;
      const embedding = batchEmbeddings[idx];
      embeddedChunks.push({
        id: chunkId,
        chunkId,
        documentId,
        ownerUid: params.ownerUid,
        userId: params.ownerUid,
        title: params.title,
        folder: params.folder,
        pageNumber: chunk.pageNumber,
        content: chunk.content,
        text: chunk.content,
        chunkIndex: chunk.chunkIndex,
        tokenEstimate: chunk.tokenEstimate,
        ...(chunk.extractionSource ? { extractionSource: chunk.extractionSource } : {}),
        ...(embedding ? { embedding } : {}),
        createdAt,
      });
    });

    const processedCount = embeddedChunks.length;
    const embedRatio = processedCount / rawChunks.length;
    params.onProgress?.({
      stage: 'embedding',
      stageLabel: 'Generating embeddings',
      detail: `Generating 768-dim Gemini vectors (${processedCount}/${rawChunks.length} chunks)...`,
      progressPercent: 80 + Math.round(embedRatio * 17),
      chunksProcessed: processedCount,
      chunksTotal: rawChunks.length,
    });
    await yieldEventLoop();
  }

  const processingStatus: PdfProcessingStatus = 'ready';
  const document: RagDocumentRecord = {
    documentId,
    ownerUid: params.ownerUid,
    userId: params.ownerUid,
    title: params.title,
    fileName: params.fileName,
    fileSize: params.fileSize,
    folder: params.folder,
    sourceType: params.sourceType,
    pageCount: params.pageCount,
    chunkCount: embeddedChunks.length,
    uploadDate: createdAt,
    processingStatus,
    requiresOcr: false,
    ...(params.ocrReport ? { ocrMetadata: params.ocrReport } : {}),
    contentHash,
    ...(params.generateEmbeddings ? { embeddingDimensions: EMBEDDING_DIMENSION } : {}),
    ...(params.metadata ? { metadata: params.metadata } : {}),
    createdAt,
    lastOpenedAt: createdAt,
  };

  const { persistedToFirestore } = await vectorStore.addDocumentAndChunks(
    document,
    embeddedChunks,
  );

  return {
    document,
    embeddedWithGemini: params.generateEmbeddings,
    persistedToFirestore,
    ...(params.ocrReport ? { ocrReport: params.ocrReport } : {}),
    chunks: embeddedChunks.map((c) => ({
      id: c.id,
      pageNumber: c.pageNumber,
      chunkIndex: c.chunkIndex,
      content: c.content,
      tokenEstimate: c.tokenEstimate,
    })),
  };
}

/**
 * Starts an asynchronous background PDF extraction + OCR + chunking + embedding job
 * scoped to the authenticated user. Returns immediately with the trackable `jobId`.
 */
export function startPdfIngestionJob(params: {
  ownerUid: string;
  buffer: Buffer;
  fileName: string;
  folder: string;
  chunkSize?: number;
  chunkOverlap?: number;
  generateEmbeddings: boolean;
  ocrBatchSize?: number;
}): PdfIngestionJobStatus {
  validatePdfBuffer(params.buffer, params.fileName);
  pruneExpiredJobs();

  const now = new Date().toISOString();
  const jobId = `job_${crypto.randomUUID()}`;
  const initialJob: PdfIngestionJobStatus = {
    jobId,
    ownerUid: params.ownerUid,
    fileName: params.fileName,
    fileSize: params.buffer.length,
    stage: 'detecting',
    stageLabel: 'Detecting PDF type',
    detail: `Queued "${params.fileName}" for inspection...`,
    progressPercent: 5,
    totalPages: 0,
    processedPages: 0,
    ocrPagesProcessed: 0,
    ocrPagesTotal: 0,
    chunksProcessed: 0,
    chunksTotal: 0,
    unreadablePages: [],
    createdAt: now,
    updatedAt: now,
  };
  ingestionJobs.set(jobId, initialJob);

  let pdfBuffer: Buffer | null = params.buffer;
  const fileSize = pdfBuffer.length;

  setImmediate(() => {
    void (async () => {
      try {
        const activeBuffer = pdfBuffer;
        pdfBuffer = null;
        if (!activeBuffer) {
          throw new AppError(400, 'EMPTY_PDF_FILE', 'Uploaded PDF buffer is unavailable.');
        }

        const extracted = await extractPdfFromBuffer(activeBuffer, params.fileName, {
          enableOcrFallback: true,
          ocrBatchSize: 1,
          onProgress: (p) => updateJob(jobId, p),
        });

        const result = await persistDocumentChunks({
          ownerUid: params.ownerUid,
          title: extracted.title,
          fileName: params.fileName,
          fileSize,
          folder: params.folder,
          sourceType: 'pdf',
          pageCount: extracted.pageCount,
          metadata: extracted.metadata,
          pages: extracted.pages,
          requiresOcr: extracted.requiresOcr,
          ocrReport: extracted.ocrReport,
          chunkSize: params.chunkSize,
          chunkOverlap: params.chunkOverlap,
          generateEmbeddings: params.generateEmbeddings,
          onProgress: (u) => updateJob(jobId, u),
        });

        const unreadableNote =
          extracted.ocrReport.unreadablePages.length > 0
            ? ` (${extracted.ocrReport.unreadablePages.length} unreadable page(s) skipped: ${extracted.ocrReport.unreadablePages.slice(0, 6).join(', ')})`
            : '';

        updateJob(jobId, {
          stage: 'completed',
          stageLabel: 'Indexing completed',
          detail: result.deduplicated
            ? `Already indexed earlier — reused ${result.document.chunkCount} chunks cleanly.`
            : extracted.ocrReport.ocrPagesCount > 0
              ? `Indexed ${result.document.pageCount} pages (${extracted.ocrReport.ocrPagesCount} via OCR) into ${result.document.chunkCount} chunks${unreadableNote}.`
              : `Indexed ${result.document.pageCount} text pages into ${result.document.chunkCount} chunks.`,
          progressPercent: 100,
          totalPages: extracted.pageCount,
          processedPages: extracted.pageCount,
          pdfType: extracted.ocrReport.extractionMode,
          unreadablePages: extracted.ocrReport.unreadablePages,
          document: result.document,
          ocrReport: extracted.ocrReport,
          deduplicated: result.deduplicated,
        });
      } catch (err) {
        const appErr =
          err instanceof AppError
            ? { code: err.code, message: err.message, hint: err.hint }
            : {
                code: 'PDF_INGESTION_FAILED',
                message: err instanceof Error ? err.message : 'PDF processing failed.',
              };

        updateJob(jobId, {
          stage: 'failed',
          stageLabel: 'Failed with a useful reason',
          detail: appErr.message,
          error: appErr,
        });
      }
    })();
  });

  return initialJob;
}

