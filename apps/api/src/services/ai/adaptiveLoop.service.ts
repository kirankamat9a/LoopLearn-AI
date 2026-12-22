import type {
  ClosedLoopProbeRequest,
  ClosedLoopProbeResponse,
  RagSearchHit,
} from '@looplearn/shared';
import { env } from '../../config/env.js';
import { vectorStore } from '../rag/vectorStore.js';
import { embedText, generateStructuredJson } from './gemini.service.js';

interface GeminiLoopOutput {
  detectedMisconceptions: string[];
  masteryDelta: number;
  adaptationStrategy: 'scaffold' | 'challenge' | 'remediate' | 'reinforce';
  feedback: string;
  nextMicroQuestion: string;
}

const SYSTEM_INSTRUCTION = `You are LoopLearn AI's Closed-Loop Pedagogical Engine.
Analyze the learner's response against the concept and any retrieved study context.
Return strictly valid JSON matching this schema:
{
  "detectedMisconceptions": string[],
  "masteryDelta": number (integer between -15 and 20),
  "adaptationStrategy": "scaffold" | "challenge" | "remediate" | "reinforce",
  "feedback": string (concise, diagnostic, encouraging, 2-3 sentences),
  "nextMicroQuestion": string (1 targeted follow-up question calibrated to the strategy)
}`;

export async function runClosedLoopEvaluation(
  input: ClosedLoopProbeRequest,
  ownerUid?: string,
): Promise<ClosedLoopProbeResponse> {
  let retrievedHits: RagSearchHit[] = [];

  if (ownerUid && vectorStore.getChunkCountForUser(ownerUid) > 0) {
    const queryVector = await embedText(`${input.concept}: ${input.learnerResponse}`);
    retrievedHits = await vectorStore.searchByEmbedding(queryVector, {
      topK: 3,
      documentId: input.documentId,
      ownerUid,
    });
  }

  const contextBlock =
    retrievedHits.length > 0
      ? retrievedHits
          .map((hit, idx) => `[Source ${idx + 1}: ${hit.title} | score=${hit.score.toFixed(2)}]\n${hit.content}`)
          .join('\n\n')
      : 'No external RAG document uploaded yet; evaluate from foundational domain knowledge.';

  const prompt = `Concept: ${input.concept}
Current Mastery Score (0-100): ${input.currentMastery}
Learner Response: "${input.learnerResponse}"

Retrieved RAG Context:
${contextBlock}

Evaluate conceptual accuracy, identify subtle misconceptions, determine the optimal next pedagogical adaptation strategy, and produce the next micro-question.`;

  const aiResult = await generateStructuredJson<GeminiLoopOutput>(prompt, SYSTEM_INSTRUCTION);

  const boundedDelta = Math.max(-15, Math.min(20, Math.round(aiResult.masteryDelta)));
  const masteryAfter = Math.max(0, Math.min(100, input.currentMastery + boundedDelta));

  return {
    concept: input.concept,
    detectedMisconceptions: Array.isArray(aiResult.detectedMisconceptions)
      ? aiResult.detectedMisconceptions
      : [],
    masteryBefore: input.currentMastery,
    masteryAfter,
    masteryDelta: masteryAfter - input.currentMastery,
    adaptationStrategy: aiResult.adaptationStrategy,
    feedback: aiResult.feedback,
    nextMicroQuestion: aiResult.nextMicroQuestion,
    retrievedContextCount: retrievedHits.length,
    modelUsed: env.GEMINI_MODEL,
  };
}
