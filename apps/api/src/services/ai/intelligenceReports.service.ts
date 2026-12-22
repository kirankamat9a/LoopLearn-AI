import type {
  AnalyticsInsightsResponse,
  AnalyticsPerformancePayload,
  GenerateRevisionPlanRequest,
  GenerateRevisionPlanResponse,
  WeekdayShort,
} from '@looplearn/shared';
import { env } from '../../config/env.js';
import { generateStructuredJson } from './gemini.service.js';

interface GeminiPlanOutput {
  planRationale: string;
  tasks: Array<{
    topic: string;
    subject: string;
    scheduledDay: WeekdayShort;
    durationMinutes: number;
    priorityScore: number;
    sourceReason: string;
  }>;
}

interface GeminiInsightsOutput {
  executiveSummary: string;
  strengths: string[];
  criticalGaps: string[];
  actionableRecommendations: string[];
  examReadinessNote: string;
}

const VALID_DAYS = new Set<WeekdayShort>(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);

export async function generateSmartRevisionPlan(
  req: GenerateRevisionPlanRequest,
): Promise<GenerateRevisionPlanResponse> {
  const systemInstruction = `You are LoopLearn AI's Smart Revision Scheduler.
Design a balanced 7-day spaced-repetition revision schedule using the student's real mastery scores, mistake counts, daily budget (${req.dailyBudgetMinutes} mins/day), and upcoming exams.
Rules:
- Prioritize lowest-mastery topics and topics tied to upcoming exams earlier in the week (Mon–Wed) with spaced follow-up reviews (Thu–Sun).
- Keep each task duration realistic (10 to ${Math.max(20, req.dailyBudgetMinutes)} minutes).
- Assign "priorityScore" from 1 to 100 (higher = more urgent).
- Return 6 to 10 tasks distributed across Mon–Sun.

Return strictly valid JSON:
{
  "planRationale": string (2 concise sentences explaining how weak topics and exams drove prioritization),
  "tasks": [
    {
      "topic": string,
      "subject": string,
      "scheduledDay": "Mon" | "Tue" | "Wed" | "Thu" | "Fri" | "Sat" | "Sun",
      "durationMinutes": number,
      "priorityScore": number,
      "sourceReason": string (short explanation why scheduled here)
    }
  ]
}`;

  const prompt = `Daily Study Budget: ${req.dailyBudgetMinutes} minutes
Topic Mastery & Mistakes:
${JSON.stringify(req.topicMastery, null, 2)}

Upcoming Examinations:
${req.exams.length > 0 ? JSON.stringify(req.exams, null, 2) : 'No upcoming exams logged.'}`;

  const ai = await generateStructuredJson<GeminiPlanOutput>(prompt, systemInstruction);

  return {
    planRationale: ai.planRationale,
    tasks: (ai.tasks ?? []).map((t) => ({
      topic: t.topic,
      subject: t.subject,
      scheduledDay: VALID_DAYS.has(t.scheduledDay) ? t.scheduledDay : 'Mon',
      durationMinutes: Math.max(10, Math.min(120, Math.round(t.durationMinutes || 20))),
      priorityScore: Math.max(1, Math.min(100, Math.round(t.priorityScore || 70))),
      sourceReason: t.sourceReason || 'Prioritized by mastery gap',
    })),
    modelUsed: env.GEMINI_MODEL,
  };
}

export async function generatePerformanceInsights(
  payload: AnalyticsPerformancePayload,
): Promise<AnalyticsInsightsResponse> {
  const systemInstruction = `You are LoopLearn AI's Learning Intelligence Analyst.
Analyze ONLY the provided real student performance records. Do NOT invent metrics, scores, or dates that are not in the input.
If quiz history is empty or small, acknowledge that honestly and focus recommendations on the recorded mastery nodes, weak topics, and revision pipeline.

Return strictly valid JSON:
{
  "executiveSummary": string (2-3 sentences summarizing real trajectory & mastery state),
  "strengths": string[] (2-3 specific strengths grounded in subject/topic data),
  "criticalGaps": string[] (2-3 specific weak concepts or risk patterns from the data),
  "actionableRecommendations": string[] (3 concrete next study actions tied to LoopLearn tools),
  "examReadinessNote": string (1-2 sentences evaluating readiness relative to upcoming exams & revision completion)
}`;

  const prompt = `Real Student Performance Records:
${JSON.stringify(payload, null, 2)}`;

  const ai = await generateStructuredJson<GeminiInsightsOutput>(prompt, systemInstruction);

  return {
    executiveSummary: ai.executiveSummary,
    strengths: Array.isArray(ai.strengths) ? ai.strengths : [],
    criticalGaps: Array.isArray(ai.criticalGaps) ? ai.criticalGaps : [],
    actionableRecommendations: Array.isArray(ai.actionableRecommendations)
      ? ai.actionableRecommendations
      : [],
    examReadinessNote: ai.examReadinessNote,
    modelUsed: env.GEMINI_MODEL,
  };
}
