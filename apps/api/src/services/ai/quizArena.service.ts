import crypto from 'node:crypto';
import type {
  EvaluateQuizRequest,
  EvaluatedQuestionResult,
  GeneratedQuizQuestion,
  GenerateQuizRequest,
  GenerateQuizResponse,
  QuizDifficulty,
  QuizQuestionType,
  QuizResultRecord,
  QuizSingleQuestionType,
  RagChunk,
  TopicMasteryBreakdown,
} from '@looplearn/shared';
import { env } from '../../config/env.js';
import { AppError } from '../../errors/AppError.js';
import { assertOwnership } from '../../middleware/auth.js';
import { getFirestoreClient } from '../firebase/admin.js';
import { semanticVectorSearch } from '../rag/vectorSearch.service.js';
import { vectorStore } from '../rag/vectorStore.js';
import {
  getStudentPerformance,
  listQuizzes,
  saveQuizScore,
} from '../student/performance.service.js';
import { embedSearchQuery, generateStructuredJson } from './gemini.service.js';

interface GeminiQuizPayload {
  questions: Array<{
    type: QuizSingleQuestionType;
    subtopic: string;
    difficulty?: QuizDifficulty;
    prompt: string;
    options?: string[];
    correctAnswer: string;
    explanation: string;
    hint?: string;
    sourcePage?: number;
  }>;
}

interface GeminiOpenGradingPayload {
  grades: Array<{
    questionId: string;
    isCorrect: boolean;
    scoreFraction: number;
    aiFeedback: string;
  }>;
}

// Tracks evaluated quiz IDs per user/session in memory to block duplicate submissions immediately
const submittedQuizRegistry = new Map<string, Set<string>>();

function markAndCheckDuplicateQuiz(scopeKey: string, quizId: string): void {
  const existing = submittedQuizRegistry.get(scopeKey);
  if (existing?.has(quizId)) {
    throw new AppError(
      409,
      'DUPLICATE_QUIZ_SUBMISSION',
      'This quiz has already been submitted and evaluated.',
    );
  }
}

function recordSubmittedQuiz(scopeKey: string, quizId: string): void {
  let set = submittedQuizRegistry.get(scopeKey);
  if (!set) {
    set = new Set();
    submittedQuizRegistry.set(scopeKey, set);
  }
  set.add(quizId);
}

function describeTypeDirective(questionType: QuizQuestionType): string {
  switch (questionType) {
    case 'mcq':
      return 'Every question MUST be type "mcq" with exactly 4 plausible distinct choices in "options", and "correctAnswer" matching one of the options verbatim.';
    case 'true-false':
      return 'Every question MUST be type "true-false" with "options": ["True", "False"] and "correctAnswer" set to either "True" or "False".';
    case 'fill-blank':
      return 'Every question MUST be type "fill-blank" where "prompt" contains "_____" for the missing key term/expression and "correctAnswer" is the concise missing phrase.';
    case 'short-answer':
      return 'Every question MUST be type "short-answer" requiring a concise 1–3 sentence explanation or calculation.';
    case 'conceptual':
      return 'Every question MUST be type "conceptual" probing deep causal reasoning, edge cases, or trade-offs rather than rote recall.';
    case 'mixed':
      return 'Distribute questions across "mcq", "true-false", "fill-blank", "short-answer", and "conceptual". For "mcq" include 4 options; for "true-false" use ["True", "False"]; omit options for open types.';
  }
}

function calibrateDifficultyFromAccuracy(accuracy: number): Exclude<QuizDifficulty, 'adaptive'> {
  if (accuracy < 45) return 'beginner';
  if (accuracy < 65) return 'easy';
  if (accuracy < 80) return 'medium';
  if (accuracy < 90) return 'hard';
  return 'expert';
}

function describeDifficulty(
  difficulty: QuizDifficulty,
  calibrated: Exclude<QuizDifficulty, 'adaptive'>,
  weakTopics: string[],
): string {
  const weakHint =
    weakTopics.length > 0
      ? ` Reinforce prior weak areas where relevant: ${weakTopics.join(', ')}.`
      : '';

  if (difficulty === 'adaptive') {
    return `Adaptive difficulty (deterministically calibrated to ${calibrated.toUpperCase()} from actual student mastery).${weakHint}`;
  }
  return `Difficulty: ${difficulty.toUpperCase()}.${weakHint}`;
}

