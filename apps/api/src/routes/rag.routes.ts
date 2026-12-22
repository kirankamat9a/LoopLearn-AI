import express, { Router } from 'express';
import { z } from 'zod';
import { AppError } from '../errors/AppError.js';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import {
  askGroundedDocumentQuestion,
  runDocumentAssistantAction,
} from '../services/ai/documentRag.service.js';
import {
  clearOrDeleteRagConversation,
  createRagConversation,
  getRagConversation,
  listRagConversations,
} from '../services/ai/ragConversation.service.js';
import {
  getIngestionJobForUser,
  persistDocumentChunks,
  startPdfIngestionJob,
} from '../services/rag/ingestionJob.service.js';
import { extractPdfFromBuffer, MAX_PDF_FILE_BYTES } from '../services/rag/pdfExtractor.service.js';
import { semanticVectorSearch } from '../services/rag/vectorSearch.service.js';
import { vectorStore } from '../services/rag/vectorStore.js';

const metadataSchema = z
  .object({
    title: z.string().max(240).optional(),
    author: z.string().max(160).optional(),
    subject: z.string().max(240).optional(),
    creator: z.string().max(160).optional(),
    producer: z.string().max(160).optional(),
  })
  .optional();

const ingestSchema = z
  .object({
    title: z.string().min(1).max(200),
    fileName: z.string().max(240).optional(),
    fileSize: z.number().int().min(0).max(MAX_PDF_FILE_BYTES).optional(),
    pageCount: z.number().int().min(1).max(1000).optional(),
    metadata: metadataSchema,
    folder: z.string().min(1).max(60).optional().default('General'),
    content: z.string().max(500_000).optional(),
    pages: z
      .array(
        z.object({
          pageNumber: z.number().int().min(1),
          text: z.string().max(80_000),
        }),
      )
      .max(500)
      .optional(),
    sourceType: z.enum(['pdf', 'markdown', 'notes']).optional().default('pdf'),
    chunkSize: z.number().int().min(200).max(4000).optional(),
    chunkOverlap: z.number().int().min(0).max(1000).optional(),
    generateEmbeddings: z.boolean().optional().default(true),
  })
  .refine(
    (data) =>
      (data.pages && data.pages.some((p) => p.text.trim().length >= 10)) ||
      (data.content && data.content.trim().length >= 20),
    { message: 'Provide either extracted PDF pages or text content (min 20 chars).' },
  );

const uploadBase64Schema = z.object({
  fileName: z.string().min(1).max(240),
  folder: z.string().min(1).max(60).optional().default('Lectures'),
  base64Pdf: z.string().min(10),
  chunkSize: z.number().int().min(200).max(4000).optional(),
  chunkOverlap: z.number().int().min(0).max(1000).optional(),
  generateEmbeddings: z.boolean().optional().default(true),
});

const searchSchema = z.object({
  query: z.string().min(2).max(1000),
  topK: z.number().int().min(1).max(20).optional().default(5),
  similarityThreshold: z.number().min(0).max(1).optional(),
  documentId: z.string().optional(),
});

const tutorModeSchema = z.enum([
  'explain-simply',
  'deep-concept',
  'exam-prep',
  'step-by-step',
  'programming-mentor',
  'socratic',
]);

const askSchema = z.object({
  documentId: z.string().min(1).optional(),
  documentIds: z.array(z.string().min(1)).max(15).optional(),
  question: z.string().min(2).max(2000),
  mode: tutorModeSchema.optional().default('explain-simply'),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().max(8000),
      }),
    )
    .max(20)
    .optional(),
  conversationId: z.string().max(120).optional(),
  selectedText: z.string().max(4000).optional(),
  currentPage: z.number().int().min(1).optional(),
});

const actionSchema = z.object({
  documentId: z.string().min(1),
  action: z.enum(['summarize', 'notes', 'concepts', 'quiz']),
  mode: tutorModeSchema.optional(),
  conversationId: z.string().max(120).optional(),
});

const createConversationSchema = z.object({
  title: z.string().max(160).optional(),
  documentIds: z.array(z.string().min(1)).max(15).optional(),
});

export const ragRouter = Router();

// Strictly enforce Firebase authentication on all user document routes
ragRouter.use(requireAuth);

