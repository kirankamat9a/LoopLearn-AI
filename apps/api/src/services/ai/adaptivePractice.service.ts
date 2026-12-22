import crypto from 'node:crypto';
import type {
  AdaptivePerformanceContext,
  AdaptivePracticeQuestion,
  AdaptiveTierId,
  StartAdaptivePracticeRequest,
  StartAdaptivePracticeResponse,
  SubmitAdaptiveStepRequest,
  SubmitAdaptiveStepResponse,
} from '@looplearn/shared';
import { env } from '../../config/env.js';
import { vectorStore } from '../rag/vectorStore.js';
import { embedText, generateStructuredJson } from './gemini.service.js';

export function resolveAdaptiveTier(accuracy: number): {
  tier: AdaptiveTierId;
  label: string;
  pedagogy: string;
} {
  if (accuracy < 40) {
    return {
      tier: 'beginner',
      label: 'Beginner (<40%)',
      pedagogy:
        'Beginner-level scaffolded questions with concrete everyday intuition and simpler step-by-step explanations.',
    };
  }
  if (accuracy < 70) {
    return {
      tier: 'intermediate',
      label: 'Foundational & Intermediate (40–69%)',
      pedagogy:
        'Foundational and intermediate questions bridging core definitions to standard problem solving.',
    };
  }
  if (accuracy < 90) {
    return {
      tier: 'advanced',
      label: 'Advanced Application (70–89%)',
      pedagogy:
        'Advanced application questions requiring multi-step synthesis, trade-off analysis, and realistic scenarios.',
    };
  }
  return {
    tier: 'expert',
    label: 'Expert Conceptual (90%+)',
    pedagogy:
      'Expert-level conceptual questions probing edge cases, formal proofs/invariants, and deep architectural synthesis.',
  };
}

interface GeminiStartPayload {
  diagnosticReason: string;
  question: {
    format: 'mcq' | 'short-answer' | 'conceptual';
    prompt: string;
    options?: string[];
    expectedAnswer: string;
    hint?: string;
  };
}

interface GeminiStepPayload {
  isCorrect: boolean;
  scoreFraction: number;
  mistakeExplanation: string;
  detectedRepeatedMistake?: string;
  nextQuestion: {
    format: 'mcq' | 'short-answer' | 'conceptual';
    prompt: string;
    options?: string[];
    expectedAnswer: string;
    hint?: string;
  };
}

async function fetchOptionalUserRagContext(
  ownerUid: string | undefined,
  subject: string,
  topic: string,
): Promise<string> {
  if (!ownerUid || vectorStore.getChunkCountForUser(ownerUid) === 0) {
    return '';
  }
  const vec = await embedText(`${subject}: ${topic}`);
  const hits = await vectorStore.searchByEmbedding(vec, {
    topK: 3,
    ownerUid,
  });
  if (hits.length === 0) return '';
  return `Student Uploaded Material Context:\n${hits
    .map((h) => `[${h.title} · Page ${h.pageNumber}]\n${h.content}`)
    .join('\n\n')}`;
}

function buildPerformanceSummary(perf: AdaptivePerformanceContext): string {
  return `Performance Signals:
- Subject: ${perf.subject}
- Topic: ${perf.topic}
- Historical Accuracy: ${perf.historicalAccuracy}%
- Recent Quiz Scores: ${
    perf.recentQuizScores.length > 0 ? perf.recentQuizScores.join('%, ') + '%' : 'No prior quizzes'
  }
- Repeated Mistakes: ${
    perf.repeatedMistakes.length > 0 ? perf.repeatedMistakes.join('; ') : 'None recorded yet'
  }
- Recent Incorrect Answers: ${
    perf.incorrectExamples.length > 0
      ? perf.incorrectExamples
          .slice(0, 3)
          .map((e) => `"${e.prompt}" -> Mistake: ${e.mistake}`)
          .join(' | ')
      : 'None'
  }
- Previous Difficulty Trajectory: ${
    perf.previousDifficulties.length > 0 ? perf.previousDifficulties.join(' → ') : 'Initial session'
  }`;
}

