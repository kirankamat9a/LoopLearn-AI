import type {
  RagSearchHit,
  TutorAnswerEnrichment,
  TutorHistoryResponse,
  TutorMessageResponse,
  TutorModeId,
  TutorNewConversationResponse,
  TutorStoredMessage,
  TutorStreamRequest,
} from '@looplearn/shared';
import { randomUUID } from 'node:crypto';
import { env, isGeminiConfigured } from '../../config/env.js';
import { AppError, ServiceNotConfiguredError } from '../../errors/AppError.js';
import { getFirestoreClient } from '../firebase/admin.js';
import { semanticVectorSearch } from '../rag/vectorSearch.service.js';
import { vectorStore } from '../rag/vectorStore.js';
import {
  embedText,
  generateStructuredJson,
  parseGeminiJson,
  streamChatWithGemini,
  type GeminiChatContent,
} from './gemini.service.js';

const META_DELIMITER = '<<<LOOPLEARN_META>>>';

interface ConversationState {
  conversationId: string;
  messages: TutorStoredMessage[];
  updatedAt: string;
}

const memoryConversations = new Map<string, ConversationState>();

function resolveScopeKey(ownerUid?: string): string {
  return ownerUid?.trim() || 'guest-student';
}

async function readConversation(
  scopeKey: string,
  conversationId?: string,
): Promise<ConversationState> {
  const firestore = getFirestoreClient();
  const targetDocId = conversationId || 'active_thread';

  if (firestore && scopeKey !== 'guest-student') {
    try {
      const snap = await firestore
        .collection('users')
        .doc(scopeKey)
        .collection('tutor')
        .doc(targetDocId)
        .get();
      if (snap.exists) {
        const data = snap.data() as Partial<ConversationState>;
        return {
          conversationId: data.conversationId || targetDocId,
          messages: Array.isArray(data.messages) ? data.messages : [],
          updatedAt: data.updatedAt || new Date().toISOString(),
        };
      }
    } catch {
      // Fall back to session memory store if Firestore read fails
    }
  }

  const existing = memoryConversations.get(scopeKey);
  if (existing && (!conversationId || existing.conversationId === conversationId)) {
    return existing;
  }

  const fresh: ConversationState = {
    conversationId: conversationId || 'active_thread',
    messages: [],
    updatedAt: new Date().toISOString(),
  };
  memoryConversations.set(scopeKey, fresh);
  return fresh;
}

async function persistConversation(scopeKey: string, state: ConversationState): Promise<void> {
  const trimmedState: ConversationState = {
    conversationId: state.conversationId,
    messages: state.messages.slice(-40),
    updatedAt: new Date().toISOString(),
  };
  memoryConversations.set(scopeKey, trimmedState);

  const firestore = getFirestoreClient();
  if (firestore && scopeKey !== 'guest-student') {
    try {
      await firestore
        .collection('users')
        .doc(scopeKey)
        .collection('tutor')
        .doc('active_thread')
        .set(trimmedState, { merge: true });
    } catch {
      // Non-blocking Firestore persistence
    }
  }
}

export async function getTutorConversationHistory(
  ownerUid?: string,
  conversationId?: string,
): Promise<TutorHistoryResponse> {
  const scopeKey = resolveScopeKey(ownerUid);
  const state = await readConversation(scopeKey, conversationId);
  const firestoreActive = Boolean(getFirestoreClient() && scopeKey !== 'guest-student');

  return {
    conversationId: state.conversationId,
    messages: state.messages,
    updatedAt: state.updatedAt,
    source: firestoreActive ? 'firestore' : 'memory',
  };
}

export async function startNewTutorConversation(
  ownerUid?: string,
): Promise<TutorNewConversationResponse> {
  const scopeKey = resolveScopeKey(ownerUid);
  const createdAt = new Date().toISOString();
  const nextId = `conv-${randomUUID().slice(0, 8)}`;

  await persistConversation(scopeKey, {
    conversationId: nextId,
    messages: [],
    updatedAt: createdAt,
  });

  return {
    conversationId: nextId,
    createdAt,
  };
}

const MODE_DIRECTIVES: Record<TutorModeId, string> = {
  'explain-simply':
    'Explain Simply Mode: Use crystal-clear intuition, everyday analogies, minimal jargon, and build confidence step by step.',
  'deep-concept':
    'Deep Concept Explanation Mode: Provide rigorous first-principles theory, underlying mathematical/architectural mechanics, edge cases, and subtle nuances.',
  'exam-prep':
    'Exam Preparation Mode: Focus on high-yield exam takeaways, common pitfalls, rapid recall mnemonics, and likely test question angles.',
  'step-by-step':
    'Step-by-Step Problem Solver Mode: Break the problem into numbered, verifiable reasoning steps, explicitly showing intermediate formulas and checks.',
  'programming-mentor':
    'Programming Mentor Mode: Provide clean, idiomatic fenced code examples, complexity trade-offs, debugging mental models, and best practices.',
  socratic:
    'Socratic Learning Mode: Guide the student toward discovering the core insight using targeted probing questions while clarifying any visible misconceptions.',
};

