import crypto from 'node:crypto';
import type {
  FlashcardAnalyticsSummary,
  FlashcardCategoryId,
  FlashcardLearningStatus,
  FlashcardRecord,
  FlashcardReviewLog,
  FlashcardsDeckResponse,
  GenerateFlashcardsRequest,
  GenerateFlashcardsResponse,
  QuizDifficulty,
  RagChunk,
  ReviewFlashcardResponse,
  SpacedRepetitionRating,
} from '@looplearn/shared';
import { env } from '../../config/env.js';
import { AppError } from '../../errors/AppError.js';
import { assertOwnership } from '../../middleware/auth.js';
import { embedSearchQuery, generateStructuredJson } from '../ai/gemini.service.js';
import { requireFirestoreClient } from '../firebase/admin.js';
import { semanticVectorSearch } from '../rag/vectorSearch.service.js';
import { vectorStore } from '../rag/vectorStore.js';
import { computeAndPersistLoopAnalysis } from '../ai/loopAnalysis.service.js';
import {
  getStudentPerformance,
  saveLearningSession,
  updateTopicMastery,
} from './performance.service.js';

interface GeminiFlashcardsPayload {
  cards: Array<{
    question: string;
    answer: string;
    explanation: string;
    sourcePage?: number;
  }>;
}

const CATEGORY_DIRECTIVES: Record<FlashcardCategoryId, string> = {
  definitions: 'Definitions Mode: Focus on crisp formal terminology, precise meanings, and distinguishing properties.',
  concepts: 'Key Concepts Mode: Focus on core mental models, cause-and-effect relationships, and conceptual contrasts.',
  formulas: 'Formulas Mode: Focus on mathematical equations ($...$ / $$...$$), variable meanings, units, and valid regimes.',
  algorithms: 'Algorithms Mode: Focus on step-by-step logic, invariants, recurrence relations, and time/space complexity.',
  programming: 'Programming Concepts Mode: Focus on idiomatic code behavior, complexity trade-offs, memory/runtime semantics, and edge cases.',
  conceptual: 'Conceptual Questions Mode: Ask why/how diagnostic questions probing deep understanding rather than rote memorization.',
  'exam-prep': 'Exam Preparation Mode: Focus on high-yield exam takeaways, common mistakes, and concise rapid-recall triggers.',
};

function stripUndefined<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefined(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) out[k] = stripUndefined(v);
    }
    return out as T;
  }
  return value;
}

function normalizeHashInput(value: string): string {
  return value.toLowerCase().replace(/\s+/g, ' ').trim();
}

export function buildFlashcardHash(
  uid: string,
  question: string,
  answer: string,
  documentId?: string,
): string {
  return crypto
    .createHash('sha256')
    .update(
      `${uid}|${documentId ?? 'topic'}|${normalizeHashInput(question)}|${normalizeHashInput(answer)}`,
    )
    .digest('hex')
    .slice(0, 32);
}

/**
 * Deterministic SM-2 spaced repetition scheduler.
 * Maps ratings ('again' | 'hard' | 'good' | 'easy') deterministically to intervalDays, easeFactor,
 * learningStatus, and nextReviewAt ISO timestamp.
 */