function normalizeQuestion(
  raw: GeminiStartPayload['question'],
  topic: string,
  tier: AdaptiveTierId,
): AdaptivePracticeQuestion {
  const format: AdaptivePracticeQuestion['format'] =
    raw.format === 'mcq' || raw.format === 'short-answer' || raw.format === 'conceptual'
      ? raw.format
      : 'mcq';

  const options =
    format === 'mcq' && Array.isArray(raw.options) && raw.options.length >= 2
      ? raw.options.slice(0, 4)
      : undefined;

  return {
    id: `prac-${crypto.randomUUID().slice(0, 8)}`,
    topic,
    tier,
    format: options ? 'mcq' : format === 'mcq' ? 'short-answer' : format,
    prompt: raw.prompt,
    ...(options ? { options } : {}),
    expectedAnswer: raw.expectedAnswer,
    ...(raw.hint ? { hint: raw.hint } : {}),
  };
}

export async function startAdaptivePracticeSession(
  req: StartAdaptivePracticeRequest,
  ownerUid?: string,
): Promise<StartAdaptivePracticeResponse> {
  const { performance } = req;
  const tierInfo = resolveAdaptiveTier(performance.historicalAccuracy);
  const ragContext = await fetchOptionalUserRagContext(
    ownerUid,
    performance.subject,
    performance.topic,
  );

  const systemInstruction = `You are LoopLearn AI's Adaptive Practice Engine.
Calibrate the practice session strictly to the resolved Adaptive Tier:
- Tier: ${tierInfo.label}
- Directive: ${tierInfo.pedagogy}

Use LaTeX ($...$ / $$...$$) where helpful for formulas.
For "mcq" format, provide 4 distinct options and set "expectedAnswer" verbatim to the correct option.
For "beginner", favor clear "mcq" or gentle "short-answer"; for "advanced" or "expert", include rich "conceptual" or challenging application questions.

Return strictly valid JSON:
{
  "diagnosticReason": string (1-2 sentences explaining why this difficulty & angle was selected from their history),
  "question": {
    "format": "mcq" | "short-answer" | "conceptual",
    "prompt": string,
    "options": string[] (only when format is mcq),
    "expectedAnswer": string,
    "hint": string
  }
}`;

  const prompt = `${buildPerformanceSummary(performance)}

${ragContext}

Generate the opening adaptive practice question targeting "${performance.topic}".`;

  const ai = await generateStructuredJson<GeminiStartPayload>(prompt, systemInstruction);

  return {
    tier: tierInfo.tier,
    tierLabel: tierInfo.label,
    diagnosticReason: ai.diagnosticReason,
    question: normalizeQuestion(ai.question, performance.topic, tierInfo.tier),
    modelUsed: env.GEMINI_MODEL,
  };
}

