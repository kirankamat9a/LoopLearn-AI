import crypto from 'node:crypto';
import type {
  LoopEngineAdaptRequest,
  LoopEngineAdaptResponse,
  LoopEngineReEvaluateRequest,
  LoopEngineReEvaluateResponse,
} from '@looplearn/shared';
import { env } from '../../config/env.js';
import { vectorStore } from '../rag/vectorStore.js';
import { embedText, generateStructuredJson } from './gemini.service.js';

interface GeminiAdaptPayload {
  targetTopic: string;
  simplifiedExplanation: string;
  additionalExamples: string[];
  targetedPracticeQuestions: Array<{
    topic: string;
    prompt: string;
    expectedAnswer: string;
  }>;
  personalizedRecommendations: string[];
}

interface GeminiReEvalPayload {
  isCorrect: boolean;
  scoreFraction: number;
  feedback: string;
}

export async function runLoopAdaptation(
  req: LoopEngineAdaptRequest,
  ownerUid?: string,
): Promise<LoopEngineAdaptResponse> {
  const { snapshot, focusTopic } = req;
  const targetTopic =
    focusTopic?.trim() ||
    snapshot.weakConcepts[0]?.topic ||
    snapshot.studiedTopics[0] ||
    'Core Foundations';

  let ragSnippet = '';
  if (ownerUid && vectorStore.getChunkCountForUser(ownerUid) > 0) {
    const vec = await embedText(targetTopic);
    const hits = await vectorStore.searchByEmbedding(vec, {
      topK: 3,
      ownerUid,
    });
    if (hits.length > 0) {
      ragSnippet = `Student Uploaded Material Context:\n${hits
        .map((h) => `[${h.title} · Page ${h.pageNumber}]\n${h.content}`)
        .join('\n\n')}`;
    }
  }

  const systemInstruction = `You are LoopLearn AI's Loop Intelligence Engine (Stage 5: ADAPT).
Analyze the student's actual closed-loop telemetry and generate personalized remediation & growth materials.
Your recommendations MUST change directly based on their accuracy, weak concepts, mistakes, and resolved concepts.
Use LaTeX ($...$ / $$...$$) for mathematical formulas where helpful.

Return strictly valid JSON:
{
  "targetTopic": string,
  "simplifiedExplanation": string (clear, intuitive, jargon-light explanation addressing why mistakes occur on this topic),
  "additionalExamples": string[] (2-3 distinct worked or real-world examples),
  "targetedPracticeQuestions": [
    {
      "topic": string,
      "prompt": string,
      "expectedAnswer": string
    }
  ] (exactly 2 targeted practice questions),
  "personalizedRecommendations": string[] (3 concrete, performance-driven next study actions referencing their actual metrics)
}`;

  const prompt = `Student Closed-Loop Telemetry:
- Studied Topics: ${snapshot.studiedTopics.join(', ') || 'General'}
- Current Overall Mastery: ${snapshot.currentMastery}%
- Previous Accuracy: ${snapshot.previousAccuracy}% -> New Accuracy: ${snapshot.newAccuracy}% (Improvement: ${snapshot.improvementPercentage >= 0 ? '+' : ''}${snapshot.improvementPercentage}%)
- Total Practice Answers Recorded: ${snapshot.totalPracticeAnswers} (${snapshot.totalMistakes} mistakes)
- Weak Concepts: ${
    snapshot.weakConcepts.length > 0
      ? snapshot.weakConcepts.map((w) => `${w.topic} (${w.mastery}% · ${w.reason})`).join(' | ')
      : 'None flagged'
  }
- Resolved Concepts: ${
    snapshot.resolvedConcepts.length > 0
      ? snapshot.resolvedConcepts.map((r) => `${r.topic} (${r.mastery}%)`).join(', ')
      : 'None yet'
  }
- Recent Answer Outcomes: ${
    snapshot.recentAnswers.length > 0
      ? snapshot.recentAnswers
          .slice(0, 5)
          .map((a) => `[${a.topic}] "${a.prompt}" -> ${a.isCorrect ? 'Correct' : 'Incorrect'}`)
          .join(' | ')
      : 'Initial baseline'
  }

Primary Focus Topic for Adaptation: "${targetTopic}"
${ragSnippet}`;

  const ai = await generateStructuredJson<GeminiAdaptPayload>(prompt, systemInstruction);

  return {
    targetTopic: ai.targetTopic || targetTopic,
    simplifiedExplanation: ai.simplifiedExplanation,
    additionalExamples: Array.isArray(ai.additionalExamples) ? ai.additionalExamples : [],
    targetedPracticeQuestions: (ai.targetedPracticeQuestions ?? []).map((q, idx) => ({
      id: `loop-q-${idx + 1}-${crypto.randomUUID().slice(0, 6)}`,
      topic: q.topic || targetTopic,
      prompt: q.prompt,
      expectedAnswer: q.expectedAnswer,
    })),
    personalizedRecommendations: Array.isArray(ai.personalizedRecommendations)
      ? ai.personalizedRecommendations
      : [],
    modelUsed: env.GEMINI_MODEL,
  };
}

export async function reEvaluateAfterAdaptation(
  req: LoopEngineReEvaluateRequest,
): Promise<LoopEngineReEvaluateResponse> {
  const systemInstruction = `You are LoopLearn AI's Closed-Loop Re-Evaluator (Stage 6: IMPROVE & Stage 7: FEEDBACK).
Grade the student's response to the targeted practice question semantically against the expected answer.
Return strictly valid JSON:
{
  "isCorrect": boolean,
  "scoreFraction": number (0 to 1),
  "feedback": string (2-3 constructive sentences explaining what improved or what minor gap remains)
}`;

  const prompt = `Topic: ${req.question.topic}
Targeted Practice Question: "${req.question.prompt}"
Expected Concept/Answer: "${req.question.expectedAnswer}"
Student Response: "${req.studentAnswer}"`;

  const ai = await generateStructuredJson<GeminiReEvalPayload>(prompt, systemInstruction);

  const scoreFraction = Math.max(0, Math.min(1, Number(ai.scoreFraction) || 0));
  const isCorrect = Boolean(ai.isCorrect) || scoreFraction >= 0.7;

  const accuracyLift = isCorrect ? 8 : scoreFraction >= 0.5 ? 3 : -3;
  const newAccuracy = Math.max(0, Math.min(100, Math.round(req.previousAccuracy + accuracyLift)));
  const improvementPercentage = newAccuracy - req.previousAccuracy;

  const masteryLift = isCorrect ? 10 : scoreFraction >= 0.5 ? 4 : -2;
  const masteryAfter = Math.max(0, Math.min(100, Math.round(req.currentMastery + masteryLift)));
  const conceptResolved = isCorrect && masteryAfter >= 75;

  return {
    topic: req.question.topic,
    isCorrect,
    scoreFraction,
    feedback: ai.feedback,
    previousAccuracy: req.previousAccuracy,
    newAccuracy,
    improvementPercentage,
    masteryAfter,
    conceptResolved,
    modelUsed: env.GEMINI_MODEL,
  };
}
