import type {
  AskDocumentRequest,
  DocumentActionRequest,
  DocumentAssistantAction,
  DocumentAssistantResponse,
  DocumentCitation,
  RagDocumentRecord,
  RagSearchHit,
  TutorModeId,
} from '@looplearn/shared';
import { env } from '../../config/env.js';
import { AppError } from '../../errors/AppError.js';
import { assertOwnership } from '../../middleware/auth.js';
import { semanticVectorSearch } from '../rag/vectorSearch.service.js';
import { vectorStore } from '../rag/vectorStore.js';
import { embedSearchQuery, generateStructuredJson } from './gemini.service.js';
import {
  appendRagConversationMessages,
  createRagConversation,
  getRagConversation,
} from './ragConversation.service.js';

export const INSUFFICIENT_DOCUMENT_MESSAGE =
  "I couldn't find sufficient information about this question in your uploaded study material.";

interface GeminiGroundedOutput {
  sufficientInformation: boolean;
  answer: string;
  citedExcerptIndices?: number[];
  citedPages?: number[];
  followUpQuestions?: string[];
}

const MODE_INSTRUCTIONS: Record<TutorModeId, string> = {
  'explain-simply':
    'Mode: Explain Simply — Translate technical concepts from the passages into clear, simple English using plain language while preserving the exact meaning.',
  'deep-concept':
    'Mode: Deep Concept Explanation — Deliver a thorough, structured explanation unpacking definitions, mechanisms, and relationships grounded in the retrieved passages.',
  'exam-prep':
    'Mode: Exam Preparation — Emphasize key exam definitions, high-yield distinctions, formulas/rules, and likely test pitfalls grounded in the retrieved passages.',
  'step-by-step':
    'Mode: Step-by-Step Problem Solver — Break explanations or derivations into clear numbered steps directly supported by the retrieved passages.',
  'programming-mentor':
    'Mode: Programming Mentor — Present algorithmic steps, clean code illustrations, and technical explanations grounded strictly in the retrieved passages.',
  socratic:
    'Mode: Socratic Learning Mode — Answer the core point from the passages concisely, then guide the student deeper with probing Socratic questions rooted in the retrieved concepts.',
};

function buildGroundedSystemInstruction(mode: TutorModeId): string {
  return `You are LoopLearn AI's Document-Grounded Academic Professor.

STRICT GROUNDING RULES:
1. Answer ONLY using the provided PDF Excerpts below. Preserve the exact meaning of the original material.
2. Explain difficult concepts in simple English and provide detailed explanations when requested.
3. Give practical examples ONLY when supported by the retrieved excerpts, OR if helpful, add one brief analogy clearly labeled as "*(Illustrative Example — outside document)*" without introducing unverified facts.
4. NEVER invent facts, formulas, numbers, or claims absent from the excerpts.
5. NEVER invent page numbers. Only reference excerpt numbers [Excerpt 1], [Excerpt 2], etc. that actually appear below.
6. If the retrieved excerpts do NOT contain sufficient information to answer the student's question accurately, you MUST set "sufficientInformation": false and respond with exact text:
"${INSUFFICIENT_DOCUMENT_MESSAGE}"

ACTIVE PEDAGOGICAL MODE:
${MODE_INSTRUCTIONS[mode]}

Return strictly valid JSON:
{
  "sufficientInformation": boolean,
  "answer": string,
  "citedExcerptIndices": number[],
  "followUpQuestions": string[]
}`;
}

function buildActionSystemInstruction(mode: TutorModeId, action: DocumentAssistantAction): string {
  return `You are LoopLearn AI's Document-Grounded Academic Professor.

TASK RULES (${action.toUpperCase()}):
1. Ground every statement in the provided PDF/OCR Excerpts below. Never invent facts, theorems, or page numbers outside the excerpts.
2. When OCR text contains minor scanning typos or formatting breaks, interpret clearly in clean academic English while preserving original meaning and technical terms.
3. Preserve accurate page citations inline like (Page 3) referencing ONLY excerpt page numbers present below.
4. Set "sufficientInformation": true whenever any readable study content is present in the excerpts; ONLY set "sufficientInformation": false if the excerpts contain no meaningful study material at all.
5. If an OCR Coverage Notice lists unreadable pages, explicitly note which pages could not be read by OCR at the end of your summary without guessing their content.

ACTIVE PEDAGOGICAL MODE:
${MODE_INSTRUCTIONS[mode]}

Return strictly valid JSON:
{
  "sufficientInformation": boolean,
  "answer": string,
  "citedExcerptIndices": number[],
  "followUpQuestions": string[]
}`;
}