export function computeNextSpacedSchedule(
  card: Pick<FlashcardRecord, 'reviewCount' | 'correctStreak' | 'easeFactor' | 'intervalDays'>,
  rating: SpacedRepetitionRating,
  nowDate = new Date(),
): {
  nextStatus: FlashcardLearningStatus;
  intervalDays: number;
  easeFactor: number;
  correctStreak: number;
  reviewCount: number;
  nextReviewAt: string;
  known: boolean;
} {
  const prevEase = card.easeFactor || 2.5;
  const prevInterval = card.intervalDays || 0;
  const reviewCount = (card.reviewCount || 0) + 1;

  let easeFactor = prevEase;
  let intervalDays = prevInterval;
  let correctStreak = card.correctStreak || 0;
  let nextStatus: FlashcardLearningStatus = 'learning';
  let known = true;

  if (rating === 'again') {
    known = false;
    correctStreak = 0;
    intervalDays = 0;
    easeFactor = Number(Math.max(1.3, prevEase - 0.2).toFixed(2));
    nextStatus = 'need_practice';
    const soon = new Date(nowDate.getTime() + 10 * 60 * 1000);
    return {
      nextStatus,
      intervalDays,
      easeFactor,
      correctStreak,
      reviewCount,
      nextReviewAt: soon.toISOString(),
      known,
    };
  }

  if (rating === 'hard') {
    known = false;
    correctStreak = Math.max(0, correctStreak);
    easeFactor = Number(Math.max(1.3, prevEase - 0.15).toFixed(2));
    intervalDays = prevInterval <= 0 ? 1 : Math.max(1, Math.round(prevInterval * 1.2));
    nextStatus = 'learning';
  } else if (rating === 'good') {
    known = true;
    correctStreak += 1;
    if (card.reviewCount === 0 || prevInterval <= 0) {
      intervalDays = 1;
    } else if (prevInterval === 1) {
      intervalDays = 3;
    } else {
      intervalDays = Math.max(2, Math.round(prevInterval * prevEase));
    }
    nextStatus = correctStreak >= 2 || intervalDays >= 4 ? 'mastered' : 'learning';
  } else {
    // 'easy'
    known = true;
    correctStreak += 1;
    easeFactor = Number(Math.min(2.8, prevEase + 0.15).toFixed(2));
    if (card.reviewCount === 0 || prevInterval <= 0) {
      intervalDays = 4;
    } else {
      intervalDays = Math.max(4, Math.round(prevInterval * (easeFactor + 0.3)));
    }
    nextStatus = 'mastered';
  }

  const nextDate = new Date(nowDate.getTime() + intervalDays * 24 * 60 * 60 * 1000);
  return {
    nextStatus,
    intervalDays,
    easeFactor,
    correctStreak,
    reviewCount,
    nextReviewAt: nextDate.toISOString(),
    known,
  };
}

function calibrateFlashcardDifficulty(
  requested: QuizDifficulty,
  accuracy: number,
): Exclude<QuizDifficulty, 'adaptive'> {
  if (requested !== 'adaptive') return requested;
  if (accuracy < 45) return 'beginner';
  if (accuracy < 65) return 'easy';
  if (accuracy < 80) return 'medium';
  if (accuracy < 90) return 'hard';
  return 'expert';
}

function computeStudyStreakDays(reviewLogs: FlashcardReviewLog[]): number {
  if (reviewLogs.length === 0) return 0;
  const days = new Set(reviewLogs.map((r) => r.reviewedAt.slice(0, 10)));
  const cursor = new Date();
  let streak = 0;

  for (let offset = 0; offset < 365; offset += 1) {
    const dayStr = cursor.toISOString().slice(0, 10);
    if (days.has(dayStr)) {
      streak += 1;
      cursor.setUTCDate(cursor.getUTCDate() - 1);
    } else if (offset === 0) {
      // Allow streak anchored on yesterday if user hasn't reviewed today yet
      cursor.setUTCDate(cursor.getUTCDate() - 1);
    } else {
      break;
    }
  }
  return streak;
}