ragRouter.get('/documents', async (req: AuthenticatedRequest, res, next) => {
  try {
    const documents = await vectorStore.listDocumentsForUser(req.user!.uid);
    res.json({ documents });
  } catch (error) {
    next(error);
  }
});

ragRouter.get('/documents/:documentId', async (req: AuthenticatedRequest, res, next) => {
  try {
    const doc = await vectorStore.getDocumentForUser(
      String(req.params.documentId),
      req.user!.uid,
    );
    if (!doc) {
      throw new AppError(404, 'DOCUMENT_NOT_FOUND', 'Document not found.');
    }
    res.json({ document: doc });
  } catch (error) {
    next(error);
  }
});

ragRouter.get('/documents/:documentId/chunks', async (req: AuthenticatedRequest, res, next) => {
  try {
    const docId = String(req.params.documentId);
    const doc = await vectorStore.getDocumentForUser(docId, req.user!.uid);
    if (!doc) {
      throw new AppError(404, 'DOCUMENT_NOT_FOUND', 'Document not found.');
    }
    const chunks = await vectorStore.getDocumentChunksForUser(docId, req.user!.uid);
    res.json({
      documentId: docId,
      pageCount: doc.pageCount,
      chunkCount: chunks.length,
      chunks: chunks.map((c) => ({
        id: c.id,
        chunkId: c.chunkId ?? c.id,
        documentId: c.documentId,
        pageNumber: c.pageNumber,
        chunkIndex: c.chunkIndex,
        content: c.content,
        tokenEstimate: c.tokenEstimate,
        hasEmbedding: Boolean(c.embedding && c.embedding.length > 0),
      })),
    });
  } catch (error) {
    next(error);
  }
});

/**
 * Direct server-side PDF upload endpoint supporting both raw `application/pdf` binary streams
 * and JSON base64 payloads, executing real PDF.js text/metadata extraction + Tesseract OCR fallback.
 * Pass `?async=true` to run large PDFs (e.g. multi-page scans) as a non-blocking background job
 * trackable via `GET /api/rag/jobs/:jobId`.
 */
ragRouter.post(
  '/upload',
  express.raw({ type: ['application/pdf', 'application/octet-stream'], limit: '26mb' }),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const ownerUid = req.user!.uid;
      let buffer: Buffer;
      let fileName = 'uploaded-document.pdf';
      let folder = 'Lectures';
      let chunkSize: number | undefined;
      let chunkOverlap: number | undefined;
      let generateEmbeddings = true;
      const isAsync = req.query.async === 'true';

      if (Buffer.isBuffer(req.body)) {
        buffer = req.body;
        const headerFileName = req.header('x-file-name');
        if (headerFileName) {
          try {
            fileName = decodeURIComponent(headerFileName);
          } catch {
            fileName = headerFileName;
          }
        }
        if (typeof req.query.folder === 'string' && req.query.folder.trim()) {
          folder = req.query.folder.trim();
        }
        if (typeof req.query.chunkSize === 'string') {
          chunkSize = Number(req.query.chunkSize);
        }
        if (typeof req.query.chunkOverlap === 'string') {
          chunkOverlap = Number(req.query.chunkOverlap);
        }
        if (req.query.generateEmbeddings === 'false') {
          generateEmbeddings = false;
        }
      } else {
        const parsed = uploadBase64Schema.parse(req.body);
        fileName = parsed.fileName;
        folder = parsed.folder;
        chunkSize = parsed.chunkSize;
        chunkOverlap = parsed.chunkOverlap;
        generateEmbeddings = parsed.generateEmbeddings;
        const cleanedBase64 = parsed.base64Pdf.replace(/^data:application\/pdf;base64,/i, '');
        buffer = Buffer.from(cleanedBase64, 'base64');
      }

      if (isAsync) {
        const job = startPdfIngestionJob({
          ownerUid,
          buffer,
          fileName,
          folder,
          chunkSize,
          chunkOverlap,
          generateEmbeddings,
        });
        res.status(202).json({ job });
        return;
      }

      const extracted = await extractPdfFromBuffer(buffer, fileName, {
        enableOcrFallback: req.query.enableOcr !== 'false',
      });

      const result = await persistDocumentChunks({
        ownerUid,
        title: extracted.title,
        fileName,
        fileSize: buffer.length,
        folder,
        sourceType: 'pdf',
        pageCount: extracted.pageCount,
        metadata: extracted.metadata,
        pages: extracted.pages,
        requiresOcr: extracted.requiresOcr,
        ocrReport: extracted.ocrReport,
        chunkSize,
        chunkOverlap,
        generateEmbeddings,
      });

      res.status(201).json(result);
    } catch (error) {
      next(error);
    }
  },
);