const ACTION_SEARCH_QUERIES: Record<DocumentAssistantAction, string> = {
  summarize: 'main topics chapters definitions key concepts theorems algorithms overview summary',
  notes: 'definitions formulas theorems key points important rules algorithms',
  concepts: 'core terminology definitions properties foundational concepts',
  quiz: 'key theorems examples properties edge cases exam concepts',
};

const ACTION_PROMPTS: Record<DocumentAssistantAction, string> = {
  summarize:
    'Provide a structured executive summary of this document covering its thesis, key sections, and core takeaways grounded in the excerpts.',
  notes:
    'Generate clean, exam-ready study notes with bullet points, key definitions, and formulas found directly in the document excerpts.',
  concepts:
    'Extract the 5–8 most important concepts/terms defined or explained in these excerpts with concise grounded definitions.',
  quiz:
    'Generate 4 conceptual practice questions grounded strictly in these document excerpts along with concise answer keys.',
};

const MIN_RELEVANCE_THRESHOLD = 0.24;

function buildContextualRetrievalQuery(
  question: string,
  selectedText?: string,
  history: Array<{ role: string; content: string }> = [],
): string {
  const parts: string[] = [];
  const lastUserTurn = [...history].reverse().find((h) => h.role === 'user')?.content;
  if (lastUserTurn && question.split(/\s+/).length <= 12) {
    parts.push(`Previous context: ${lastUserTurn.slice(0, 180)}`);
  }
  parts.push(question);
  if (selectedText) {
    parts.push(`Selected passage: ${selectedText}`);
  }
  return parts.join('\n');
}