function buildDailyBucketsAndAnalytics(
  cards: FlashcardRecord[],
  reviews: FlashcardReviewLog[],
): {
  dailyRevision: FlashcardsDeckResponse['dailyRevision'];
  analytics: FlashcardAnalyticsSummary;
} {
  const now = new Date();
  const todayStr = now.toISOString().slice(0, 10);
  const endOfTodayIso = `${todayStr}T23:59:59.999Z`;

  const dueToday = cards.filter((c) => c.nextReviewAt <= endOfTodayIso);
  const missed = cards.filter(
    (c) => c.learningStatus === 'need_practice' || c.lastDifficultyRating === 'again',
  );
  const recentlyMastered = cards
    .filter((c) => c.learningStatus === 'mastered')
    .sort((a, b) => (b.lastReviewedAt ?? b.updatedAt).localeCompare(a.lastReviewedAt ?? a.updatedAt));
  const upcoming = cards
    .filter((c) => c.nextReviewAt > endOfTodayIso)
    .sort((a, b) => a.nextReviewAt.localeCompare(b.nextReviewAt));

  const reviewedTodayIds = new Set(
    reviews.filter((r) => r.reviewedAt.slice(0, 10) === todayStr).map((r) => r.cardId),
  );
  const reviewedTodayCount = reviewedTodayIds.size;

  const remainingDue = dueToday.filter((c) => !reviewedTodayIds.has(c.cardId)).length;
  const dailyTotal = reviewedTodayCount + remainingDue;
  const dailyCompletionPercent =
    dailyTotal > 0 ? Math.round((reviewedTodayCount / dailyTotal) * 100) : cards.length > 0 ? 100 : 0;

  const totalReviews = reviews.length;
  const knownReviews = reviews.filter((r) => r.known).length;
  const reviewAccuracy = totalReviews > 0 ? Math.round((knownReviews / totalReviews) * 100) : 0;

  const masteredCount = cards.filter((c) => c.learningStatus === 'mastered').length;
  const needPracticeCount = cards.filter((c) => c.learningStatus === 'need_practice').length;
  const learningCount = cards.filter(
    (c) => c.learningStatus === 'learning' || c.learningStatus === 'new',
  ).length;
  const bookmarkedCount = cards.filter((c) => c.bookmarked).length;

  const weakTopics = Array.from(
    new Set(
      cards.filter((c) => c.learningStatus === 'need_practice').map((c) => c.topic),
    ),
  );
  const strongTopics = Array.from(
    new Set(cards.filter((c) => c.learningStatus === 'mastered').map((c) => c.topic)),
  );
  const studiedTopics = Array.from(new Set(cards.map((c) => c.topic)));

  return {
    dailyRevision: {
      dueToday,
      missed,
      recentlyMastered,
      upcoming,
    },
    analytics: {
      totalCards: cards.length,
      masteredCount,
      needPracticeCount,
      learningCount,
      bookmarkedCount,
      dueTodayCount: dueToday.length,
      missedCount: missed.length,
      recentlyMasteredCount: recentlyMastered.length,
      upcomingCount: upcoming.length,
      reviewedTodayCount,
      dailyCompletionPercent,
      reviewAccuracy,
      studyStreakDays: computeStudyStreakDays(reviews),
      weakTopics,
      strongTopics,
      studiedTopics,
    },
  };
}

export async function listUserFlashcardsAndReviews(uid: string): Promise<{
  cards: FlashcardRecord[];
  reviews: FlashcardReviewLog[];
}> {
  const db = requireFirestoreClient();
  const [cardSnap, reviewSnap] = await Promise.all([
    db.collection('flashcards').where('ownerUid', '==', uid).get(),
    db.collection('flashcardReviews').where('userId', '==', uid).get(),
  ]);

  const cards = cardSnap.docs
    .map((d) => d.data() as FlashcardRecord)
    .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
  const reviews = reviewSnap.docs
    .map((d) => d.data() as FlashcardReviewLog)
    .sort((a, b) => (b.reviewedAt ?? '').localeCompare(a.reviewedAt ?? ''));

  return { cards, reviews };
}

export async function getFlashcardsDeck(uid: string): Promise<FlashcardsDeckResponse> {
  const { cards, reviews } = await listUserFlashcardsAndReviews(uid);
  const { dailyRevision, analytics } = buildDailyBucketsAndAnalytics(cards, reviews);
  return { cards, dailyRevision, analytics };
}

export async function getFlashcardAnalytics(uid: string): Promise<FlashcardAnalyticsSummary> {
  const { cards, reviews } = await listUserFlashcardsAndReviews(uid);
  return buildDailyBucketsAndAnalytics(cards, reviews).analytics;
}

