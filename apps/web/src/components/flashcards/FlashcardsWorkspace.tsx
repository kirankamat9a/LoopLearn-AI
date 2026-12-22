import type {
  DashboardSectionId,
  DashboardTelemetry,
  FlashcardAnalyticsSummary,
  FlashcardCategoryId,
  FlashcardRecord,
  FlashcardsDeckResponse,
  QuizDifficulty,
  RagDocumentRecord,
  SpacedRepetitionRating,
  StudentProfileDocument,
} from '@looplearn/shared';
import { motion } from 'framer-motion';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Bookmark,
  CalendarClock,
  CheckCircle2,
  Eye,
  FileCheck2,
  Layers,
  Lock,
  Shuffle,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { apiClient, ApiRequestError } from '../../lib/apiClient';
import {
  clampDeckIndex,
  filterFlashcardsDeck,
  resolvePostReviewIndex,
  shuffleCardIds,
  stepCardIndex,
  type FlashcardDeckFilter,
} from '../../lib/deckNavigation';
import { deriveStudentSubjects } from '../../lib/studentSubjects';
import { RichMessageContent } from '../tutor/RichMessageContent';
import { GlassCard } from '../ui/GlassCard';
import { NeonButton } from '../ui/NeonButton';
import { SubjectPickerBar } from '../ui/SubjectPickerBar';

interface FlashcardsWorkspaceProps {
  isAuthenticated: boolean;
  focusTopic: string | null;
  profile?: StudentProfileDocument | null;
  telemetry: DashboardTelemetry;
  onUpdateTelemetry: (updater: (prev: DashboardTelemetry) => DashboardTelemetry) => void;
  onRefreshTelemetry?: () => void;
  onOpenDiagnostics: () => void;
  onSelectSection?: (section: DashboardSectionId, topic?: string) => void;
}

const CATEGORIES: Array<{ id: FlashcardCategoryId; label: string }> = [
  { id: 'definitions', label: 'Definitions' },
  { id: 'concepts', label: 'Key Concepts' },
  { id: 'formulas', label: 'Formulas' },
  { id: 'algorithms', label: 'Algorithms' },
  { id: 'programming', label: 'Programming' },
  { id: 'conceptual', label: 'Conceptual Qs' },
  { id: 'exam-prep', label: 'Exam Prep' },
];

const DIFFICULTIES: Array<{ id: QuizDifficulty; label: string }> = [
  { id: 'beginner', label: 'Beginner' },
  { id: 'easy', label: 'Easy' },
  { id: 'medium', label: 'Medium' },
  { id: 'hard', label: 'Hard' },
  { id: 'expert', label: 'Expert' },
  { id: 'adaptive', label: 'Adaptive' },
];

type DeckFilter = FlashcardDeckFilter;
type DailyTab = 'dueToday' | 'missed' | 'recentlyMastered' | 'upcoming';

function previewRatingInterval(card: FlashcardRecord, rating: SpacedRepetitionRating): string {
  const ease = card.easeFactor || 2.5;
  const interval = card.intervalDays || 0;
  if (rating === 'again') return '< 10m';
  if (rating === 'hard') return interval <= 0 ? '1d' : `${Math.max(1, Math.round(interval * 1.2))}d`;
  if (rating === 'good') {
    if (card.reviewCount === 0 || interval <= 0) return '1d';
    if (interval === 1) return '3d';
    return `${Math.max(2, Math.round(interval * ease))}d`;
  }
  if (card.reviewCount === 0 || interval <= 0) return '4d';
  return `${Math.max(4, Math.round(interval * (Math.min(2.8, ease + 0.15) + 0.3)))}d`;
}