export async function submitAdaptivePracticeStep(
  req: SubmitAdaptiveStepRequest,
  ownerUid?: string,
): Promise<SubmitAdaptiveStepResponse> {
  const { performance, currentQuestion, studentAnswer, answeredHistory } = req;
  const masteryBefore = Math.max(0, Math.min(100, Math.round(performance.historicalAccuracy)));
  const currentTierInfo = resolveAdaptiveTier(masteryBefore);

  // Pre-compute deterministic MCQ correctness while letting Gemini diagnose mistakes & generate next calibrated question
  const isObjectiveMcq =
    currentQuestion.format === 'mcq' &&
    Array.isArray(currentQuestion.options) &&
    currentQuestion.options.length > 0;
  const objectiveExactMatch = isObjectiveMcq
    ? studentAnswer.trim().toLowerCase() === currentQuestion.expectedAnswer.trim().toLowerCase()
    : null;

  // Estimate provisional masteryAfter for the next-question difficulty directive
  const provisionalDelta =
    objectiveExactMatch === true ? 9 : objectiveExactMatch === false ? -7 : 0;
  const provisionalAfter = Math.max(0, Math.min(100, masteryBefore + provisionalDelta));
  const nextTierHint = resolveAdaptiveTier(provisionalAfter);

  const ragContext = await fetchOptionalUserRagContext(
    ownerUid,
    performance.subject,
    performance.topic,
  );

  const systemInstruction = `You are LoopLearn AI's Closed-Loop Adaptive Practice Engine.
Perform TWO tasks in one strictly valid JSON response:
1. Evaluate the student's answer to the current question and explain any mistake in a style matching their current tier (${currentTierInfo.label}: ${currentTierInfo.pedagogy}).
2. Generate the NEXT question calibrated to the student's updated performance trajectory (${
    objectiveExactMatch === false
      ? `remediate the mistake at ${nextTierHint.label}`
      : `if correct, elevate challenge toward ${nextTierHint.label}; if incorrect, scaffold clearly`
  }). Avoid repeating already-asked questions.

Return strictly valid JSON:
{
  "isCorrect": boolean,
  "scoreFraction": number (0 to 1),
  "mistakeExplanation": string (clear explanation of why their answer is right or where the misconception occurred, tailored to tier),
  "detectedRepeatedMistake": string (optional short label if this echoes a repeated error pattern, else omit or empty),
  "nextQuestion": {
    "format": "mcq" | "short-answer" | "conceptual",
    "prompt": string,
    "options": string[] (only when format is mcq),
    "expectedAnswer": string,
    "hint": string
  }
}`;

  const historySummary = answeredHistory
    .slice(-5)
    .map((h, i) => `${i + 1}. [${h.tier}] "${h.prompt}" -> ${h.isCorrect ? 'Correct' : 'Incorrect'}`)
    .join('\n');

  const prompt = `${buildPerformanceSummary(performance)}

Current Question (${currentQuestion.format} · ${currentQuestion.tier}):
"${currentQuestion.prompt}"
Expected Answer: "${currentQuestion.expectedAnswer}"
Student Answer: "${studentAnswer}"
${
  objectiveExactMatch !== null
    ? `Objective MCQ Match: ${objectiveExactMatch ? 'EXACT MATCH (isCorrect=true, scoreFraction=1)' : 'MISMATCH (isCorrect=false, scoreFraction=0)'}`
    : 'Grade semantically for conceptual accuracy.'
}

Recent Session History:
${historySummary || 'First question'}

${ragContext}`;

  const ai = await generateStructuredJson<GeminiStepPayload>(prompt, systemInstruction);

  const isCorrect =
    objectiveExactMatch !== null ? objectiveExactMatch : Boolean(ai.isCorrect);
  const scoreFraction =
    objectiveExactMatch !== null
      ? objectiveExactMatch
        ? 1
        : 0
      : Math.max(0, Math.min(1, Number(ai.scoreFraction) || 0));

  const masteryDelta = isCorrect
    ? masteryBefore >= 85
      ? 4
      : 9
    : scoreFraction >= 0.5
      ? 2
      : -7;
  const masteryAfter = Math.max(0, Math.min(100, masteryBefore + masteryDelta));

  const nextTierInfo = resolveAdaptiveTier(masteryAfter);
  const tierShifted = nextTierInfo.tier !== currentTierInfo.tier;

  return {
    isCorrect,
    scoreFraction,
    mistakeExplanation: ai.mistakeExplanation,
    ...(ai.detectedRepeatedMistake?.trim()
      ? { detectedRepeatedMistake: ai.detectedRepeatedMistake.trim() }
      : {}),
    masteryBefore,
    masteryAfter,
    masteryDelta: masteryAfter - masteryBefore,
    nextTier: nextTierInfo.tier,
    nextTierLabel: nextTierInfo.label,
    tierShifted,
    nextQuestion: normalizeQuestion(ai.nextQuestion, performance.topic, nextTierInfo.tier),
    modelUsed: env.GEMINI_MODEL,
  };
}