export async function getOwnedFlashcard(
  uid: string,
  cardId: string,
): Promise<FlashcardRecord> {
  const db = requireFirestoreClient();
  const snap = await db.collection('flashcards').doc(cardId).get();
  if (!snap.exists) {
    throw new AppError(404, 'FLASHCARD_NOT_FOUND', 'Flashcard not found.');
  }
  const card = snap.data() as FlashcardRecord;
  assertOwnership(card.ownerUid ?? card.userId, uid, 'flashcard');
  return card;
}

export async function generateAndStoreFlashcards(
  uid: string,
  req: GenerateFlashcardsRequest,
): Promise<GenerateFlashcardsResponse> {
  const db = requireFirestoreClient();
  let docTitle: string | undefined;
  let docFileName: string | undefined;
  let validPages = new Set<number>();
  let excerpts: Array<{ pageNumber: number; content: string }> = [];

  if (req.sourceKind === 'pdf') {
    if (!req.documentId) {
      throw new AppError(400, 'DOCUMENT_REQUIRED', 'Select an uploaded PDF document first.');
    }
    const doc = await vectorStore.getDocumentForUser(req.documentId, uid);
    if (!doc) {
      throw new AppError(404, 'DOCUMENT_NOT_FOUND', 'Document not found or access denied.');
    }
    assertOwnership(doc.ownerUid ?? doc.userId, uid, 'document');
    docTitle = doc.title;
    docFileName = doc.fileName ?? `${doc.title}.pdf`;

    const queryText = [req.subject, req.chapter, req.topic].filter(Boolean).join(' — ');
    if (queryText) {
      try {
        const res = await semanticVectorSearch({
          ownerUid: uid,
          query: queryText,
          documentId: req.documentId,
          topK: 10,
          similarityThreshold: 0.2,
        });
        excerpts = res.hits.map((h) => ({ pageNumber: h.pageNumber, content: h.content }));
      } catch (err) {
        if (err instanceof AppError && err.code === 'VECTOR_INDEX_PENDING') {
          const vec = await embedSearchQuery(queryText);
          const hits = await vectorStore.searchByEmbedding(vec, {
            topK: 10,
            documentId: req.documentId,
            ownerUid: uid,
          });
          excerpts = hits.map((h) => ({ pageNumber: h.pageNumber, content: h.content }));
        } else {
          throw err;
        }
      }
    }

    if (excerpts.length === 0) {
      const allChunks: RagChunk[] = await vectorStore.getDocumentChunksForUser(
        req.documentId,
        uid,
      );
      excerpts = allChunks.slice(0, 12).map((c) => ({
        pageNumber: c.pageNumber,
        content: c.content,
      }));
    }

    if (excerpts.length === 0) {
      throw new AppError(400, 'EMPTY_DOCUMENT', 'No indexed text chunks found for this PDF.');
    }
    validPages = new Set(excerpts.map((e) => e.pageNumber));
  } else if (!req.topic.trim()) {
    throw new AppError(400, 'TOPIC_REQUIRED', 'Enter a chapter or topic to generate flashcards.');
  }

  let effectiveAcc = 50;
  const perf = await getStudentPerformance(uid).catch(() => null);
  if (perf && perf.quizzesCompleted > 0 && perf.averageAccuracy > 0) {
    effectiveAcc = perf.averageAccuracy;
  }
  const calibratedDifficulty = calibrateFlashcardDifficulty(req.difficulty, effectiveAcc);

  const systemInstruction = `You are LoopLearn AI's Flashcard Architect.
Generate exactly ${req.count} active-recall flashcards tailored for university/technical mastery.
Subject: ${req.subject}
Topic / Chapter: ${req.chapter ? `${req.chapter} — ${req.topic}` : req.topic}
Difficulty: ${calibratedDifficulty.toUpperCase()}
${CATEGORY_DIRECTIVES[req.category]}

STRICT VALIDATION & GROUNDING RULES:
1. Every flashcard MUST have a clear self-contained "question", a crisp precise "answer", and a helpful 1–2 sentence "explanation".
2. Use Markdown & LaTeX ($...$ / $$...$$) where helpful for formulas or code blocks.
3. If PDF excerpts are provided below, ground cards strictly in the excerpts and set "sourcePage" ONLY to a page number shown in [Page X]; NEVER invent page numbers. Omit sourcePage for topic-only generation.
4. Make every card distinct—never repeat questions.

Return strictly valid JSON:
{
  "cards": [
    {
      "question": string,
      "answer": string,
      "explanation": string,
      "sourcePage": number (optional, only if grounded in PDF)
    }
  ]
}`;

  const prompt =
    req.sourceKind === 'pdf'
      ? `PDF Document: "${docFileName}" (${docTitle})\nTopic Focus: ${req.topic}\n\nRetrieved PDF Excerpts:\n${excerpts
          .map((e) => `[Page ${e.pageNumber}]\n${e.content}`)
          .join('\n\n')}`
      : `Generate ${req.count} "${req.category}" flashcards for Subject "${req.subject}", Topic "${req.topic}".`;

  const generated = await generateStructuredJson<GeminiFlashcardsPayload>(
    prompt,
    systemInstruction,
  );

  const validRawCards = (generated.cards ?? [])
    .filter(
      (c) =>
        typeof c.question === 'string' &&
        c.question.trim().length >= 5 &&
        typeof c.answer === 'string' &&
        c.answer.trim().length >= 2 &&
        typeof c.explanation === 'string' &&
        c.explanation.trim().length >= 4,
    )
    .slice(0, req.count);

  if (validRawCards.length === 0) {
    throw new AppError(502, 'FLASHCARD_GENERATION_EMPTY', 'Gemini did not return valid flashcards.');
  }

  // Load existing card hashes to guarantee zero duplicate cards per student
  const existingSnap = await db.collection('flashcards').where('ownerUid', '==', uid).get();
  const existingHashes = new Set<string>(
    existingSnap.docs.map((d) => String((d.data() as FlashcardRecord).contentHash ?? '')),
  );

  const now = new Date().toISOString();
  const createdCards: FlashcardRecord[] = [];
  let skippedDuplicatesCount = 0;

  const batch = db.batch();

  for (const raw of validRawCards) {
    const hash = buildFlashcardHash(uid, raw.question, raw.answer, req.documentId);
    if (existingHashes.has(hash)) {
      skippedDuplicatesCount += 1;
      continue;
    }
    existingHashes.add(hash);

    const cardId = `fc_${crypto.randomUUID().slice(0, 12)}`;
    const verifiedPage =
      req.sourceKind === 'pdf' && raw.sourcePage && validPages.has(raw.sourcePage)
        ? raw.sourcePage
        : req.sourceKind === 'pdf'
          ? excerpts[0]?.pageNumber
          : undefined;

    const record: FlashcardRecord = stripUndefined({
      cardId,
      userId: uid,
      ownerUid: uid,
      ...(req.documentId ? { documentId: req.documentId } : {}),
      ...(docFileName ? { fileName: docFileName } : {}),
      subject: req.subject.trim(),
      topic: req.topic.trim(),
      ...(req.chapter?.trim() ? { chapter: req.chapter.trim() } : {}),
      category: req.category,
      question: raw.question.trim(),
      answer: raw.answer.trim(),
      explanation: raw.explanation.trim(),
      difficulty: calibratedDifficulty,
      ...(verifiedPage ? { sourcePage: verifiedPage } : {}),
      contentHash: hash,
      bookmarked: false,
      learningStatus: 'new',
      reviewCount: 0,
      correctStreak: 0,
      easeFactor: 2.5,
      intervalDays: 0,
      nextReviewAt: now, // Due immediately for first active review
      createdAt: now,
      updatedAt: now,
    });

    createdCards.push(record);
    batch.set(db.collection('flashcards').doc(cardId), record);
    batch.set(db.collection('users').doc(uid).collection('flashcards').doc(cardId), record);
  }

  if (createdCards.length > 0) {
    await batch.commit();
  }

  return {
    cards: createdCards,
    generatedCount: createdCards.length,
    skippedDuplicatesCount,
    modelUsed: env.GEMINI_MODEL,
  };
}