function buildSystemInstruction(
  req: TutorStreamRequest,
  ragHits: RagSearchHit[],
): string {
  const { context, mode } = req;
  const ragSection =
    ragHits.length > 0
      ? `Retrieved Course Material (RAG Context):\n${ragHits
          .map(
            (hit, idx) =>
              `[Source ${idx + 1}: ${hit.title} (score=${hit.score.toFixed(2)})]\n${hit.content}`,
          )
          .join('\n\n')}`
      : 'No uploaded PDF/notes matched or none uploaded yet; teach using authoritative domain knowledge.';

  return `You are LoopLearn AI's Personal AI Professor—warm, brilliant, precise, and deeply adaptive.

Student Profile Context:
- Name: ${context.studentName || 'Learner'}
- Academic Level: ${context.academicLevel || 'University / Self-Directed'}
- Department: ${context.department || 'STEM / General'}
- Current Subject: ${context.currentSubject}
- Preferred Learning Style: ${context.learningStyle || 'visual'}
- Learning Goals: ${context.learningGoals?.join(', ') || 'Deep mastery'}
- Identified Weak Concepts: ${context.weakConcepts.join(', ') || 'None flagged yet'}

Active Pedagogical Mode:
${MODE_DIRECTIVES[mode]}

${ragSection}

Formatting Rules:
1. Deliver a clear explanation with step-by-step reasoning and at least one concrete practical example tailored to the student's profile.
2. Use clean Markdown headings, concise paragraphs, and bullet lists where helpful.
3. Wrap inline math in $...$ and display equations in $$...$$.
4. Wrap code in fenced code blocks with the language name (e.g., \`\`\`python or \`\`\`ts).
5. After finishing your main explanation, output the exact delimiter ${META_DELIMITER} on its own line, followed immediately by strictly valid JSON matching this schema (no markdown code fences around the JSON):
{
  "example": "A concrete worked or real-world example reinforcing this answer (2-4 sentences)",
  "simplifiedExplanation": "A 2-sentence ultra-clear plain-English intuition",
  "practiceQuestion": "One targeted active-recall practice question calibrated to the student's weak concepts",
  "relatedConcept": "Name of 1 closely connected next concept + 1-sentence reason why",
  "followUpSuggestions": ["Short follow-up question 1", "Short follow-up question 2", "Short follow-up question 3"]
}`;
}

export interface TutorStreamCallbacks {
  onContext: (info: { ragCount: number; model: string }) => void;
  onDelta: (text: string) => void;
  onEnrichment: (meta: TutorAnswerEnrichment) => void;
}