ragRouter.get('/jobs/:jobId', (req: AuthenticatedRequest, res, next) => {
  try {
    const job = getIngestionJobForUser(String(req.params.jobId), req.user!.uid);
    res.json({ job });
  } catch (error) {
    next(error);
  }
});

ragRouter.post('/ingest', async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = ingestSchema.parse(req.body);
    if (body.fileName && body.sourceType === 'pdf' && !body.fileName.toLowerCase().endsWith('.pdf')) {
      throw new AppError(400, 'INVALID_FILE_TYPE', 'Only .pdf files are supported for PDF ingestion.');
    }

    const result = await persistDocumentChunks({
      ownerUid: req.user!.uid,
      title: body.title,
      fileName: body.fileName ?? `${body.title}.${body.sourceType === 'pdf' ? 'pdf' : 'md'}`,
      fileSize: body.fileSize ?? Buffer.byteLength(body.content ?? JSON.stringify(body.pages ?? []), 'utf8'),
      folder: body.folder,
      sourceType: body.sourceType,
      pageCount: body.pageCount ?? (body.pages ? body.pages.length : 1),
      metadata: body.metadata,
      pages: body.pages,
      content: body.content,
      chunkSize: body.chunkSize,
      chunkOverlap: body.chunkOverlap,
      generateEmbeddings: body.generateEmbeddings,
    });

    res.status(201).json(result);
  } catch (error) {
    next(error);
  }
});

ragRouter.post('/search', async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = searchSchema.parse(req.body);
    const result = await semanticVectorSearch({
      ownerUid: req.user!.uid,
      query: body.query,
      topK: body.topK,
      similarityThreshold: body.similarityThreshold,
      documentId: body.documentId,
    });
    res.json(result);
  } catch (error) {
    next(error);
  }
});

ragRouter.post('/ask', async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = askSchema.parse(req.body);
    const response = await askGroundedDocumentQuestion(req.user!.uid, body);
    res.json(response);
  } catch (error) {
    next(error);
  }
});

ragRouter.post('/action', async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = actionSchema.parse(req.body);
    const response = await runDocumentAssistantAction(req.user!.uid, body);
    res.json(response);
  } catch (error) {
    next(error);
  }
});

ragRouter.get('/conversations', async (req: AuthenticatedRequest, res, next) => {
  try {
    const conversations = await listRagConversations(req.user!.uid);
    res.json({ conversations });
  } catch (error) {
    next(error);
  }
});

ragRouter.post('/conversations', async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = createConversationSchema.parse(req.body ?? {});
    const conversation = await createRagConversation(req.user!.uid, body);
    res.status(201).json({ conversation });
  } catch (error) {
    next(error);
  }
});

ragRouter.get('/conversations/:conversationId', async (req: AuthenticatedRequest, res, next) => {
  try {
    const conversation = await getRagConversation(
      req.user!.uid,
      String(req.params.conversationId),
    );
    if (!conversation) {
      throw new AppError(404, 'CONVERSATION_NOT_FOUND', 'RAG conversation not found.');
    }
    res.json({ conversation });
  } catch (error) {
    next(error);
  }
});

ragRouter.delete('/conversations/:conversationId', async (req: AuthenticatedRequest, res, next) => {
  try {
    const clearOnly = req.query.clearOnly === 'true';
    const result = await clearOrDeleteRagConversation(
      req.user!.uid,
      String(req.params.conversationId),
      clearOnly,
    );
    res.json(result);
  } catch (error) {
    next(error);
  }
});

ragRouter.delete('/documents/:documentId', async (req: AuthenticatedRequest, res, next) => {
  try {
    const documentId = String(req.params.documentId);
    const deleted = await vectorStore.deleteDocumentForUser(
      documentId,
      req.user!.uid,
    );
    if (!deleted) {
      throw new AppError(404, 'DOCUMENT_NOT_FOUND', 'Document not found.');
    }
    res.json({ deleted: true, documentId });
  } catch (error) {
    next(error);
  }
});