export async function generateDynamicQuiz(
  req: GenerateQuizRequest,
  ownerUid?: string,
): Promise<GenerateQuizResponse> {
  let docTitle: string | undefined;
  let docFileName: string | undefined;
  let validPages = new Set<number>();
  let ragContext = '';
  let weakTopics: string[] = [];
  let effectiveMastery = req.currentMastery && req.currentMastery > 0 ? req.currentMastery : 50;

  // Read real performance from Firestore for personalized difficulty calibration
  if (ownerUid && getFirestoreClient()) {
    try {
      const [perf, recentQuizzes] = await Promise.all([
        getStudentPerformance(ownerUid).catch(() => null),
        listQuizzes(ownerUid, 6).catch(() => []),
      ]);
      if (perf) {
        weakTopics = perf.weakConcepts.map((w) => w.topic).slice(0, 5);
        if (perf.quizzesCompleted > 0 && perf.averageAccuracy > 0) {
          effectiveMastery = perf.averageAccuracy;
        }
      }
      if (recentQuizzes.length > 0) {
        const recentAvg = Math.round(
          recentQuizzes.reduce((sum, q) => sum + q.accuracy, 0) / recentQuizzes.length,
        );
        effectiveMastery = recentAvg;
      }
    } catch {
      // Non-blocking fallback
    }
  }

  const calibratedDifficulty: Exclude<QuizDifficulty, 'adaptive'> =
    req.difficulty === 'adaptive'
      ? calibrateDifficultyFromAccuracy(effectiveMastery)
      : req.difficulty;

  if (req.sourceKind === 'pdf') {
    if (!ownerUid) {
      throw new AppError(
        401,
        'AUTH_REQUIRED',
        'Sign in with Firebase Authentication to generate quizzes from your uploaded PDFs.',
      );
    }
    if (!req.documentId) {
      throw new AppError(400, 'DOCUMENT_REQUIRED', 'Select an uploaded PDF document first.');
    }

    const doc = await vectorStore.getDocumentForUser(req.documentId, ownerUid);
    if (!doc) {
      throw new AppError(404, 'DOCUMENT_NOT_FOUND', 'Document not found or access denied.');
    }
    assertOwnership(doc.ownerUid ?? doc.userId, ownerUid, 'document');
    docTitle = doc.title;
    docFileName = doc.fileName ?? `${doc.title}.pdf`;

    let excerpts: Array<{ pageNumber: number; content: string }> = [];
    const ragQuery = `${req.subject}: ${req.topic}`.trim();
    if (req.topic.trim()) {
      try {
        const searchRes = await semanticVectorSearch({
          ownerUid,
          query: ragQuery,
          documentId: req.documentId,
          topK: 10,
          similarityThreshold: 0.2,
        });
        excerpts = searchRes.hits.map((h) => ({
          pageNumber: h.pageNumber,
          content: h.content,
        }));
      } catch (err) {
        if (err instanceof AppError && err.code === 'VECTOR_INDEX_PENDING') {
          const vec = await embedSearchQuery(ragQuery);
          const hits = await vectorStore.searchByEmbedding(vec, {
            topK: 10,
            documentId: req.documentId,
            ownerUid,
          });
          excerpts = hits.map((h) => ({
            pageNumber: h.pageNumber,
            content: h.content,
          }));
        } else {
          throw err;
        }
      }
    }

    if (excerpts.length === 0) {
      const chunks: RagChunk[] = await vectorStore.getDocumentChunksForUser(
        req.documentId,
        ownerUid,
      );
      excerpts = chunks.slice(0, 12).map((c) => ({
        pageNumber: c.pageNumber,
        content: c.content,
      }));
    }

    if (excerpts.length === 0) {
      throw new AppError(400, 'EMPTY_DOCUMENT', 'No indexed text found for this PDF.');
    }

    validPages = new Set(excerpts.map((e) => e.pageNumber));
    ragContext = `Grounded PDF Document: "${docFileName}" (${docTitle})\nExcerpts (use ONLY page numbers listed in [Page X] tags):\n${excerpts
      .map((e) => `[Page ${e.pageNumber}]\n${e.content}`)
      .join('\n\n')}`;
  }

  const systemInstruction = `You are LoopLearn AI's Intelligent Quiz Generation Engine.
Generate exactly ${req.questionCount} original, high-rigor academic questions.
Subject: ${req.subject}
Chapter / Topic Focus: ${req.topic}
${describeDifficulty(req.difficulty, calibratedDifficulty, weakTopics)}
${describeTypeDirective(req.questionType)}

Rules:
- Assign a concise "subtopic" label (2-4 words) to every question for topic-wise analytics.
- Set "difficulty" to "${calibratedDifficulty}".
- Include a helpful "hint" (without revealing the answer) and a thorough "explanation".
- Use LaTeX ($...$ / $$...$$) for mathematical notation where relevant.
- If PDF excerpts are provided, ground every question strictly in the excerpts and set "sourcePage" to a valid [Page X] number present in the excerpts; NEVER invent page numbers. Omit sourcePage when not generated from a PDF.

Return strictly valid JSON:
{
  "questions": [
    {
      "type": "mcq" | "true-false" | "fill-blank" | "short-answer" | "conceptual",
      "subtopic": string,
      "difficulty": "beginner" | "easy" | "medium" | "hard" | "expert",
      "prompt": string,
      "options": string[] (required for mcq and true-false),
      "correctAnswer": string,
      "explanation": string,
      "hint": string,
      "sourcePage": number (optional, strictly from [Page X] when PDF source)
    }
  ]
}`;

  const prompt =
    req.sourceKind === 'pdf'
      ? `Generate ${req.questionCount} quiz questions grounded strictly in these PDF excerpts for "${req.topic}".\n\n${ragContext}`
      : `Generate ${req.questionCount} quiz questions on Subject "${req.subject}", Chapter/Topic "${req.topic}".`;

  const payload = await generateStructuredJson<GeminiQuizPayload>(prompt, systemInstruction);

  const seenPrompts = new Set<string>();
  const uniqueRawQuestions = (payload.questions ?? []).filter((q) => {
    const norm = String(q.prompt ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
    if (!norm || seenPrompts.has(norm)) return false;
    seenPrompts.add(norm);
    return true;
  });

  const questions: GeneratedQuizQuestion[] = uniqueRawQuestions
    .slice(0, req.questionCount)
    .map((q, idx) => {
      const normalizedType: QuizSingleQuestionType =
        q.type === 'mcq' ||
        q.type === 'true-false' ||
        q.type === 'fill-blank' ||
        q.type === 'short-answer' ||
        q.type === 'conceptual'
          ? q.type
          : 'mcq';

      const options =
        normalizedType === 'true-false'
          ? ['True', 'False']
          : normalizedType === 'mcq' && Array.isArray(q.options) && q.options.length >= 2
            ? q.options.slice(0, 4)
            : undefined;

      return {
        id: `q-${idx + 1}-${crypto.randomUUID().slice(0, 6)}`,
        type: normalizedType,
        subtopic: q.subtopic || req.topic,
        difficulty: calibratedDifficulty,
        prompt: q.prompt,
        ...(options ? { options } : {}),
        correctAnswer: q.correctAnswer,
        explanation: q.explanation,
        ...(q.hint ? { hint: q.hint } : {}),
        ...(req.sourceKind === 'pdf' && q.sourcePage && validPages.has(q.sourcePage)
          ? { sourcePage: q.sourcePage }
          : {}),
      };
    });

  if (questions.length === 0) {
    throw new AppError(502, 'QUIZ_GENERATION_EMPTY', 'Gemini did not return any quiz questions.');
  }

  return {
    quizId: crypto.randomUUID(),
    subject: req.subject,
    topic: req.topic,
    difficulty: req.difficulty,
    calibratedDifficulty,
    ...(req.documentId ? { documentId: req.documentId } : {}),
    ...(docFileName ? { fileName: docFileName } : {}),
    ...(docTitle ? { documentTitle: docTitle } : {}),
    questions,
    modelUsed: env.GEMINI_MODEL,
  };
}

function buildPerformanceRecommendations(params: {
  subject: string;
  topic: string;
  accuracy: number;
  strengths: string[];
  weakConcepts: string[];
  recommendedDifficulty: Exclude<QuizDifficulty, 'adaptive'>;
}): string[] {
  const recs: string[] = [];

  if (params.weakConcepts.length > 0) {
    recs.push(
      `Prioritize revision on ${params.weakConcepts.join(', ')} using AI Tutor (Explain Simply mode) and Notes Studio.`,
    );
  }
  if (params.accuracy < 60) {
    recs.push(
      `Step down to ${params.recommendedDifficulty.toUpperCase()} Adaptive Practice in ${params.subject} before attempting higher-difficulty quizzes.`,
    );
  } else if (params.accuracy < 85) {
    recs.push(
      `Next recommended challenge: "${params.recommendedDifficulty.toUpperCase()}" quiz on ${params.topic} focusing on application trade-offs.`,
    );
  } else {
    recs.push(
      `Strong performance (${params.accuracy}%). Advance to "${params.recommendedDifficulty.toUpperCase()}" conceptual mastery or synthesize VTU Exam Notes for ${params.topic}.`,
    );
  }

  if (params.strengths.length > 0) {
    recs.push(`Mastered areas confirmed: ${params.strengths.join(', ')}.`);
  }

  return recs;
}

export async function evaluateQuizAttempt(
  req: EvaluateQuizRequest,
  ownerUid?: string,
): Promise<QuizResultRecord> {
  const scopeKey = ownerUid ?? 'guest-session';
  markAndCheckDuplicateQuiz(scopeKey, req.quizId);

  const db = getFirestoreClient();
  if (ownerUid && db) {
    const existingSnap = await db
      .collection('quizzes')
      .where('quizId', '==', req.quizId)
      .get();
    if (existingSnap.docs.some((d) => (d.data() as { uid?: string })?.uid === ownerUid)) {
      throw new AppError(
        409,
        'DUPLICATE_QUIZ_SUBMISSION',
        'This quiz has already been submitted and saved.',
      );
    }
  }

  const answerMap = new Map(req.answers.map((a) => [a.questionId, a.userAnswer.trim()]));

  const openQuestionsToGrade: Array<{
    questionId: string;
    type: QuizSingleQuestionType;
    prompt: string;
    expectedAnswer: string;
    evaluationCriteria: string;
    studentAnswer: string;
  }> = [];

  for (const q of req.questions) {
    const userAns = answerMap.get(q.id) ?? '';
    if (q.type !== 'mcq' && q.type !== 'true-false' && userAns.length > 0) {
      openQuestionsToGrade.push({
        questionId: q.id,
        type: q.type,
        prompt: q.prompt,
        expectedAnswer: q.correctAnswer,
        evaluationCriteria: q.explanation,
        studentAnswer: userAns,
      });
    }
  }

  const aiGradeMap = new Map<
    string,
    { isCorrect: boolean; scoreFraction: number; aiFeedback: string }
  >();

  if (openQuestionsToGrade.length > 0) {
    const gradingPrompt = `Evaluate these student responses semantically against the reference answer and evaluation criteria.
Accept accurate technical paraphrases and equivalent formulas; penalize factual errors or missing core reasoning.

Submissions:
${JSON.stringify(openQuestionsToGrade, null, 2)}

Return strictly valid JSON:
{
  "grades": [
    {
      "questionId": string,
      "isCorrect": boolean (true if scoreFraction >= 0.7),
      "scoreFraction": number (0 to 1, e.g. 1, 0.75, 0.5, or 0),
      "aiFeedback": string (1-2 concise sentences referencing the student's answer vs reference answer)
    }
  ]
}`;

    const graded = await generateStructuredJson<GeminiOpenGradingPayload>(
      gradingPrompt,
      'You are a rigorous academic grader evaluating short answers, fill-in-blanks, and conceptual responses. Return strictly valid JSON.',
    );

    for (const g of graded.grades ?? []) {
      const score = Math.max(0, Math.min(1, Number(g.scoreFraction) || 0));
      aiGradeMap.set(g.questionId, {
        isCorrect: Boolean(g.isCorrect ?? score >= 0.7),
        scoreFraction: score,
        aiFeedback: g.aiFeedback || '',
      });
    }
  }

  const questionResults: EvaluatedQuestionResult[] = req.questions.map((q) => {
    const userAnswer = answerMap.get(q.id) ?? '';

    if (q.type === 'mcq' || q.type === 'true-false') {
      const isCorrect =
        userAnswer.length > 0 &&
        userAnswer.toLowerCase() === q.correctAnswer.trim().toLowerCase();
      return {
        questionId: q.id,
        subtopic: q.subtopic,
        type: q.type,
        prompt: q.prompt,
        userAnswer,
        correctAnswer: q.correctAnswer,
        isCorrect,
        scoreFraction: isCorrect ? 1 : 0,
        explanation: q.explanation,
        aiFeedback: isCorrect
          ? 'Exact match verified against answer key.'
          : userAnswer
            ? `Selected "${userAnswer}", whereas "${q.correctAnswer}" is correct.`
            : 'No answer submitted for this question.',
        ...(q.sourcePage ? { sourcePage: q.sourcePage } : {}),
      };
    }

    if (!userAnswer) {
      return {
        questionId: q.id,
        subtopic: q.subtopic,
        type: q.type,
        prompt: q.prompt,
        userAnswer: '',
        correctAnswer: q.correctAnswer,
        isCorrect: false,
        scoreFraction: 0,
        explanation: q.explanation,
        aiFeedback: 'No response submitted.',
        ...(q.sourcePage ? { sourcePage: q.sourcePage } : {}),
      };
    }

    const aiGrade = aiGradeMap.get(q.id);
    const scoreFraction = aiGrade?.scoreFraction ?? 0;
    const isCorrect = aiGrade?.isCorrect ?? scoreFraction >= 0.7;

    return {
      questionId: q.id,
      subtopic: q.subtopic,
      type: q.type,
      prompt: q.prompt,
      userAnswer,
      correctAnswer: q.correctAnswer,
      isCorrect,
      scoreFraction,
      explanation: q.explanation,
      aiFeedback: aiGrade?.aiFeedback || q.explanation,
      ...(q.sourcePage ? { sourcePage: q.sourcePage } : {}),
    };
  });

  const maxScore = questionResults.length;
  const totalScore = Number(
    questionResults.reduce((sum, r) => sum + r.scoreFraction, 0).toFixed(1),
  );
  const correctCount = questionResults.filter((r) => r.isCorrect).length;
  const incorrectCount = maxScore - correctCount;
  const accuracy = maxScore > 0 ? Math.round((totalScore / maxScore) * 100) : 0;

  const topicAgg = new Map<string, { scoreSum: number; total: number; correct: number }>();
  for (const res of questionResults) {
    const cur = topicAgg.get(res.subtopic) ?? { scoreSum: 0, total: 0, correct: 0 };
    cur.scoreSum += res.scoreFraction;
    cur.total += 1;
    if (res.isCorrect) cur.correct += 1;
    topicAgg.set(res.subtopic, cur);
  }

  const topicMastery: TopicMasteryBreakdown[] = Array.from(topicAgg.entries()).map(
    ([subtopic, agg]) => ({
      topic: subtopic,
      correct: agg.correct,
      total: agg.total,
      accuracy: Math.round((agg.scoreSum / agg.total) * 100),
    }),
  );

  const strengths = topicMastery.filter((t) => t.accuracy >= 75).map((t) => t.topic);
  const weakConcepts = topicMastery.filter((t) => t.accuracy < 70).map((t) => t.topic);
  const recommendedDifficulty = calibrateDifficultyFromAccuracy(accuracy);
  const recommendations = buildPerformanceRecommendations({
    subject: req.subject,
    topic: req.topic,
    accuracy,
    strengths,
    weakConcepts,
    recommendedDifficulty,
  });

  const result: QuizResultRecord = {
    attemptId: crypto.randomUUID(),
    quizId: req.quizId,
    ...(ownerUid ? { userId: ownerUid } : {}),
    subject: req.subject,
    topic: req.topic,
    ...(req.documentId ? { documentId: req.documentId } : {}),
    ...(req.fileName ? { fileName: req.fileName } : {}),
    difficulty: req.difficulty,
    totalScore,
    maxScore,
    accuracy,
    correctCount,
    incorrectCount,
    timeTakenSeconds: req.timeTakenSeconds,
    topicMastery,
    strengths,
    weakConcepts,
    recommendedDifficulty,
    recommendations,
    questionResults,
    completedAt: new Date().toISOString(),
  };

  recordSubmittedQuiz(scopeKey, req.quizId);

  if (ownerUid && db) {
    try {
      await saveQuizScore(ownerUid, result);
      result.persistedToFirestore = true;
    } catch {
      result.persistedToFirestore = false;
    }
  } else {
    result.persistedToFirestore = false;
  }

  return result;
}