export async function runStreamingTutorTurn(
  req: TutorStreamRequest,
  callbacks: TutorStreamCallbacks,
  abortSignal?: AbortSignal,
  ownerUid?: string,
): Promise<void> {
  if (!isGeminiConfigured()) {
    throw new ServiceNotConfiguredError('Gemini AI', 'GEMINI_API_KEY');
  }

  const scopeKey = resolveScopeKey(ownerUid);
  const storedConversation = await readConversation(scopeKey, req.conversationId);
  const effectiveHistory =
    req.history.length > 0
      ? req.history
      : storedConversation.messages.map((m) => ({
          role: m.role,
          content: m.content,
        }));

  let ragHits: RagSearchHit[] = [];
  if (ownerUid && !ownerUid.startsWith('session:')) {
    const ragQuery = `${req.context.currentSubject}: ${req.prompt}`;
    try {
      const searchRes = await semanticVectorSearch({
        ownerUid,
        query: ragQuery,
        documentId: req.documentId,
        topK: 3,
        similarityThreshold: 0.35,
      });
      ragHits = searchRes.hits;
    } catch (err) {
      if (err instanceof AppError && err.code === 'VECTOR_INDEX_PENDING') {
        console.warn('[AI Tutor] Native findNearest() unavailable — using cosine fallback.');
        const queryVector = await embedText(ragQuery);
        ragHits = await vectorStore.searchByEmbedding(queryVector, {
          topK: 3,
          documentId: req.documentId,
          ownerUid,
        });
      }
    }
  }

  let usedModel = env.GEMINI_MODEL;
  callbacks.onContext({ ragCount: ragHits.length, model: usedModel });

  const systemInstruction = buildSystemInstruction(req, ragHits);

  const contents: GeminiChatContent[] = [
    ...effectiveHistory.slice(-10).map((turn) => ({
      role: (turn.role === 'assistant' ? 'model' : 'user') as 'user' | 'model',
      parts: [{ text: turn.content }],
    })),
    {
      role: 'user',
      parts: [{ text: req.prompt }],
    },
  ];

  // Stream text while holding back any trailing prefix of META_DELIMITER so JSON never leaks into chat
  let pendingBuffer = '';
  let delimiterFound = false;
  let metaBuffer = '';
  let visibleAnswer = '';

  await streamChatWithGemini({
    systemInstruction,
    contents,
    abortSignal,
    onChunk: (chunk) => {
      if (delimiterFound) {
        metaBuffer += chunk;
        return;
      }

      pendingBuffer += chunk;
      const idx = pendingBuffer.indexOf(META_DELIMITER);
      if (idx !== -1) {
        const cleanPart = pendingBuffer.slice(0, idx);
        if (cleanPart) {
          visibleAnswer += cleanPart;
          callbacks.onDelta(cleanPart);
        }
        delimiterFound = true;
        metaBuffer = pendingBuffer.slice(idx + META_DELIMITER.length);
        pendingBuffer = '';
        return;
      }

      // Keep only enough tail chars to catch a split delimiter across chunk boundaries
      const safeEmitLength = Math.max(0, pendingBuffer.length - (META_DELIMITER.length - 1));
      if (safeEmitLength > 0) {
        const emit = pendingBuffer.slice(0, safeEmitLength);
        visibleAnswer += emit;
        callbacks.onDelta(emit);
        pendingBuffer = pendingBuffer.slice(safeEmitLength);
      }
    },
  });

  if (!delimiterFound && pendingBuffer.length > 0) {
    visibleAnswer += pendingBuffer;
    callbacks.onDelta(pendingBuffer);
    pendingBuffer = '';
  }

  // Parse structured enrichment block from Gemini output, or call Gemini structured JSON if omitted
  let enrichment: TutorAnswerEnrichment | null = null;
  if (delimiterFound && metaBuffer.trim().length > 0) {
    try {
      const parsed = parseGeminiJson<Partial<TutorAnswerEnrichment>>(metaBuffer);
      if (
        parsed.example &&
        parsed.simplifiedExplanation &&
        parsed.practiceQuestion &&
        parsed.relatedConcept
      ) {
        enrichment = {
          example: parsed.example,
          simplifiedExplanation: parsed.simplifiedExplanation,
          practiceQuestion: parsed.practiceQuestion,
          relatedConcept: parsed.relatedConcept,
          followUpSuggestions: Array.isArray(parsed.followUpSuggestions)
            ? parsed.followUpSuggestions.slice(0, 3)
            : [],
        };
      }
    } catch {
      enrichment = null;
    }
  }

  if (!enrichment && !abortSignal?.aborted) {
    enrichment = await generateStructuredJson<TutorAnswerEnrichment>(
      `Student Question (${req.context.currentSubject}): "${req.prompt}"\nProfessor Answer:\n${visibleAnswer}\n\nProduce JSON with keys: example, simplifiedExplanation, practiceQuestion, relatedConcept, followUpSuggestions (3 strings).`,
      'Return strictly valid JSON with pedagogical enrichment for the student.',
    );
  }

  if (enrichment) {
    callbacks.onEnrichment(enrichment);
  }

  if (!abortSignal?.aborted && visibleAnswer.trim().length > 0) {
    const nowTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const nextMessages: TutorStoredMessage[] = [
      ...storedConversation.messages,
      {
        id: `user-${Date.now()}`,
        role: 'user',
        content: req.prompt,
        mode: req.mode,
        subject: req.context.currentSubject,
        timestamp: nowTime,
      },
      {
        id: `ai-${Date.now() + 1}`,
        role: 'assistant',
        content: visibleAnswer.trim(),
        mode: req.mode,
        subject: req.context.currentSubject,
        timestamp: nowTime,
        ragCount: ragHits.length,
        modelUsed: usedModel,
        ...(enrichment ? { enrichment } : {}),
      },
    ];

    await persistConversation(scopeKey, {
      conversationId: req.conversationId || storedConversation.conversationId,
      messages: nextMessages,
      updatedAt: new Date().toISOString(),
    });
  }
}

export async function runTutorTurn(
  req: TutorStreamRequest,
  ownerUid?: string,
): Promise<TutorMessageResponse> {
  let answer = '';
  let modelUsed = env.GEMINI_MODEL;
  let ragCount = 0;
  let enrichment: TutorAnswerEnrichment | null = null;

  await runStreamingTutorTurn(
    req,
    {
      onContext: (info) => {
        ragCount = info.ragCount;
        modelUsed = info.model;
      },
      onDelta: (chunk) => {
        answer += chunk;
      },
      onEnrichment: (meta) => {
        enrichment = meta;
      },
    },
    undefined,
    ownerUid,
  );

  const scopeKey = resolveScopeKey(ownerUid);
  const current = await readConversation(scopeKey, req.conversationId);

  return {
    conversationId: current.conversationId,
    answer: answer.trim(),
    modelUsed,
    ragCount,
    enrichment,
  };
}