export async function askGroundedDocumentQuestion(
  ownerUid: string,
  req: AskDocumentRequest,
): Promise<DocumentAssistantResponse> {
  const mode: TutorModeId = req.mode ?? 'explain-simply';

  // Resolve and authorize every selected document (`403` cross-user, `404` missing)
  const requestedDocIds =
    req.documentIds && req.documentIds.length > 0
      ? Array.from(new Set(req.documentIds))
      : req.documentId
        ? [req.documentId]
        : [];

  let targetDocs: RagDocumentRecord[] = [];
  if (requestedDocIds.length > 0) {
    for (const id of requestedDocIds) {
      const doc = await vectorStore.getDocumentForUser(id, ownerUid);
      if (!doc) {
        throw new AppError(404, 'DOCUMENT_NOT_FOUND', `Document "${id}" not found.`);
      }
      assertOwnership(doc.ownerUid ?? doc.userId, ownerUid, 'document');
      targetDocs.push(doc);
    }
  } else {
    targetDocs = await vectorStore.listDocumentsForUser(ownerUid);
    if (targetDocs.length === 0) {
      throw new AppError(404, 'NO_DOCUMENTS', 'Upload at least one PDF document before asking questions.');
    }
  }

  const targetDocMap = new Map(targetDocs.map((d) => [d.documentId, d]));
  const targetDocIds = targetDocs.map((d) => d.documentId);
  const primaryDocId = targetDocIds[0];

  // Hydrate persisted conversation history if conversationId was passed without inline history
  let conversationId = req.conversationId;
  let conversationHistory = req.history ?? [];
  if (conversationId) {
    const existingConv = await getRagConversation(ownerUid, conversationId);
    if (existingConv && conversationHistory.length === 0) {
      conversationHistory = existingConv.messages.map((m) => ({
        role: m.role,
        content: m.content,
      }));
    }
  } else {
    const created = await createRagConversation(ownerUid, {
      documentIds: targetDocIds,
    });
    conversationId = created.conversationId;
  }

  const retrievalQuery = buildContextualRetrievalQuery(
    req.question,
    req.selectedText,
    conversationHistory,
  );

  // Try native Cloud Firestore findNearest() vector search first; if index is still Pending,
  // execute cosine similarity over the student's retrieved 768-dim Firestore VectorValue chunks.
  let hits: RagSearchHit[] = [];
  let retrievalMethod: 'firestore-find-nearest' | 'firestore-vector-cosine' =
    'firestore-find-nearest';

  try {
    if (targetDocIds.length === 1) {
      const searchRes = await semanticVectorSearch({
        ownerUid,
        query: retrievalQuery,
        documentId: primaryDocId,
        topK: 6,
        similarityThreshold: MIN_RELEVANCE_THRESHOLD,
      });
      hits = searchRes.hits;
    } else {
      const perDocResults = await Promise.all(
        targetDocIds.map((docId) =>
          semanticVectorSearch({
            ownerUid,
            query: retrievalQuery,
            documentId: docId,
            topK: 4,
            similarityThreshold: MIN_RELEVANCE_THRESHOLD,
          }),
        ),
      );
      hits = perDocResults
        .flatMap((r) => r.hits)
        .sort((a, b) => b.score - a.score)
        .slice(0, 6);
    }
  } catch (err) {
    if (err instanceof AppError && err.code === 'VECTOR_INDEX_PENDING') {
      retrievalMethod = 'firestore-vector-cosine';
      console.warn('[RAG Ask] Falling back to in-memory cosine similarity because native findNearest() index is pending.', {
        documentIds: targetDocIds,
      });
      const queryEmbedding = await embedSearchQuery(retrievalQuery);
      hits = await vectorStore.searchByEmbedding(queryEmbedding, {
        topK: 6,
        documentIds: targetDocIds,
        ownerUid,
      });
    } else {
      throw err;
    }
  }

  const relevantHits = hits.filter((h) => h.score >= MIN_RELEVANCE_THRESHOLD);
  console.info('[RAG Ask]', {
    documentIds: targetDocIds,
    queryLen: retrievalQuery.length,
    retrievalMethod,
    retrievedCount: hits.length,
    relevantCount: relevantHits.length,
    threshold: MIN_RELEVANCE_THRESHOLD,
    topScores: hits.slice(0, 4).map((h) => ({ page: h.pageNumber, score: h.score })),
    ownerScoped: true,
    reason: relevantHits.length === 0 ? 'NO_CHUNKS_ABOVE_THRESHOLD' : 'OK',
  });
  const nowTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const unreadableSummaries = targetDocs
    .filter((d) => (d.ocrMetadata?.unreadablePages?.length ?? 0) > 0)
    .map(
      (d) =>
        `${d.fileName ?? d.title} (unreadable page(s): ${d.ocrMetadata!.unreadablePages.join(', ')})`,
    );
  const insufficientMsg =
    unreadableSummaries.length > 0
      ? `${INSUFFICIENT_DOCUMENT_MESSAGE}\n\nNote: OCR could not extract readable text from: ${unreadableSummaries.join('; ')}.`
      : INSUFFICIENT_DOCUMENT_MESSAGE;

  if (relevantHits.length === 0) {

    await appendRagConversationMessages(ownerUid, conversationId, targetDocIds, [
      {
        id: `rag-u-${Date.now()}`,
        role: 'user',
        content: req.question,
        mode,
        timestamp: nowTime,
      },
      {
        id: `rag-a-${Date.now() + 1}`,
        role: 'assistant',
        content: insufficientMsg,
        mode,
        sufficientInformation: false,
        citations: [],
        retrievalMethod,
        timestamp: nowTime,
      },
    ]);

    return {
      documentId: primaryDocId,
      documentIds: targetDocIds,
      conversationId,
      mode,
      sufficientInformation: false,
      answer: insufficientMsg,
      citations: [],
      followUpQuestions: [],
      retrievedChunksCount: 0,
      retrievalMethod,
      modelUsed: env.GEMINI_MODEL,
    };
  }

  const ocrCoverageNote =
    unreadableSummaries.length > 0
      ? `\n\nOCR Coverage Notice: OCR could not read text on ${unreadableSummaries.join('; ')}. If the student asks specifically about those unreadable pages, inform them honestly that OCR could not read those pages and do not invent page contents.`
      : '';

  const excerptBlock = relevantHits
    .map((h, idx) => {
      const docMeta = targetDocMap.get(h.documentId);
      const fileLabel = docMeta?.fileName ?? h.title;
      return `[Excerpt ${idx + 1} | Document: ${fileLabel} | Page ${h.pageNumber} | Similarity ${h.score.toFixed(2)}]\n${h.content}`;
    })
    .join('\n\n') + ocrCoverageNote;

  const historyBlock =
    conversationHistory.length > 0
      ? `Recent Conversation History:\n${conversationHistory
          .slice(-6)
          .map((t) => `${t.role === 'user' ? 'Student' : 'Professor'}: ${t.content}`)
          .join('\n')}\n\n`
      : '';

  const prompt = `Selected Documents: ${targetDocs.map((d) => `${d.fileName ?? d.title} (${d.pageCount}p)`).join(', ')}
${historyBlock}Student Question: "${req.question}"
${req.selectedText ? `Highlighted PDF Passage (Page ${req.currentPage ?? '?'}): "${req.selectedText}"\n` : ''}
Retrieved PDF Excerpts:
${excerptBlock}`;

  const aiResult = await generateStructuredJson<GeminiGroundedOutput>(
    prompt,
    buildGroundedSystemInstruction(mode),
  );

  const sufficient = Boolean(aiResult.sufficientInformation);

  // Build citations strictly from retrieved chunks supplied to Gemini (zero invented pages/citations)
  let citations: DocumentCitation[] = [];
  if (sufficient) {
    const validIndices = Array.isArray(aiResult.citedExcerptIndices)
      ? Array.from(
          new Set(
            aiResult.citedExcerptIndices
              .map((idx) => Math.round(idx) - 1)
              .filter((idx) => idx >= 0 && idx < relevantHits.length),
          ),
        )
      : [];

    const selectedHits =
      validIndices.length > 0
        ? validIndices.map((idx) => relevantHits[idx])
        : relevantHits.slice(0, 2);

    // Deduplicate citations by documentId + pageNumber
    const seenKeys = new Set<string>();
    for (const hit of selectedHits) {
      const dedupeKey = `${hit.documentId}:${hit.pageNumber}`;
      if (seenKeys.has(dedupeKey)) continue;
      seenKeys.add(dedupeKey);
      const docMeta = targetDocMap.get(hit.documentId);
      citations.push({
        documentId: hit.documentId,
        fileName: docMeta?.fileName ?? hit.title,
        documentTitle: hit.title,
        chunkId: hit.chunkId,
        pageNumber: hit.pageNumber,
        excerpt: hit.content.slice(0, 220) + (hit.content.length > 220 ? '…' : ''),
        score: Number(hit.score.toFixed(2)),
      });
    }
  }

  const finalAnswer = sufficient ? aiResult.answer : insufficientMsg;
  const followUpQuestions =
    sufficient && Array.isArray(aiResult.followUpQuestions)
      ? aiResult.followUpQuestions.slice(0, 3)
      : [];

  await appendRagConversationMessages(ownerUid, conversationId, targetDocIds, [
    {
      id: `rag-u-${Date.now()}`,
      role: 'user',
      content: req.question,
      mode,
      timestamp: nowTime,
    },
    {
      id: `rag-a-${Date.now() + 1}`,
      role: 'assistant',
      content: finalAnswer,
      mode,
      sufficientInformation: sufficient,
      citations,
      followUpQuestions,
      retrievalMethod,
      timestamp: nowTime,
    },
  ]);

  return {
    documentId: primaryDocId,
    documentIds: targetDocIds,
    conversationId,
    mode,
    sufficientInformation: sufficient,
    answer: finalAnswer,
    citations,
    followUpQuestions,
    retrievedChunksCount: relevantHits.length,
    retrievalMethod,
    modelUsed: env.GEMINI_MODEL,
  };
}

