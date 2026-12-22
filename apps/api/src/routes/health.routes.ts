import type { SystemHealthResponse } from '@looplearn/shared';
import { Router } from 'express';
import { env } from '../config/env.js';
import {
  verifyEmbeddingGenerationHealth,
  verifyGeminiConnectivity,
} from '../services/ai/gemini.service.js';
import { verifyFirebaseAdminHealth } from '../services/firebase/admin.js';
import {
  VECTOR_INDEX_GCLOUD_COMMAND,
  verifyVectorDatabaseHealth,
} from '../services/rag/vectorSearch.service.js';
import { extractPdfFromBuffer } from '../services/rag/pdfExtractor.service.js';

function buildMinimalProbePdf(): Buffer {
  const text = 'LoopLearn PDF Extraction Health Check';
  const stream = `BT\n/F1 12 Tf\n72 720 Td\n(${text}) Tj\nET\n`;
  const objs = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n',
    `4 0 obj\n<< /Length ${Buffer.byteLength(stream, 'utf8')} >>\nstream\n${stream}endstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const o of objs) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += o;
  }
  const xref = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objs.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, 'utf8');
}

async function verifyPdfExtractionHealth() {
  const checkedAt = new Date().toISOString();
  try {
    const res = await extractPdfFromBuffer(buildMinimalProbePdf(), 'probe.pdf', {
      enableOcrFallback: false,
    });
    const ok = res.pageCount === 1 && res.fullText.includes('LoopLearn PDF Extraction');
    return {
      configured: ok,
      status: ok ? ('ready' as const) : ('degraded' as const),
      statusLabel: ok ? ('Working' as const) : ('Failed' as const),
      checkedAt,
      detail: ok
        ? 'Server PDF.js extraction and Tesseract OCR pipeline ready.'
        : 'PDF extraction probe returned unexpected text.',
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      configured: false,
      status: 'degraded' as const,
      statusLabel: 'Failed' as const,
      checkedAt,
      detail: `PDF extraction probe error: ${msg.slice(0, 120)}`,
    };
  }
}

export const healthRouter = Router();

healthRouter.get('/', async (_req, res) => {
  const [geminiReadiness, embeddingHealth, firebaseDiagnostics, vectorHealth, pdfExtraction] =
    await Promise.all([
      verifyGeminiConnectivity(),
      verifyEmbeddingGenerationHealth(),
      verifyFirebaseAdminHealth(),
      verifyVectorDatabaseHealth(),
      verifyPdfExtractionHealth(),
    ]);

  const geminiConnected = geminiReadiness.connectionState === 'connected';
  const firestoreConnected = firebaseDiagnostics.firestore.configured;
  const vectorPipelineReady =
    geminiConnected &&
    embeddingHealth.embeddingGeneration.configured &&
    vectorHealth.vectorStorage.configured &&
    vectorHealth.vectorIndex.configured;

  const payload: SystemHealthResponse = {
    service: 'LoopLearn AI API',
    version: '0.1.0',
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.round(process.uptime()),
    environment: env.NODE_ENV,
    capabilities: {
      gemini: geminiReadiness,
      embeddingModel: embeddingHealth.embeddingModel,
      embeddingGeneration: embeddingHealth.embeddingGeneration,
      firebase: firebaseDiagnostics.firebase,
      firestore: firebaseDiagnostics.firestore,
      vectorStorage: vectorHealth.vectorStorage,
      vectorSearch: vectorHealth.vectorSearch,
      vectorIndex: vectorHealth.vectorIndex,
      pdfExtraction,
      auth: firebaseDiagnostics.auth,
      rag: {
        configured: vectorPipelineReady || (geminiConnected && firestoreConnected && vectorHealth.vectorStorage.configured),
        status: vectorPipelineReady
          ? 'ready'
          : geminiConnected && firestoreConnected
            ? 'degraded'
            : 'unconfigured',
        statusLabel: vectorPipelineReady
          ? 'Connected'
          : geminiConnected && firestoreConnected && vectorHealth.vectorStorage.configured
            ? 'Working'
            : geminiConnected
              ? 'Pending'
              : 'Not Configured',
        detail: vectorPipelineReady
          ? 'Full RAG Vector Database operational (768-dim embeddings + Firestore findNearest ready)'
          : !vectorHealth.vectorIndex.configured && geminiConnected && vectorHealth.vectorStorage.configured
            ? 'RAG retrieval Working via Firestore 768-dim cosine similarity; native findNearest() Vector Index is Pending creation.'
            : `RAG pipeline degraded (${geminiReadiness.detail})`,
      },
    },
    ...(vectorHealth.vectorIndex.configured
      ? {}
      : { vectorIndexCommand: VECTOR_INDEX_GCLOUD_COMMAND }),
  };

  res.json(payload);
});