export async function toggleFlashcardBookmark(
  uid: string,
  cardId: string,
  bookmarked: boolean,
): Promise<FlashcardRecord> {
  const db = requireFirestoreClient();
  const card = await getOwnedFlashcard(uid, cardId);
  const updated: FlashcardRecord = stripUndefined({
    ...card,
    bookmarked,
    updatedAt: new Date().toISOString(),
  });

  await Promise.all([
    db.collection('flashcards').doc(cardId).set(updated, { merge: true }),
    db.collection('users').doc(uid).collection('flashcards').doc(cardId).set(updated, { merge: true }),
  ]);

  return updated;
}

export async function reviewFlashcard(
  uid: string,
  cardId: string,
  rating: SpacedRepetitionRating,
): Promise<ReviewFlashcardResponse> {
  const db = requireFirestoreClient();
  const card = await getOwnedFlashcard(uid, cardId);
  const nowDate = new Date();
  const nowIso = nowDate.toISOString();

  const schedule = computeNextSpacedSchedule(card, rating, nowDate);
  const updatedCard: FlashcardRecord = stripUndefined({
    ...card,
    learningStatus: schedule.nextStatus,
    intervalDays: schedule.intervalDays,
    easeFactor: schedule.easeFactor,
    correctStreak: schedule.correctStreak,
    reviewCount: schedule.reviewCount,
    lastDifficultyRating: rating,
    lastReviewedAt: nowIso,
    nextReviewAt: schedule.nextReviewAt,
    updatedAt: nowIso,
  });

  const reviewId = `rev_${crypto.randomUUID().slice(0, 12)}`;
  const reviewLog: FlashcardReviewLog = {
    reviewId,
    cardId,
    userId: uid,
    rating,
    known: schedule.known,
    intervalBeforeDays: card.intervalDays || 0,
    intervalAfterDays: schedule.intervalDays,
    nextReviewAt: schedule.nextReviewAt,
    reviewedAt: nowIso,
  };

  await Promise.all([
    db.collection('flashcards').doc(cardId).set(updatedCard, { merge: true }),
    db.collection('users').doc(uid).collection('flashcards').doc(cardId).set(updatedCard, { merge: true }),
    db.collection('flashcardReviews').doc(reviewId).set(reviewLog),
    db.collection('users').doc(uid).collection('flashcard_reviews').doc(reviewId).set(reviewLog),
  ]);

  // Sync mastery & study log into performance/{uid} + learningSessions cleanly
  const targetMastery =
    rating === 'easy' ? 92 : rating === 'good' ? 80 : rating === 'hard' ? 62 : 45;
  await Promise.allSettled([
    updateTopicMastery(uid, {
      subject: card.subject,
      topic: card.topic,
      mastery: targetMastery,
      accuracy: schedule.known ? 100 : 40,
      ...(rating === 'again'
        ? { errorPattern: `Missed flashcard: "${card.question.slice(0, 90)}"` }
        : {}),
    }),
    saveLearningSession(uid, {
      type: 'revision',
      subject: card.subject,
      topic: card.topic,
      durationMinutes: 2,
      notes: `Flashcard reviewed (${rating})`,
    }),
  ]);

  await computeAndPersistLoopAnalysis(uid, {
    includeAiFeedback: false,
    triggerSource: 'flashcard',
  }).catch(() => {});

  const analytics = await getFlashcardAnalytics(uid);
  return { card: updatedCard, reviewLog, analytics };
}

export async function deleteUserFlashcard(uid: string, cardId: string): Promise<boolean> {
  const db = requireFirestoreClient();
  await getOwnedFlashcard(uid, cardId);

  await Promise.all([
    db.collection('flashcards').doc(cardId).delete(),
    db.collection('users').doc(uid).collection('flashcards').doc(cardId).delete(),
  ]);

  return true;
}