export async function runDocumentAssistantAction(
  ownerUid: string,
  req: DocumentActionRequest,
): Promise<DocumentAssistantResponse> {
  const mode: TutorModeId = req.mode ?? 'explain-simply';
  const doc = await vectorStore.getDocumentForUser(req.documentId, ownerUid);
  if (!doc) {
    throw new AppError(404, 'DOCUMENT_NOT_FOUND', 'Document not found.');
  }
  assertOwnership(doc.ownerUid ?? doc.userId, ownerUid, 'document');

  const allChunks = await vectorStore.getDocumentChunksForUser(req.documentId, ownerUid);
  if (allChunks.length === 0) {
    const missingReason =
      doc.chunkCount > 0
        ? `Indexed text chunks for "${doc.fileName ?? doc.title}" are missing in storage (0 of ${doc.chunkCount} expected chunks found). Please delete and re-upload this PDF to rebuild its OCR & vector index.`
        : INSUFFICIENT_DOCUMENT_MESSAGE;

    console.info('[RAG Action]', {
      documentId: req.documentId,
      action: req.action,
      queryEmbeddingStatus: 'skipped',
      retrievedChunksCount: 0,
      docChunkCount: doc.chunkCount,
      ownerScoped: true,
      reason: doc.chunkCount > 0 ? 'MISSING_CHUNK_SUBCOLLECTION' : 'ZERO_CHUNKS',
    });

    return {
      documentId: req.documentId,
      documentIds: [req.documentId],
      mode,
      sufficientInformation: false,
      answer: missingReason,
      citations: [],
      retrievedChunksCount: 0,
      modelUsed: env.GEMINI_MODEL,
    };
  }

  // Hybrid retrieval: run RAG semantic search + even cross-page sampling across all pages
  const actionQuery = ACTION_SEARCH_QUERIES[req.action];
  let retrievalMethod: 'firestore-find-nearest' | 'firestore-vector-cosine' = 'firestore-find-nearest';
  let queryEmbeddingStatus = 'ok';
  let semanticHits: RagSearchHit[] = [];

  try {
    const searchRes = await semanticVectorSearch({
      ownerUid,
      query: actionQuery,
      documentId: req.documentId,
      topK: 10,
      similarityThreshold: 0.05,
    });
    semanticHits = searchRes.hits;
  } catch (err) {
    if (err instanceof AppError && err.code === 'VECTOR_INDEX_PENDING') {
      retrievalMethod = 'firestore-vector-cosine';
      console.warn('[RAG Action] Falling back to in-memory cosine similarity because native findNearest() index is pending.', {
        documentId: req.documentId,
        action: req.action,
      });
      const queryVec = await embedSearchQuery(actionQuery);
      semanticHits = await vectorStore.searchByEmbedding(queryVec, {
        topK: 10,
        documentId: req.documentId,
        ownerUid,
      });
    } else {
      queryEmbeddingStatus = `fallback (${err instanceof Error ? err.message.slice(0, 60) : 'error'})`;
    }
  }

  const maxTotalChunks = 18;
  const semanticChunkIds = new Set(semanticHits.map((h) => h.chunkId));
  const mergedMap = new Map(
    allChunks
      .filter((c) => semanticChunkIds.has(c.chunkId ?? c.id) || semanticChunkIds.has(c.id))
      .map((c) => [c.id, c]),
  );

  // Fill remaining slots with evenly distributed samples across all pages of the PDF
  const remainingSlots = Math.max(8, maxTotalChunks - mergedMap.size);
  if (allChunks.length <= remainingSlots) {
    allChunks.forEach((c) => mergedMap.set(c.id, c));
  } else {
    for (let idx = 0; idx < remainingSlots; idx += 1) {
      const index = Math.floor((idx * (allChunks.length - 1)) / Math.max(1, remainingSlots - 1));
      const candidate = allChunks[index];
      mergedMap.set(candidate.id, candidate);
    }
  }

  const sampled = Array.from(mergedMap.values())
    .sort((a, b) => a.chunkIndex - b.chunkIndex)
    .slice(0, maxTotalChunks);

  console.info('[RAG Action]', {
    documentId: req.documentId,
    action: req.action,
    searchQuery: actionQuery,
    queryEmbeddingStatus,
    retrievalMethod,
    totalStoredChunks: allChunks.length,
    semanticHitCount: semanticHits.length,
    topScores: semanticHits.slice(0, 4).map((h) => ({ page: h.pageNumber, score: h.score })),
    sampledForPrompt: sampled.length,
    ownerScoped: true,
    reason: 'OK',
  });

  const unreadableList = doc.ocrMetadata?.unreadablePages ?? [];
  const ocrInfoLine = doc.ocrMetadata
    ? `Extraction Mode: ${doc.ocrMetadata.extractionMode}${doc.ocrMetadata.ocrEngine ? ` (${doc.ocrMetadata.ocrEngine})` : ''} · Readable pages: ${doc.pageCount - unreadableList.length}/${doc.pageCount}${unreadableList.length > 0 ? ` · Unreadable page(s): ${unreadableList.join(', ')}` : ''}`
    : '';

  const excerptBlock = sampled
    .map(
      (c, idx) =>
        `[Excerpt ${idx + 1} | Document: ${doc.fileName ?? doc.title} | Page ${c.pageNumber}]\n${c.content}`,
    )
    .join('\n\n');

  const prompt = `Document: ${doc.fileName ?? doc.title} (${doc.pageCount} pages)
${ocrInfoLine ? `${ocrInfoLine}\n` : ''}Task: ${ACTION_PROMPTS[req.action]}

Retrieved PDF Excerpts:
${excerptBlock}`;

  const aiResult = await generateStructuredJson<GeminiGroundedOutput>(
    prompt,
    buildActionSystemInstruction(mode, req.action),
  );

  const hasReadableContent = sampled.some((c) => c.content.trim().length >= 15);
  const sufficient = Boolean(aiResult.sufficientInformation) || (hasReadableContent && Boolean(aiResult.answer?.trim()));

  const validIndices = Array.isArray(aiResult.citedExcerptIndices)
    ? Array.from(
        new Set(
          aiResult.citedExcerptIndices
            .map((i) => Math.round(i) - 1)
            .filter((i) => i >= 0 && i < sampled.length),
        ),
      )
    : [];

  const chosenChunks =
    validIndices.length > 0 ? validIndices.map((i) => sampled[i]) : sampled.slice(0, 4);

  const seenPages = new Set<number>();
  const citations: DocumentCitation[] = sufficient
    ? chosenChunks
        .filter((c) => {
          if (seenPages.has(c.pageNumber)) return false;
          seenPages.add(c.pageNumber);
          return true;
        })
        .map((c) => ({
          documentId: doc.documentId,
          fileName: doc.fileName ?? doc.title,
          documentTitle: doc.title,
          chunkId: c.id,
          pageNumber: c.pageNumber,
          excerpt: c.content.slice(0, 200) + (c.content.length > 200 ? '…' : ''),
          score: 1,
        }))
    : [];

  const unreadableSuffix =
    unreadableList.length > 0
      ? `\n\nNote: OCR could not extract readable text from page(s): ${unreadableList.join(', ')}.`
      : '';

  return {
    documentId: req.documentId,
    documentIds: [req.documentId],
    mode,
    sufficientInformation: sufficient,
    answer: sufficient
      ? `${aiResult.answer}${unreadableList.length > 0 && !aiResult.answer.includes('unreadable') ? unreadableSuffix : ''}`
      : `${INSUFFICIENT_DOCUMENT_MESSAGE}${unreadableSuffix}`,
    citations,
    followUpQuestions: Array.isArray(aiResult.followUpQuestions)
      ? aiResult.followUpQuestions.slice(0, 3)
      : [],
    retrievedChunksCount: sampled.length,
    retrievalMethod,
    modelUsed: env.GEMINI_MODEL,
  };
}