export function FlashcardsWorkspace({
  isAuthenticated,
  focusTopic,
  profile,
  telemetry,
  onUpdateTelemetry: _onUpdateTelemetry,
  onRefreshTelemetry,
  onOpenDiagnostics,
  onSelectSection,
}: FlashcardsWorkspaceProps) {
  const navigate = useNavigate();
  const reducedMotion = useReducedMotion();

  const subjects = useMemo(
    () => deriveStudentSubjects(profile, telemetry),
    [profile, telemetry],
  );

  // Generation controls (strictly empty or derived from genuine records — no demo presets)
  const [sourceKind, setSourceKind] = useState<'pdf' | 'topic'>('pdf');
  const [userDocs, setUserDocs] = useState<RagDocumentRecord[]>([]);
  const [selectedDocId, setSelectedDocId] = useState<string>('');
  const [subject, setSubject] = useState<string>(subjects[0] ?? '');

  useEffect(() => {
    if (subjects.length > 0 && !subject) {
      setSubject(subjects[0]);
    }
  }, [subject, subjects]);
  const [topic, setTopic] = useState<string>(
    focusTopic || telemetry.weakConcepts[0]?.topic || '',
  );
  const [chapter, setChapter] = useState<string>('');
  const [category, setCategory] = useState<FlashcardCategoryId>('concepts');
  const [difficulty, setDifficulty] = useState<QuizDifficulty>('adaptive');
  const [count, setCount] = useState<number>(6);

  // Deck, Daily Revision & Analytics state
  const [deck, setDeck] = useState<FlashcardsDeckResponse | null>(null);
  const [filter, setFilter] = useState<DeckFilter>('all');
  const [dailyTab, setDailyTab] = useState<DailyTab>('dueToday');
  const [orderSeed, setOrderSeed] = useState<string[]>([]);
  const [currentIndex, setCurrentIndex] = useState<number>(0);
  const [flipped, setFlipped] = useState<boolean>(false);

  const [generating, setGenerating] = useState<boolean>(false);
  const [reviewing, setReviewing] = useState<boolean>(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [error, setError] = useState<{ message: string; hint?: string } | null>(null);

  useEffect(() => {
    if (focusTopic) setTopic(focusTopic);
  }, [focusTopic]);

  async function refreshDeckAndDocs() {
    if (!isAuthenticated) return;
    try {
      const [docsRes, deckRes] = await Promise.all([
        apiClient.listDocuments(),
        apiClient.listFlashcards(),
      ]);
      setUserDocs(docsRes.documents);
      if (docsRes.documents.length > 0 && !selectedDocId) {
        setSelectedDocId(docsRes.documents[0].documentId);
      } else if (docsRes.documents.length === 0) {
        setSourceKind('topic');
      }
      setDeck(deckRes);
      setOrderSeed(deckRes.cards.map((c) => c.cardId));
    } catch (err) {
      if (err instanceof ApiRequestError) {
        setError({ message: err.message, hint: err.hint });
      }
    }
  }

  useEffect(() => {
    void refreshDeckAndDocs();
  }, [isAuthenticated]);

  const activeDeckCards = useMemo(
    () => filterFlashcardsDeck(deck, filter, orderSeed),
    [deck, filter, orderSeed],
  );

  const safeIndex = clampDeckIndex(currentIndex, activeDeckCards.length);
  const currentCard = activeDeckCards[safeIndex] ?? null;

  useEffect(() => {
    if (currentIndex !== safeIndex) {
      setCurrentIndex(safeIndex);
    }
  }, [currentIndex, safeIndex]);

  async function handleGenerate(event: FormEvent) {
    event.preventDefault();
    setGenerating(true);
    setError(null);
    setStatusNote(null);

    try {
      const res = await apiClient.generateFlashcards({
        sourceKind,
        documentId: sourceKind === 'pdf' ? selectedDocId : undefined,
        subject: subject.trim(),
        topic: topic.trim(),
        chapter: chapter.trim() || undefined,
        category,
        difficulty,
        count,
      });

      const refreshed = await apiClient.listFlashcards();
      setDeck(refreshed);
      const newIds = res.cards.map((c) => c.cardId);
      setOrderSeed([
        ...newIds,
        ...refreshed.cards.map((c) => c.cardId).filter((id) => !newIds.includes(id)),
      ]);
      setFilter('all');
      setCurrentIndex(0);
      setFlipped(false);

      setStatusNote(
        `Generated ${res.generatedCount} new card(s)${
          res.skippedDuplicatesCount > 0
            ? ` · ${res.skippedDuplicatesCount} duplicate(s) skipped`
            : ''
        }`,
      );
      onRefreshTelemetry?.();
    } catch (err) {
      if (err instanceof ApiRequestError) {
        setError({ message: err.message, hint: err.hint });
      } else {
        setError({ message: 'Failed to generate flashcards.' });
      }
    } finally {
      setGenerating(false);
    }
  }

  async function handleReview(rating: SpacedRepetitionRating) {
    if (!currentCard || reviewing) return;
    const targetCardId = currentCard.cardId;
    const prevIdx = safeIndex;
    setReviewing(true);
    setError(null);

    try {
      const res = await apiClient.reviewFlashcard(targetCardId, { rating });
      const freshDeck = await apiClient.listFlashcards();
      setDeck(freshDeck);

      const nextFiltered = filterFlashcardsDeck(freshDeck, filter, orderSeed);
      const nextIdx = resolvePostReviewIndex(prevIdx, targetCardId, nextFiltered);

      setStatusNote(
        `Saved "${rating.toUpperCase()}" · Next review in ${
          res.card.intervalDays === 0 ? '< 10 min' : `${res.card.intervalDays} day(s)`
        } (${res.card.learningStatus.replace('_', ' ')})`,
      );
      setFlipped(false);
      setCurrentIndex(nextIdx);
      onRefreshTelemetry?.();
    } catch (err) {
      if (err instanceof ApiRequestError) {
        setError({ message: err.message, hint: err.hint });
      }
    } finally {
      setReviewing(false);
    }
  }

  async function handleToggleBookmark(card: FlashcardRecord) {
    try {
      await apiClient.toggleFlashcardBookmark(card.cardId, !card.bookmarked);
      const fresh = await apiClient.listFlashcards();
      setDeck(fresh);
    } catch {
      // Non-blocking
    }
  }

  async function handleDeleteCard(cardId: string) {
    try {
      await apiClient.deleteFlashcard(cardId);
      const fresh = await apiClient.listFlashcards();
      setDeck(fresh);
      setOrderSeed((prev) => prev.filter((id) => id !== cardId));
      setCurrentIndex((prevIdx) => clampDeckIndex(prevIdx, fresh.cards.length));
      setFlipped(false);
      onRefreshTelemetry?.();
    } catch {
      // Non-blocking
    }
  }

  function handleShuffle() {
    const shuffled = shuffleCardIds(activeDeckCards.map((c) => c.cardId));
    const remainingIds = (deck?.cards ?? [])
      .map((c) => c.cardId)
      .filter((id) => !shuffled.includes(id));
    setOrderSeed([...shuffled, ...remainingIds]);
    setCurrentIndex(0);
    setFlipped(false);
  }

  if (!isAuthenticated) {
    return (
      <GlassCard elevated className="mx-auto max-w-2xl p-8 text-center sm:p-12">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-[#D96846]/45 bg-[#D96846]/15 text-[#D96846]">
          <Lock className="h-6 w-6" />
        </div>
        <h1 className="mt-5 font-display text-2xl font-bold text-[#2F3020]">
          Interactive 3D Flashcard Studio
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-[#636553]">
          Sign in with Firebase Authentication to convert your uploaded PDFs into RAG-grounded 3D
          flashcards with SM-2 spaced repetition and Firestore mastery sync.
        </p>
        <div className="mt-7 flex flex-wrap justify-center gap-3">
          <NeonButton onClick={() => navigate('/login')}>Sign In to Open Studio</NeonButton>
          <NeonButton variant="secondary" onClick={() => navigate('/register')}>
            Create Student Account
          </NeonButton>
        </div>
      </GlassCard>
    );
  }

  const analytics: FlashcardAnalyticsSummary = deck?.analytics ?? {
    totalCards: 0,
    masteredCount: 0,
    needPracticeCount: 0,
    learningCount: 0,
    bookmarkedCount: 0,
    dueTodayCount: 0,
    missedCount: 0,
    recentlyMasteredCount: 0,
    upcomingCount: 0,
    reviewedTodayCount: 0,
    dailyCompletionPercent: 0,
    reviewAccuracy: 0,
    studyStreakDays: 0,
    weakTopics: [],
    strongTopics: [],
    studiedTopics: [],
  };

  const dailyList = deck?.dailyRevision[dailyTab] ?? [];

  return (
    <div className="space-y-6">
      {error && (
        <div className="flex items-start justify-between gap-3 rounded-2xl border border-[#D96846]/45 bg-[#D96846]/12 p-4 text-xs text-[#B94A2A]">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#B94A2A]" />
            <div>
              <p className="font-semibold">{error.message}</p>
              {error.hint && <p className="mt-1 text-[#B94A2A]">{error.hint}</p>}
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenDiagnostics}
            className="shrink-0 font-mono underline cursor-pointer"
          >
            System Readiness →
          </button>
        </div>
      )}

      {/* TOP FLASHCARD ANALYTICS STRIP */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <div className="rounded-2xl border border-[#E5E0D8] bg-[#FFFFFF]/85 p-3.5">
          <span className="font-mono text-[10px] uppercase text-[#636553]">Total Cards</span>
          <p className="mt-1 font-display text-2xl font-bold text-[#2F3020]">
            {analytics.totalCards}
          </p>
        </div>
        <div className="rounded-2xl border border-[#596235]/35 bg-[#FFFFFF]/85 p-3.5">
          <span className="font-mono text-[10px] uppercase text-[#596235]">Mastered</span>
          <p className="mt-1 font-display text-2xl font-bold text-[#596235]">
            {analytics.masteredCount}
          </p>
        </div>
        <div className="rounded-2xl border border-rose-500/40 bg-[#FFFFFF]/85 p-3.5">
          <span className="font-mono text-[10px] uppercase text-[#B91C1C]">Need Practice</span>
          <p className="mt-1 font-display text-2xl font-bold text-[#B91C1C]">
            {analytics.needPracticeCount}
          </p>
        </div>
        <div className="rounded-2xl border border-[#D96846]/35 bg-[#FFFFFF]/85 p-3.5">
          <span className="font-mono text-[10px] uppercase text-[#D96846]">Review Accuracy</span>
          <p className="mt-1 font-display text-2xl font-bold text-[#D96846]">
            {analytics.reviewAccuracy}%
          </p>
        </div>
        <div className="rounded-2xl border border-[#D96846]/35 bg-[#FFFFFF]/85 p-3.5">
          <span className="font-mono text-[10px] uppercase text-[#D96846]">Study Streak</span>
          <p className="mt-1 font-display text-2xl font-bold text-[#2F3020]">
            {telemetry.currentStreakDays}d
          </p>
        </div>
        <div className="rounded-2xl border border-[#E5E0D8] bg-[#FFFFFF]/85 p-3.5">
          <span className="font-mono text-[10px] uppercase text-[#636553]">Daily Completion</span>
          <p className="mt-1 font-display text-2xl font-bold text-[#D96846]">
            {analytics.dailyCompletionPercent}%
          </p>
        </div>
      </div>

      {/* STUDIO GRID: LEFT GENERATOR + CENTER 3D FLASHCARD DECK */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* LEFT PANEL: Flashcard Generation Studio */}
        <GlassCard className="p-5 xl:col-span-4">
          <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-wider text-[#D96846]">
            <Sparkles className="h-3.5 w-3.5" />
            <span>Flashcard Studio Generator</span>
          </div>

          <form onSubmit={handleGenerate} className="mt-4 space-y-3.5">
            <div className="grid grid-cols-2 gap-2 rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-1">
              {(['pdf', 'topic'] as const).map((kind) => (
                <button
                  key={kind}
                  type="button"
                  onClick={() => setSourceKind(kind)}
                  className={`rounded-lg py-1.5 font-mono text-xs transition-colors cursor-pointer ${
                    sourceKind === kind
                      ? 'border border-[#D96846]/50 bg-[#D96846]/15 text-[#D96846]'
                      : 'text-[#636553] hover:text-[#2F3020]'
                  }`}
                >
                  {kind === 'pdf' ? 'From PDF (RAG)' : 'From Topic'}
                </button>
              ))}
            </div>

            {sourceKind === 'pdf' && (
              <div>
                <label className="block font-mono text-[10px] uppercase tracking-wider text-[#636553]">
                  Uploaded PDF
                </label>
                {userDocs.length > 0 ? (
                  <select
                    value={selectedDocId}
                    onChange={(e) => setSelectedDocId(e.target.value)}
                    aria-label="Uploaded PDF for flashcards"
                    className="mt-1 w-full rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 px-3 py-2 text-xs text-[#2F3020] focus:border-[#D96846] focus:outline-none"
                  >
                    {userDocs.map((d) => (
                      <option key={d.documentId} value={d.documentId}>
                        {d.fileName ?? d.title} ({d.pageCount}p)
                      </option>
                    ))}
                  </select>
                ) : (
                  <p className="mt-1 rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-2.5 text-[11px] text-[#636553]">
                    Upload a PDF in My Documents or switch to Topic mode.
                  </p>
                )}
              </div>
            )}

            <div className="space-y-2.5">
              <div>
                <label className="block font-mono text-[10px] uppercase tracking-wider text-[#636553]">
                  Student Subject
                </label>
                <div className="mt-1">
                  <SubjectPickerBar
                    subjects={subjects}
                    selectedSubject={subject}
                    onSelectSubject={setSubject}
                    onUploadMaterial={
                      onSelectSection ? () => onSelectSection('documents') : undefined
                    }
                    compact
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-mono text-[10px] uppercase tracking-wider text-[#636553]">
                    Or Enter Subject
                  </label>
                  <input
                    type="text"
                    required
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    placeholder="Enter subject..."
                    className="mt-1 w-full rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 px-3 py-2 text-xs text-[#2F3020] focus:border-[#D96846] focus:bg-[#FFFFFF]/85 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block font-mono text-[10px] uppercase tracking-wider text-[#636553]">
                    Count
                  </label>
                  <select
                    value={count}
                    onChange={(e) => setCount(Number(e.target.value))}
                    aria-label="Number of flashcards"
                    className="mt-1 w-full rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 px-3 py-2 text-xs text-[#2F3020] focus:border-[#D96846] focus:bg-[#FFFFFF]/85 focus:outline-none"
                  >
                    {[3, 5, 6, 8, 10, 12].map((n) => (
                      <option key={n} value={n}>
                        {n} Cards
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            <div>
              <label className="block font-mono text-[10px] uppercase tracking-wider text-[#636553]">
                Chapter or Topic
              </label>
              <input
                type="text"
                required
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="e.g., Binary Trees, Context-Free Grammars"
                className="mt-1 w-full rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 px-3 py-2 text-xs text-[#2F3020] focus:border-[#D96846] focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-mono text-[10px] uppercase tracking-wider text-[#636553]">
                Optional Chapter / Sub-unit
              </label>
              <input
                type="text"
                value={chapter}
                onChange={(e) => setChapter(e.target.value)}
                placeholder="e.g., Module 2"
                className="mt-1 w-full rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 px-3 py-2 text-xs text-[#2F3020] focus:border-[#D96846] focus:outline-none"
              />
            </div>

            <div>
              <span className="block font-mono text-[10px] uppercase tracking-wider text-[#636553]">
                Card Focus
              </span>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {CATEGORIES.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setCategory(c.id)}
                    className={`rounded-lg border px-2.5 py-1 font-mono text-[10px] transition-colors cursor-pointer ${
                      category === c.id
                        ? 'border-[#D96846]/60 bg-[#D96846]/15 text-[#D96846]'
                        : 'border-[#E5E0D8] bg-[#F7F5F1]/75 text-[#636553] hover:border-[#D96846]/45'
                    }`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <span className="block font-mono text-[10px] uppercase tracking-wider text-[#636553]">
                Difficulty
              </span>
              <div className="mt-1.5 grid grid-cols-3 gap-1.5">
                {DIFFICULTIES.map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => setDifficulty(d.id)}
                    className={`rounded-lg border py-1 font-mono text-[10px] transition-colors cursor-pointer ${
                      difficulty === d.id
                        ? 'border-[#D96846] bg-[#D96846]/25 text-white'
                        : 'border-[#E5E0D8] bg-[#F7F5F1]/75 text-[#636553]'
                    }`}
                  >
                    {d.label}
                  </button>
                ))}
              </div>
            </div>

            <NeonButton
              type="submit"
              className="w-full"
              disabled={generating || (sourceKind === 'pdf' && !selectedDocId)}
            >
              <Sparkles className="h-4 w-4" />
              <span>
                {generating ? 'Synthesizing via Gemini & RAG...' : `Generate ${count} Flashcards`}
              </span>
            </NeonButton>
          </form>
        </GlassCard>

        {/* CENTER PANEL: 3D Interactive Flashcard Deck + SM-2 Spaced Repetition */}
        <GlassCard elevated className="flex flex-col justify-between p-5 sm:p-6 xl:col-span-8">
          <div>
            {/* Filter & Session Controls */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E0D8] pb-4">
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { id: 'all', label: `All (${analytics.totalCards})` },
                    { id: 'due', label: `Due Today (${analytics.dueTodayCount})` },
                    { id: 'missed', label: `Need Practice (${analytics.needPracticeCount})` },
                    { id: 'bookmarked', label: `Bookmarked (${analytics.bookmarkedCount})` },
                    { id: 'mastered', label: `Mastered (${analytics.masteredCount})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setFilter(tab.id);
                      setCurrentIndex(0);
                      setFlipped(false);
                    }}
                    className={`rounded-lg border px-2.5 py-1 font-mono text-[10px] transition-colors cursor-pointer ${
                      filter === tab.id
                        ? 'border-[#D96846]/60 bg-[#D96846]/15 text-[#D96846]'
                        : 'border-[#E5E0D8] bg-[#F7F5F1]/75 text-[#636553] hover:text-[#2F3020]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={handleShuffle}
                disabled={activeDeckCards.length < 2}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E0D8] bg-[#F7F5F1]/75 px-3 py-1.5 font-mono text-[11px] text-[#D96846] hover:border-[#D96846] disabled:opacity-40 cursor-pointer"
              >
                <Shuffle className="h-3.5 w-3.5" />
                <span>Shuffle</span>
              </button>
            </div>

            {statusNote && (
              <div className="mt-3 rounded-xl border border-[#D96846]/35 bg-[#D96846]/10 px-3.5 py-2 font-mono text-[11px] text-[#D96846]">
                {statusNote}
              </div>
            )}

            {/* Progress Indicator */}
            {activeDeckCards.length > 0 && (
              <div className="mt-4">
                <div className="flex justify-between font-mono text-[10px] text-[#636553]">
                  <span>
                    Session Progress: Card {safeIndex + 1} of {activeDeckCards.length}
                  </span>
                  <span>
                    {Math.round(((safeIndex + 1) / activeDeckCards.length) * 100)}%
                  </span>
                </div>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-[#FFFFFF]/85">
                  <motion.div
                    animate={{
                      width: `${((safeIndex + 1) / activeDeckCards.length) * 100}%`,
                    }}
                    className="h-full rounded-full bg-gradient-to-r from-[#D96846] via-[#596235] to-[#D96846]"
                  />
                </div>
              </div>
            )}
          </div>

          {/* 3D FLIP STAGE */}
          {currentCard ? (
            <div className="my-6">
              <div
                key={currentCard.cardId}
                style={{ perspective: '1200px' }}
                className="relative mx-auto w-full max-w-2xl"
              >
                <motion.div
                  animate={{ rotateY: flipped ? 180 : 0 }}
                  transition={
                    reducedMotion
                      ? { duration: 0.01 }
                      : { type: 'spring', stiffness: 220, damping: 24 }
                  }
                  style={{ transformStyle: 'preserve-3d' }}
                  onClick={() => setFlipped((f) => !f)}
                  className="relative min-h-[300px] w-full cursor-pointer"
                >
                  {/* FRONT FACE */}
                  <div
                    style={{
                      backfaceVisibility: 'hidden',
                      WebkitBackfaceVisibility: 'hidden',
                      pointerEvents: flipped ? 'none' : 'auto',
                    }}
                    className="absolute inset-0 flex flex-col justify-between rounded-3xl border border-[#D96846]/35 bg-gradient-to-br from-[#FFFFFF]/95 via-[#090C1D]/95 to-[#130D2B]/95 p-6 shadow-md"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-full border border-[#D96846]/35 bg-[#D96846]/10 px-2.5 py-0.5 font-mono text-[10px] uppercase text-[#D96846]">
                          {currentCard.category}
                        </span>
                        <span className="rounded-full border border-[#E5E0D8] bg-[#FFFFFF]/85 px-2.5 py-0.5 font-mono text-[10px] uppercase text-[#D96846]">
                          {currentCard.difficulty}
                        </span>
                        {currentCard.sourcePage && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-[#D96846]/40 bg-[#D96846]/10 px-2.5 py-0.5 font-mono text-[10px] text-[#D96846]">
                            <FileCheck2 className="h-3 w-3" />
                            <span>
                              {currentCard.fileName ? `${currentCard.fileName} · ` : ''}Page{' '}
                              {currentCard.sourcePage}
                            </span>
                          </span>
                        )}
                      </div>

                      <div
                        className="flex items-center gap-1.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => void handleToggleBookmark(currentCard)}
                          aria-label="Bookmark flashcard"
                          className={`rounded-lg border p-1.5 cursor-pointer ${
                            currentCard.bookmarked
                              ? 'border-[#D96846]/45 bg-[#D96846]/12 text-[#B94A2A]'
                              : 'border-[#E5E0D8] text-[#636553] hover:text-[#2F3020]'
                          }`}
                        >
                          <Bookmark className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteCard(currentCard.cardId)}
                          aria-label="Delete flashcard"
                          className="rounded-lg border border-[#E5E0D8] p-1.5 text-[#636553] hover:text-[#B91C1C] cursor-pointer"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    <div className="my-4 text-center">
                      <p className="mb-2 font-mono text-[10px] uppercase tracking-widest text-[#636553]">
                        Question {safeIndex + 1} · {currentCard.subject} ({currentCard.topic})
                      </p>
                      <div className="font-display text-lg font-semibold leading-relaxed text-[#2F3020] sm:text-xl">
                        <RichMessageContent content={currentCard.question} />
                      </div>
                    </div>

                    <div className="flex items-center justify-between border-t border-[#E5E0D8] pt-3 font-mono text-[10px] text-[#636553]">
                      <span>
                        Status: <strong className="text-[#D96846]">{currentCard.learningStatus}</strong> ·
                        Reviews: {currentCard.reviewCount}
                      </span>
                      <span className="inline-flex items-center gap-1 text-[#D96846]">
                        <Eye className="h-3.5 w-3.5" />
                        Click card to reveal answer
                      </span>
                    </div>
                  </div>

                  {/* BACK FACE */}
                  <div
                    style={{
                      backfaceVisibility: 'hidden',
                      WebkitBackfaceVisibility: 'hidden',
                      transform: 'rotateY(180deg)',
                      pointerEvents: flipped ? 'auto' : 'none',
                    }}
                    className="absolute inset-0 flex flex-col justify-between overflow-y-auto rounded-3xl border border-[#D96846]/45 bg-gradient-to-br from-[#070B1E]/95 via-[#0B1330]/95 to-[#0A192E]/95 p-6 shadow-md"
                  >
                    <div className="flex items-center justify-between font-mono text-[10px] uppercase text-[#D96846]">
                      <span>Verified Answer · Card {safeIndex + 1}</span>
                      <span>Click to flip back ↻</span>
                    </div>

                    <div className="my-3 space-y-3">
                      <div className="rounded-2xl border border-[#D96846]/30 bg-[#F7F5F1]/75 p-4 text-sm text-[#2F3020]">
                        <RichMessageContent content={currentCard.answer} />
                      </div>
                      <div className="rounded-xl border border-[#E5E0D8] bg-[#FFFFFF]/85 p-3 text-xs text-[#636553]">
                        <strong className="text-[#D96846]">Explanation:</strong>{' '}
                        {currentCard.explanation}
                      </div>
                    </div>

                    <div className="flex items-center justify-between font-mono text-[10px] text-[#636553]">
                      <span>Current interval: {currentCard.intervalDays} day(s)</span>
                      <span>
                        Next due: {new Date(currentCard.nextReviewAt).toLocaleDateString()}
                      </span>
                    </div>
                  </div>
                </motion.div>
              </div>

              {/* Action Controls: Reveal + Quick Know/Practice + 4 SM-2 Ratings + Navigation */}
              <div className="mx-auto mt-5 max-w-2xl space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <NeonButton
                    variant="secondary"
                    size="sm"
                    disabled={safeIndex === 0}
                    onClick={() => {
                      setFlipped(false);
                      setCurrentIndex((i) => stepCardIndex(i, 'prev', activeDeckCards.length));
                    }}
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    <span>Previous</span>
                  </NeonButton>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setFlipped((f) => !f)}
                      className="rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 px-3 py-1.5 font-mono text-xs text-[#2F3020] hover:border-[#D96846]/50 cursor-pointer"
                    >
                      {flipped ? 'Show Front' : 'Reveal Answer'}
                    </button>
                    <button
                      type="button"
                      disabled={reviewing}
                      onClick={() => void handleReview('good')}
                      className="inline-flex items-center gap-1 rounded-xl border border-[#596235]/35 bg-[#596235]/10 px-3 py-1.5 font-mono text-xs text-[#596235] hover:bg-[#596235]/10 cursor-pointer"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>Mark as Known</span>
                    </button>
                    <button
                      type="button"
                      disabled={reviewing}
                      onClick={() => void handleReview('again')}
                      className="inline-flex items-center gap-1 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 font-mono text-xs text-[#B91C1C] hover:bg-rose-500/10 cursor-pointer"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      <span>Need Practice</span>
                    </button>
                  </div>

                  <NeonButton
                    variant="secondary"
                    size="sm"
                    disabled={safeIndex >= activeDeckCards.length - 1}
                    onClick={() => {
                      setFlipped(false);
                      setCurrentIndex((i) => stepCardIndex(i, 'next', activeDeckCards.length));
                    }}
                  >
                    <span>Next</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </NeonButton>
                </div>

                {/* Direct Card Index Navigator */}
                {activeDeckCards.length > 1 && (
                  <div className="flex flex-wrap justify-center gap-1.5">
                    {activeDeckCards.slice(0, 18).map((card, idx) => (
                      <button
                        key={card.cardId}
                        type="button"
                        onClick={() => {
                          setFlipped(false);
                          setCurrentIndex(idx);
                        }}
                        aria-label={`Jump to flashcard ${idx + 1}`}
                        className={`h-6 min-w-6 rounded-md border px-1.5 font-mono text-[10px] transition-colors cursor-pointer ${
                          idx === safeIndex
                            ? 'border-[#D96846] bg-[#D96846]/20 text-[#D96846]'
                            : 'border-[#E5E0D8] bg-[#F7F5F1]/75 text-[#636553] hover:border-[#D96846]/45'
                        }`}
                      >
                        {idx + 1}
                      </button>
                    ))}
                  </div>
                )}

                {/* Spaced Repetition SM-2 Rating Strip */}
                <div className="grid grid-cols-4 gap-2 rounded-2xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-2.5">
                  {(
                    [
                      { id: 'again', label: 'Again', tone: 'border-rose-500/40 text-[#B91C1C] hover:bg-rose-500/10' },
                      { id: 'hard', label: 'Hard', tone: 'border-[#D96846]/45 text-[#B94A2A] hover:bg-[#D96846]/12' },
                      { id: 'good', label: 'Good', tone: 'border-[#D96846]/40 text-[#D96846] hover:bg-[#D96846]/15' },
                      { id: 'easy', label: 'Easy', tone: 'border-[#596235]/35 text-[#596235] hover:bg-[#596235]/10' },
                    ] as const
                  ).map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      disabled={reviewing}
                      onClick={() => void handleReview(r.id)}
                      className={`rounded-xl border bg-[#FFFFFF]/85 py-2 text-center font-mono text-xs transition-colors cursor-pointer ${r.tone}`}
                    >
                      <span className="block font-semibold">{r.label}</span>
                      <span className="block text-[10px] opacity-75">
                        {previewRatingInterval(currentCard, r.id)}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="my-12 flex flex-col items-center justify-center text-center">
              <Layers className="h-10 w-10 text-[#D96846]" />
              <h2 className="mt-3 font-display text-lg font-bold text-[#2F3020]">
                No Flashcards in This Filter
              </h2>
              <p className="mt-1 max-w-md text-xs text-[#636553]">
                Generate active-recall flashcards from your PDFs or topics on the left, or switch
                filter tabs above.
              </p>
            </div>
          )}
        </GlassCard>
      </div>

      {/* DAILY REVISION ENGINE */}
      <GlassCard className="p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CalendarClock className="h-5 w-5 text-[#D96846]" />
            <div>
              <h2 className="font-display text-lg font-bold text-[#2F3020]">
                Daily Spaced-Repetition Revision Queue
              </h2>
              <p className="text-xs text-[#636553]">
                Deterministic SM-2 scheduling synced with your Firestore mastery profile.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: 'dueToday', label: `Due Today (${analytics.dueTodayCount})` },
                { id: 'missed', label: `Previously Missed (${analytics.missedCount})` },
                { id: 'recentlyMastered', label: `Mastered (${analytics.recentlyMasteredCount})` },
                { id: 'upcoming', label: `Upcoming (${analytics.upcomingCount})` },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setDailyTab(t.id)}
                className={`rounded-lg border px-3 py-1.5 font-mono text-[11px] cursor-pointer ${
                  dailyTab === t.id
                    ? 'border-[#D96846]/60 bg-[#D96846]/15 text-[#D96846]'
                    : 'border-[#E5E0D8] bg-[#F7F5F1]/75 text-[#636553]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          {dailyList.length === 0 ? (
            <div className="col-span-full rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-4 text-xs text-[#636553]">
              No cards currently queued in this Daily Revision bucket.
            </div>
          ) : (
            dailyList.slice(0, 9).map((card) => (
              <button
                key={card.cardId}
                type="button"
                onClick={() => {
                  const allOrdered = filterFlashcardsDeck(deck, 'all', orderSeed);
                  const idx = allOrdered.findIndex((c) => c.cardId === card.cardId);
                  if (idx === -1) return;
                  setFilter('all');
                  setCurrentIndex(idx);
                  setFlipped(false);
                }}
                className="rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-3.5 text-left transition-colors hover:border-[#D96846]/50 cursor-pointer"
              >
                <div className="flex items-center justify-between font-mono text-[10px]">
                  <span className="text-[#D96846]">{card.topic}</span>
                  <span className="text-[#636553]">
                    {card.intervalDays === 0 ? 'Due now' : `${card.intervalDays}d interval`}
                  </span>
                </div>
                <p className="mt-1.5 line-clamp-2 font-display text-xs font-semibold text-[#2F3020]">
                  {card.question}
                </p>
              </button>
            ))
          )}
        </div>
      </GlassCard>
    </div>
  );
}
