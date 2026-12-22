import type {
  DashboardSectionId,
  DashboardTelemetry,
  GenerateQuizResponse,
  QuizDifficulty,
  QuizQuestionType,
  QuizResultRecord,
  RagDocumentRecord,
  StudentProfileDocument,
} from '@looplearn/shared';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Award,
  CheckCircle2,
  Clock,
  FileCheck2,
  Flag,
  Flame,
  HelpCircle,
  Lightbulb,
  Play,
  RotateCcw,
  Send,
  ShieldAlert,
  Sparkles,
  Target,
  Trophy,
  XCircle,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiClient, ApiRequestError } from '../../lib/apiClient';
import { clampDeckIndex, stepCardIndex } from '../../lib/deckNavigation';
import { loadQuizResults, saveQuizResult } from '../../lib/quizResultsService';
import { deriveStudentSubjects } from '../../lib/studentSubjects';
import { RichMessageContent } from '../tutor/RichMessageContent';
import { GlassCard } from '../ui/GlassCard';
import { NeonButton } from '../ui/NeonButton';
import { SubjectPickerBar } from '../ui/SubjectPickerBar';

interface QuizArenaWorkspaceProps {
  uid?: string;
  isAuthenticated: boolean;
  focusTopic: string | null;
  profile?: StudentProfileDocument | null;
  telemetry: DashboardTelemetry;
  onUpdateTelemetry: (updater: (prev: DashboardTelemetry) => DashboardTelemetry) => void;
  onRefreshTelemetry?: () => void;
  onOpenDiagnostics: () => void;
  onSelectSection: (section: DashboardSectionId, topic?: string) => void;
}

const QUESTION_TYPES: Array<{ id: QuizQuestionType; label: string; desc: string }> = [
  { id: 'mcq', label: 'MCQ', desc: '4-choice tactical recall' },
  { id: 'true-false', label: 'True / False', desc: 'Rapid binary verification' },
  { id: 'fill-blank', label: 'Fill in the Blanks', desc: 'Precision term synthesis' },
  { id: 'short-answer', label: 'Short Answer', desc: 'Concise reasoning check' },
  { id: 'conceptual', label: 'Conceptual', desc: 'Deep causal & edge-case probe' },
  { id: 'mixed', label: 'Mixed Arena', desc: 'All formats combined' },
];

const DIFFICULTIES: Array<{ id: QuizDifficulty; label: string; accent: string }> = [
  { id: 'beginner', label: 'Beginner', accent: '#D96846' },
  { id: 'easy', label: 'Easy', accent: '#38B6FF' },
  { id: 'medium', label: 'Medium', accent: '#596235' },
  { id: 'hard', label: 'Hard', accent: '#D96846' },
  { id: 'expert', label: 'Expert', accent: '#D96846' },
  { id: 'adaptive', label: 'Adaptive AI', accent: '#D96846' },
];

const QUESTION_COUNTS = [3, 5, 8, 10, 12];
const TIME_LIMITS = [
  { minutes: 0, label: 'No Limit' },
  { minutes: 3, label: '3 min' },
  { minutes: 5, label: '5 min' },
  { minutes: 10, label: '10 min' },
  { minutes: 15, label: '15 min' },
];

function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function QuizArenaWorkspace({
  uid,
  isAuthenticated,
  focusTopic,
  profile,
  telemetry,
  onRefreshTelemetry,
  onOpenDiagnostics,
  onSelectSection,
}: QuizArenaWorkspaceProps) {
  const subjects = useMemo(
    () => deriveStudentSubjects(profile, telemetry),
    [profile, telemetry],
  );

  // Setup state (strictly clean or derived from actual records — no fabricated presets)
  const [phase, setPhase] = useState<'setup' | 'playing' | 'results'>('setup');
  const [sourceKind, setSourceKind] = useState<'topic' | 'pdf'>('topic');
  const [subject, setSubject] = useState<string>(subjects[0] ?? '');

  useEffect(() => {
    if (subjects.length > 0 && !subject) {
      setSubject(subjects[0]);
    }
  }, [subject, subjects]);
  const [topic, setTopic] = useState<string>(
    focusTopic || telemetry.weakConcepts[0]?.topic || '',
  );
  const [difficulty, setDifficulty] = useState<QuizDifficulty>('adaptive');
  const [questionType, setQuestionType] = useState<QuizQuestionType>('mixed');
  const [questionCount, setQuestionCount] = useState<number>(5);
  const [timeLimitMinutes, setTimeLimitMinutes] = useState<number>(5);
  const [userDocs, setUserDocs] = useState<RagDocumentRecord[]>([]);
  const [selectedDocId, setSelectedDocId] = useState<string>('');

  // Active quiz state
  const [activeQuiz, setActiveQuiz] = useState<GenerateQuizResponse | null>(null);
  const [currentIndex, setCurrentIndex] = useState<number>(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [markedForReview, setMarkedForReview] = useState<Record<string, boolean>>({});
  const [showHint, setShowHint] = useState<boolean>(false);
  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState<boolean>(false);
  const [secondsLeft, setSecondsLeft] = useState<number>(0);
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);
  const autoSubmitTriggeredRef = useRef(false);

  // Results & history state
  const [result, setResult] = useState<QuizResultRecord | null>(null);
  const [savedToFirestore, setSavedToFirestore] = useState<boolean>(false);
  const [showAllAnswers, setShowAllAnswers] = useState<boolean>(false);
  const [pastResults, setPastResults] = useState<QuizResultRecord[]>([]);

  // Loading & error state
  const [generating, setGenerating] = useState(false);
  const [grading, setGrading] = useState(false);
  const [error, setError] = useState<{ message: string; hint?: string } | null>(null);

  useEffect(() => {
    if (focusTopic) {
      setTopic(focusTopic);
    }
  }, [focusTopic]);

  useEffect(() => {
    let mounted = true;
    void loadQuizResults(uid).then((items) => {
      if (mounted) setPastResults(items);
    });

    if (isAuthenticated) {
      void apiClient
        .listDocuments()
        .then((res) => {
          if (!mounted) return;
          setUserDocs(res.documents);
          if (res.documents.length > 0) {
            setSelectedDocId(res.documents[0].documentId);
          }
        })
        .catch(() => {
          // Non-blocking if backend Firebase Admin is unconfigured
        });
    }

    return () => {
      mounted = false;
    };
  }, [isAuthenticated, uid]);

  // Live Quiz Timer
  useEffect(() => {
    if (phase !== 'playing' || !activeQuiz) return;

    const timer = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
      if (timeLimitMinutes > 0) {
        setSecondsLeft((prev) => {
          if (prev <= 1) {
            return 0;
          }
          return prev - 1;
        });
      }
    }, 1000);

    return () => window.clearInterval(timer);
  }, [activeQuiz, phase, timeLimitMinutes]);

  // Auto-submit cleanly on countdown zero
  useEffect(() => {
    if (
      phase === 'playing' &&
      timeLimitMinutes > 0 &&
      secondsLeft === 0 &&
      activeQuiz &&
      !autoSubmitTriggeredRef.current
    ) {
      autoSubmitTriggeredRef.current = true;
      void handleSubmitQuiz();
    }
  }, [activeQuiz, phase, secondsLeft, timeLimitMinutes]);

  async function handleStartQuiz(event: FormEvent) {
    event.preventDefault();
    setGenerating(true);
    setError(null);
    // Clear previous quiz/result state immediately so no stale questions persist
    setActiveQuiz(null);
    setResult(null);
    setSavedToFirestore(false);
    setShowAllAnswers(false);
    setCurrentIndex(0);
    setAnswers({});
    setMarkedForReview({});
    setShowHint(false);
    setConfirmSubmitOpen(false);
    autoSubmitTriggeredRef.current = false;

    try {
      const quiz = await apiClient.generateQuiz({
        sourceKind,
        subject: subject.trim(),
        topic: topic.trim(),
        difficulty,
        questionType,
        questionCount,
        documentId: sourceKind === 'pdf' ? selectedDocId : undefined,
        currentMastery: telemetry.hasMasteryData ? telemetry.overallMastery : undefined,
      });

      setActiveQuiz(quiz);
      setCurrentIndex(0);
      setElapsedSeconds(0);
      setSecondsLeft(timeLimitMinutes > 0 ? timeLimitMinutes * 60 : 0);
      setPhase('playing');
    } catch (err) {
      if (err instanceof ApiRequestError) {
        setError({ message: err.message, hint: err.hint });
      } else {
        setError({ message: 'Failed to generate quiz questions.' });
      }
    } finally {
      setGenerating(false);
    }
  }

  async function handleSubmitQuiz() {
    if (!activeQuiz || grading) return;

    setConfirmSubmitOpen(false);
    setGrading(true);
    setError(null);

    try {
      const evaluated = await apiClient.evaluateQuiz({
        quizId: activeQuiz.quizId,
        subject: activeQuiz.subject,
        topic: activeQuiz.topic,
        difficulty: activeQuiz.difficulty,
        documentId: activeQuiz.documentId,
        fileName: activeQuiz.fileName,
        timeTakenSeconds: elapsedSeconds,
        questions: activeQuiz.questions,
        answers: activeQuiz.questions.map((q) => ({
          questionId: q.id,
          userAnswer: answers[q.id] ?? '',
        })),
      });

      const persisted = await saveQuizResult(uid, evaluated);
      setSavedToFirestore(persisted.savedToFirestore);
      setResult(evaluated);
      setPastResults((prev) => [evaluated, ...prev].slice(0, 15));
      setShowAllAnswers(evaluated.incorrectCount === 0);
      setPhase('results');
      onRefreshTelemetry?.();
    } catch (err) {
      if (err instanceof ApiRequestError) {
        setError({ message: err.message, hint: err.hint });
      } else {
        setError({ message: 'Failed to evaluate quiz responses.' });
      }
    } finally {
      setGrading(false);
    }
  }

  const safeIndex = clampDeckIndex(currentIndex, activeQuiz?.questions.length ?? 0);
  const currentQuestion = activeQuiz?.questions[safeIndex] ?? null;
  const answeredCount = activeQuiz
    ? activeQuiz.questions.filter((q) => (answers[q.id] ?? '').trim().length > 0).length
    : 0;
  const reviewCount = activeQuiz
    ? activeQuiz.questions.filter((q) => Boolean(markedForReview[q.id])).length
    : 0;

  return (
    <div className="space-y-5">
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

      {/* PHASE 1: QUIZ ARENA LOBBY / SETUP */}
      {phase === 'setup' && (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          <GlassCard elevated className="p-6 sm:p-8 xl:col-span-8">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#D96846]/50 bg-gradient-to-br from-[#D96846]/35 to-[#D96846]/35 text-[#D96846] shadow-[0_0_24px_-4px_rgba(217,104,70,0.65)]">
                  <Trophy className="h-5 w-5" />
                </div>
                <div>
                  <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#D96846]">
                    Gemini-Powered Adaptive Combat
                  </span>
                  <h1 className="font-display text-2xl font-bold text-[#2F3020]">
                    AI Quiz Arena
                  </h1>
                </div>
              </div>

              <span className="rounded-full border border-[#D96846]/40 bg-[#D96846]/10 px-3 py-1 font-mono text-[11px] text-[#D96846]">
                Dynamic Generation · Zero Static Banks
              </span>
            </div>

            <form onSubmit={handleStartQuiz} className="mt-6 space-y-5">
              {/* Source Switcher */}
              <div className="grid grid-cols-2 gap-2 rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-1">
                <button
                  type="button"
                  onClick={() => setSourceKind('topic')}
                  className={`rounded-lg py-2.5 font-mono text-xs transition-all cursor-pointer ${
                    sourceKind === 'topic'
                      ? 'border border-[#D96846]/55 bg-[#D96846]/25 text-white'
                      : 'text-[#636553] hover:text-[#2F3020]'
                  }`}
                >
                  Topic-Based Arena
                </button>
                <button
                  type="button"
                  onClick={() => setSourceKind('pdf')}
                  className={`rounded-lg py-2.5 font-mono text-xs transition-all cursor-pointer ${
                    sourceKind === 'pdf'
                      ? 'border border-[#D96846]/55 bg-[#D96846]/15 text-[#D96846]'
                      : 'text-[#636553] hover:text-[#2F3020]'
                  }`}
                >
                  PDF-Based (RAG)
                </button>
              </div>

              {sourceKind === 'pdf' && (
                <div>
                  <label
                    htmlFor="quiz-pdf-select"
                    className="block font-mono text-[10px] uppercase tracking-wider text-[#636553]"
                  >
                    Select Uploaded PDF Document
                  </label>
                  {userDocs.length > 0 ? (
                    <select
                      id="quiz-pdf-select"
                      value={selectedDocId}
                      onChange={(e) => setSelectedDocId(e.target.value)}
                      className="mt-1.5 w-full rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 px-3.5 py-2.5 text-sm text-[#2F3020] focus:border-[#D96846] focus:outline-none"
                    >
                      {userDocs.map((d) => (
                        <option key={d.documentId} value={d.documentId}>
                          {d.title} ({d.pageCount} pages)
                        </option>
                      ))}
                    </select>
                  ) : (
                    <p className="mt-1.5 rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-3 text-xs text-[#636553]">
                      {isAuthenticated
                        ? 'Upload a PDF in My Documents first to generate RAG-grounded quizzes.'
                        : 'Sign in with Firebase Authentication and upload a PDF in My Documents to unlock PDF-based quizzes.'}
                    </p>
                  )}
                </div>
              )}

              {/* Subject & Topic */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="quiz-subject"
                    className="block font-mono text-[10px] uppercase tracking-wider text-[#636553]"
                  >
                    Subject
                  </label>
                  <div className="mt-1.5">
                    <SubjectPickerBar
                      subjects={subjects}
                      selectedSubject={subject}
                      onSelectSubject={setSubject}
                      onUploadMaterial={() => onSelectSection('documents')}
                      compact
                    />
                  </div>
                  <input
                    id="quiz-subject"
                    type="text"
                    required
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    placeholder="Enter subject..."
                    className="mt-2 w-full rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 px-3.5 py-2.5 text-sm text-[#2F3020] focus:border-[#D96846] focus:bg-[#FFFFFF]/85 focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="quiz-topic"
                    className="block font-mono text-[10px] uppercase tracking-wider text-[#636553]"
                  >
                    Topic Focus
                  </label>
                  <input
                    id="quiz-topic"
                    type="text"
                    required
                    value={topic}
                    onChange={(e) => setTopic(e.target.value)}
                    placeholder="e.g., Context-Free Grammars, B-Trees"
                    className="mt-1.5 w-full rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 px-3.5 py-2.5 text-sm text-[#2F3020] focus:border-[#D96846] focus:outline-none"
                  />
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {telemetry.weakConcepts.slice(0, 3).map((wc) => (
                      <button
                        key={wc.id}
                        type="button"
                        onClick={() => setTopic(wc.topic)}
                        className={`rounded-full border px-2.5 py-0.5 text-[10px] cursor-pointer ${
                          topic === wc.topic
                            ? 'border-[#D96846]/60 bg-[#D96846]/15 text-[#D96846]'
                            : 'border-[#E5E0D8] text-[#636553] hover:text-[#2F3020]'
                        }`}
                      >
                        {wc.topic}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Difficulty */}
              <div>
                <span className="block font-mono text-[10px] uppercase tracking-wider text-[#636553]">
                  Difficulty Level
                </span>
                <div className="mt-2 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                  {DIFFICULTIES.map((d) => {
                    const active = difficulty === d.id;
                    return (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => setDifficulty(d.id)}
                        className={`rounded-xl border p-3 text-left transition-all cursor-pointer ${
                          active
                            ? 'border-[#D96846]/65 bg-[#D96846]/12'
                            : 'border-[#E5E0D8] bg-[#F7F5F1]/75 hover:border-[#E5E0D8]'
                        }`}
                      >
                        <p className="font-display text-xs font-bold text-[#2F3020]">{d.label}</p>
                        <p className="mt-0.5 font-mono text-[10px]" style={{ color: d.accent }}>
                          {d.id.toUpperCase()}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Question Types */}
              <div>
                <span className="block font-mono text-[10px] uppercase tracking-wider text-[#636553]">
                  Question Format
                </span>
                <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {QUESTION_TYPES.map((qt) => {
                    const active = questionType === qt.id;
                    return (
                      <button
                        key={qt.id}
                        type="button"
                        onClick={() => setQuestionType(qt.id)}
                        className={`rounded-xl border p-3 text-left transition-all cursor-pointer ${
                          active
                            ? 'border-[#D96846] bg-[#D96846]/20 shadow-[0_0_20px_-6px_rgba(217,104,70,0.65)]'
                            : 'border-[#E5E0D8] bg-[#F7F5F1]/75 hover:border-[#E5E0D8]'
                        }`}
                      >
                        <p className="font-display text-xs font-semibold text-[#2F3020]">
                          {qt.label}
                        </p>
                        <p className="mt-0.5 text-[10px] text-[#636553]">{qt.desc}</p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Question Count & Time Limit */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <span className="block font-mono text-[10px] uppercase tracking-wider text-[#636553]">
                    Number of Questions
                  </span>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {QUESTION_COUNTS.map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setQuestionCount(n)}
                        className={`rounded-xl border px-3.5 py-2 font-mono text-xs font-semibold cursor-pointer ${
                          questionCount === n
                            ? 'border-[#D96846] bg-[#D96846]/15 text-[#D96846]'
                            : 'border-[#E5E0D8] bg-[#F7F5F1]/75 text-[#636553]'
                        }`}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <span className="block font-mono text-[10px] uppercase tracking-wider text-[#636553]">
                    Time Limit
                  </span>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {TIME_LIMITS.map((tl) => (
                      <button
                        key={tl.minutes}
                        type="button"
                        onClick={() => setTimeLimitMinutes(tl.minutes)}
                        className={`rounded-xl border px-3 py-2 font-mono text-xs cursor-pointer ${
                          timeLimitMinutes === tl.minutes
                            ? 'border-[#D96846] bg-[#D96846]/15 text-[#D96846]'
                            : 'border-[#E5E0D8] bg-[#F7F5F1]/75 text-[#636553]'
                        }`}
                      >
                        {tl.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <NeonButton
                type="submit"
                size="lg"
                className="w-full"
                disabled={
                  generating || (sourceKind === 'pdf' && (!isAuthenticated || !selectedDocId))
                }
              >
                <Play className="h-4 w-4" />
                <span>
                  {generating
                    ? 'Generating Dynamic Quiz via Gemini...'
                    : `Enter Arena (${questionCount} Questions)`}
                </span>
              </NeonButton>
            </form>
          </GlassCard>

          {/* Past Quiz Attempts */}
          <GlassCard className="p-6 xl:col-span-4">
            <div className="flex items-center gap-2 font-mono text-xs uppercase tracking-wider text-[#D96846]">
              <Award className="h-4 w-4" />
              <span>Recent Arena Runs ({pastResults.length})</span>
            </div>
            <div className="mt-4 space-y-3">
              {pastResults.length === 0 ? (
                <p className="rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-4 text-xs text-[#636553]">
                  Complete an AI Quiz Arena run to record your mastery score, topic breakdown, and
                  explanations in Firestore.
                </p>
              ) : (
                pastResults.slice(0, 6).map((item) => (
                  <button
                    key={item.attemptId}
                    type="button"
                    onClick={() => {
                      setResult(item);
                      setShowAllAnswers(item.incorrectCount === 0);
                      setPhase('results');
                    }}
                    className="flex w-full items-center justify-between rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-3.5 text-left transition-colors hover:border-[#D96846]/50 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-display text-xs font-semibold text-[#2F3020]">
                        {item.topic}
                      </p>
                      <p className="mt-0.5 font-mono text-[10px] text-[#636553]">
                        {item.subject} · {item.difficulty}
                      </p>
                    </div>
                    <span className="shrink-0 rounded-lg border border-[#D96846]/35 bg-[#D96846]/10 px-2.5 py-1 font-mono text-xs font-bold text-[#D96846]">
                      {item.accuracy}%
                    </span>
                  </button>
                ))
              )}
            </div>
          </GlassCard>
        </div>
      )}

      {/* PHASE 2: ACTIVE QUIZ ARENA GAMEPLAY */}
      {phase === 'playing' && activeQuiz && currentQuestion && (
        <div className="mx-auto max-w-4xl space-y-5">
          {/* Arena Telemetry Bar */}
          <GlassCard className="p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <span className="rounded-full border border-[#D96846]/45 bg-[#D96846]/15 px-2.5 py-0.5 font-mono text-[10px] uppercase text-[#D96846]">
                    {activeQuiz.subject}
                  </span>
                  <span className="font-mono text-xs text-[#636553]">
                    Question {safeIndex + 1} / {activeQuiz.questions.length}
                  </span>
                </div>
                <h2 className="mt-1 font-display text-base font-bold text-[#2F3020]">
                  {activeQuiz.topic}
                </h2>
              </div>

              <div className="flex items-center gap-3">
                {/* Timer */}
                <div
                  className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 font-mono text-sm font-bold ${
                    timeLimitMinutes > 0 && secondsLeft <= 30
                      ? 'border-rose-500/40 bg-rose-500/10 text-[#B91C1C] animate-pulse'
                      : 'border-[#D96846]/40 bg-[#F7F5F1]/75 text-[#D96846]'
                  }`}
                >
                  <Clock className="h-4 w-4" />
                  <span>
                    {timeLimitMinutes > 0 ? formatClock(secondsLeft) : formatClock(elapsedSeconds)}
                  </span>
                </div>

                <NeonButton
                  size="sm"
                  disabled={grading}
                  onClick={() => setConfirmSubmitOpen(true)}
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>{grading ? 'Grading...' : 'Submit'}</span>
                </NeonButton>
              </div>
            </div>

            {/* Glowing Progress Bar */}
            <div className="mt-4">
              <div className="flex justify-between font-mono text-[10px] text-[#636553]">
                <span>Progress</span>
                <span>
                  {answeredCount} of {activeQuiz.questions.length} answered
                </span>
              </div>
              <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-[#FFFFFF]/85">
                <motion.div
                  initial={false}
                  animate={{
                    width: `${(answeredCount / activeQuiz.questions.length) * 100}%`,
                  }}
                  className="h-full rounded-full bg-gradient-to-r from-[#D96846] via-[#596235] to-[#D96846]"
                />
              </div>
            </div>
          </GlassCard>

          {/* One Question At A Time Stage */}
          <AnimatePresence mode="wait">
            <motion.div
              key={currentQuestion.id}
              initial={{ opacity: 0, x: 18 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -18 }}
              transition={{ duration: 0.25 }}
            >
              <GlassCard elevated className="p-6 sm:p-8">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-md border border-[#D96846]/35 bg-[#D96846]/10 px-2.5 py-0.5 font-mono text-[10px] uppercase text-[#D96846]">
                      {currentQuestion.type}
                    </span>
                    <span className="rounded-md border border-[#E5E0D8] bg-[#F7F5F1]/75 px-2.5 py-0.5 font-mono text-[10px] text-[#636553]">
                      {currentQuestion.subtopic}
                    </span>
                    {currentQuestion.sourcePage && (
                      <span className="inline-flex items-center gap-1 rounded-md border border-[#D96846]/35 bg-[#D96846]/10 px-2.5 py-0.5 font-mono text-[10px] text-[#D96846]">
                        <FileCheck2 className="h-3 w-3" />
                        <span>PDF Page {currentQuestion.sourcePage}</span>
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setMarkedForReview((prev) => ({
                          ...prev,
                          [currentQuestion.id]: !prev[currentQuestion.id],
                        }))
                      }
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1 font-mono text-[11px] transition-colors cursor-pointer ${
                        markedForReview[currentQuestion.id]
                          ? 'border-[#D96846]/45 bg-[#D96846]/12 text-[#B94A2A]'
                          : 'border-[#E5E0D8] bg-[#F7F5F1]/75 text-[#636553] hover:border-[#D96846]/45 hover:text-[#B94A2A]'
                      }`}
                    >
                      <Flag className="h-3.5 w-3.5" />
                      <span>
                        {markedForReview[currentQuestion.id]
                          ? 'Marked for Review'
                          : 'Mark for Review'}
                      </span>
                    </button>

                    {currentQuestion.hint && (
                      <button
                        type="button"
                        onClick={() => setShowHint((h) => !h)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E0D8] bg-[#F7F5F1]/75 px-3 py-1 font-mono text-[11px] text-[#D96846] hover:border-[#D96846]/50 cursor-pointer"
                      >
                        <Lightbulb className="h-3.5 w-3.5" />
                        <span>{showHint ? 'Hide Hint' : 'Reveal Hint'}</span>
                      </button>
                    )}
                  </div>
                </div>

                {showHint && currentQuestion.hint && (
                  <div className="mt-4 rounded-xl border border-[#D96846]/35 bg-[#D96846]/8 p-3.5 text-xs text-[#2F3020]">
                    <strong className="text-[#D96846]">Hint:</strong> {currentQuestion.hint}
                  </div>
                )}

                <div className="mt-5 text-base leading-relaxed text-[#2F3020]">
                  <RichMessageContent content={currentQuestion.prompt} />
                </div>

                {/* Answer Controls by Question Type */}
                <div className="mt-6">
                  {currentQuestion.options && currentQuestion.options.length > 0 ? (
                    <div className="grid grid-cols-1 gap-3">
                      {currentQuestion.options.map((opt, optIdx) => {
                        const selected = answers[currentQuestion.id] === opt;
                        const keycap = String.fromCharCode(65 + optIdx);
                        return (
                          <motion.button
                            key={`${currentQuestion.id}-opt-${optIdx}`}
                            type="button"
                            whileHover={{ scale: 1.01 }}
                            whileTap={{ scale: 0.99 }}
                            onClick={() =>
                              setAnswers((prev) => ({ ...prev, [currentQuestion.id]: opt }))
                            }
                            className={`flex items-center gap-3.5 rounded-2xl border p-4 text-left transition-all cursor-pointer ${
                              selected
                                ? 'border-[#D96846] bg-[#D96846]/8 shadow-xs'
                                : 'border-[#E5E0D8] bg-[#F7F5F1]/75 hover:border-[#D96846]/50'
                            }`}
                          >
                            <span
                              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg font-mono text-xs font-bold ${
                                selected
                                  ? 'bg-[#D96846] text-white'
                                  : 'border border-[#E5E0D8] bg-[#FFFFFF]/85 text-[#636553]'
                              }`}
                            >
                              {keycap}
                            </span>
                            <span className="text-sm text-[#2F3020]">{opt}</span>
                          </motion.button>
                        );
                      })}
                    </div>
                  ) : currentQuestion.type === 'fill-blank' ? (
                    <input
                      type="text"
                      value={answers[currentQuestion.id] ?? ''}
                      onChange={(e) =>
                        setAnswers((prev) => ({
                          ...prev,
                          [currentQuestion.id]: e.target.value,
                        }))
                      }
                      placeholder="Type the exact missing term or expression..."
                      className="w-full rounded-2xl border border-[#D96846]/45 bg-[#F7F5F1]/75 px-4 py-3.5 text-sm text-[#2F3020] placeholder:text-[#636553]/55 focus:border-[#D96846] focus:outline-none"
                    />
                  ) : (
                    <textarea
                      rows={4}
                      value={answers[currentQuestion.id] ?? ''}
                      onChange={(e) =>
                        setAnswers((prev) => ({
                          ...prev,
                          [currentQuestion.id]: e.target.value,
                        }))
                      }
                      placeholder="Write your explanation or reasoning clearly..."
                      className="w-full rounded-2xl border border-[#D96846]/45 bg-[#F7F5F1]/75 px-4 py-3.5 text-sm text-[#2F3020] placeholder:text-[#636553]/55 focus:border-[#D96846] focus:outline-none"
                    />
                  )}
                </div>

                {/* Question Navigation Strip */}
                <div className="mt-7 flex flex-wrap items-center justify-between gap-4 border-t border-[#E5E0D8] pt-5">
                  <NeonButton
                    variant="secondary"
                    size="sm"
                    disabled={safeIndex === 0}
                    onClick={() => {
                      setShowHint(false);
                      setCurrentIndex((i) => stepCardIndex(i, 'prev', activeQuiz.questions.length));
                    }}
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    <span>Previous</span>
                  </NeonButton>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {activeQuiz.questions.map((q, idx) => {
                      const isAns = (answers[q.id] ?? '').trim().length > 0;
                      const isCur = idx === safeIndex;
                      const isReview = Boolean(markedForReview[q.id]);
                      return (
                        <button
                          key={q.id}
                          type="button"
                          onClick={() => {
                            setShowHint(false);
                            setCurrentIndex(idx);
                          }}
                          className={`relative h-8 w-8 rounded-lg font-mono text-xs font-semibold transition-all cursor-pointer ${
                            isCur
                              ? 'border-2 border-[#D96846] bg-[#D96846]/20 text-[#2F3020]'
                              : isReview
                                ? 'border border-[#D96846]/45 bg-[#D96846]/12 text-[#B94A2A]'
                                : isAns
                                  ? 'border border-[#D96846]/55 bg-[#D96846]/20 text-[#D96846]'
                                  : 'border border-[#E5E0D8] bg-[#F7F5F1]/75 text-[#636553]'
                          }`}
                        >
                          {idx + 1}
                        </button>
                      );
                    })}
                  </div>

                  {safeIndex < activeQuiz.questions.length - 1 ? (
                    <NeonButton
                      size="sm"
                      onClick={() => {
                        setShowHint(false);
                        setCurrentIndex((i) => stepCardIndex(i, 'next', activeQuiz.questions.length));
                      }}
                    >
                      <span>Next</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </NeonButton>
                  ) : (
                    <NeonButton
                      size="sm"
                      disabled={grading}
                      onClick={() => setConfirmSubmitOpen(true)}
                    >
                      <Send className="h-3.5 w-3.5" />
                      <span>Finish & Grade</span>
                    </NeonButton>
                  )}
                </div>
              </GlassCard>
            </motion.div>
          </AnimatePresence>

          {/* Submit Confirmation Modal */}
          <AnimatePresence>
            {confirmSubmitOpen && (
              <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
                <div
                  onClick={() => setConfirmSubmitOpen(false)}
                  className="fixed inset-0 bg-black/75 backdrop-blur-sm"
                />
                <motion.div
                  initial={{ opacity: 0, scale: 0.96 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.96 }}
                  className="glass-panel-elevated relative z-10 w-full max-w-md rounded-2xl p-6"
                >
                  <div className="flex items-center gap-2.5 text-[#D96846]">
                    <ShieldAlert className="h-5 w-5" />
                    <h3 className="font-display text-lg font-bold text-[#2F3020]">
                      Submit Quiz for AI Evaluation?
                    </h3>
                  </div>
                  <p className="mt-2 text-sm text-[#636553]">
                    You have answered{' '}
                    <strong className="text-[#2F3020]">
                      {answeredCount} of {activeQuiz.questions.length}
                    </strong>{' '}
                    questions in {formatClock(elapsedSeconds)}
                    {reviewCount > 0 ? ` (${reviewCount} marked for review)` : ''}. Gemini will
                    evaluate your responses and generate topic-wise mastery feedback.
                  </p>
                  <div className="mt-6 flex justify-end gap-3">
                    <NeonButton variant="secondary" onClick={() => setConfirmSubmitOpen(false)}>
                      Review Answers
                    </NeonButton>
                    <NeonButton disabled={grading} onClick={() => void handleSubmitQuiz()}>
                      {grading ? 'Evaluating...' : 'Confirm & Submit'}
                    </NeonButton>
                  </div>
                </motion.div>
              </div>
            )}
          </AnimatePresence>
        </div>
      )}

      {/* PHASE 3: ANIMATED PERFORMANCE REPORT */}
      {phase === 'results' && result && (
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          className="space-y-6"
        >
          <GlassCard elevated className="p-6 sm:p-8">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E5E0D8] pb-5">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full border border-[#D96846]/40 bg-[#D96846]/10 px-3 py-0.5 font-mono text-[10px] uppercase text-[#D96846]">
                    Arena Report · {result.difficulty}
                  </span>
                  <span className="rounded-full border border-[#E5E0D8] bg-[#F7F5F1]/75 px-3 py-0.5 font-mono text-[10px] text-[#636553]">
                    {savedToFirestore ? 'Saved to Cloud Firestore' : 'Saved Locally'}
                  </span>
                </div>
                <h1 className="mt-2 font-display text-2xl font-bold text-[#2F3020] sm:text-3xl">
                  {result.topic} — Performance Report
                </h1>
              </div>

              <div className="flex flex-wrap gap-2.5">
                <NeonButton
                  variant="secondary"
                  size="sm"
                  onClick={() => onSelectSection('ai-tutor', result.topic)}
                >
                  <Sparkles className="h-3.5 w-3.5 text-[#D96846]" />
                  <span>Review with AI Tutor</span>
                </NeonButton>
                <NeonButton size="sm" onClick={() => setPhase('setup')}>
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>New Arena Run</span>
                </NeonButton>
              </div>
            </div>

            {/* 5 Score & Timing Metrics */}
            <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-5">
              <div className="rounded-2xl border border-[#D96846]/35 bg-[#F7F5F1]/75 p-4">
                <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase text-[#636553]">
                  <Trophy className="h-3.5 w-3.5 text-[#D96846]" />
                  <span>Total Score</span>
                </div>
                <p className="mt-2 font-display text-2xl font-bold text-[#2F3020]">
                  {result.totalScore} / {result.maxScore}
                </p>
              </div>

              <div className="rounded-2xl border border-[#D96846]/35 bg-[#F7F5F1]/75 p-4">
                <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase text-[#636553]">
                  <Target className="h-3.5 w-3.5 text-[#D96846]" />
                  <span>Accuracy</span>
                </div>
                <p className="mt-2 font-display text-2xl font-bold text-[#D96846]">
                  {result.accuracy}%
                </p>
              </div>

              <div className="rounded-2xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-4">
                <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase text-[#636553]">
                  <CheckCircle2 className="h-3.5 w-3.5 text-[#596235]" />
                  <span>Correct</span>
                </div>
                <p className="mt-2 font-display text-2xl font-bold text-[#596235]">
                  {result.correctCount}
                </p>
              </div>

              <div className="rounded-2xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-4">
                <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase text-[#636553]">
                  <XCircle className="h-3.5 w-3.5 text-[#B91C1C]" />
                  <span>Incorrect</span>
                </div>
                <p className="mt-2 font-display text-2xl font-bold text-[#B91C1C]">
                  {result.incorrectCount}
                </p>
              </div>

              <div className="rounded-2xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-4">
                <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase text-[#636553]">
                  <Clock className="h-3.5 w-3.5 text-[#D96846]" />
                  <span>Time Taken</span>
                </div>
                <p className="mt-2 font-display text-2xl font-bold text-[#2F3020]">
                  {formatClock(result.timeTakenSeconds)}
                </p>
              </div>
            </div>

            {/* Topic-Wise Mastery Chart & Breakdown */}
            <div className="mt-7 grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="rounded-2xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-5 lg:col-span-7">
                <div className="flex items-center gap-2 font-mono text-xs uppercase tracking-wider text-[#D96846]">
                  <Flame className="h-4 w-4" />
                  <span>Topic-Wise Mastery</span>
                </div>
                <div className="mt-4 h-56 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={result.topicMastery}
                      margin={{ top: 8, right: 8, left: -20, bottom: 0 }}
                    >
                      <CartesianGrid stroke="rgba(99,101,83,0.12)" strokeDasharray="3 3" />
                      <XAxis dataKey="topic" stroke="#636553" fontSize={11} />
                      <YAxis domain={[0, 100]} stroke="#636553" fontSize={11} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#FFFFFF',
                          borderColor: 'rgba(217,104,70,0.4)',
                          borderRadius: '12px',
                        }}
                      />
                      <Bar dataKey="accuracy" name="Mastery %" fill="#D96846" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="space-y-3 rounded-2xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-5 lg:col-span-5">
                <p className="font-mono text-xs uppercase tracking-wider text-[#D96846]">
                  Subtopic Diagnostics
                </p>
                {result.topicMastery.map((tm) => (
                  <div key={tm.topic} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-[#2F3020]">{tm.topic}</span>
                      <span className="font-mono text-[#D96846]">
                        {tm.correct}/{tm.total} ({tm.accuracy}%)
                      </span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-[#FFFFFF]/85">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-[#D96846] to-[#D96846]"
                        style={{ width: `${tm.accuracy}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Strengths, Weak Concepts & Personalized Next Steps */}
            {(result.strengths?.length ||
              result.weakConcepts?.length ||
              result.recommendations?.length) && (
              <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-3">
                <div className="rounded-2xl border border-[#596235]/35 bg-[#596235]/10 p-4">
                  <p className="font-mono text-[10px] uppercase tracking-wider text-[#596235]">
                    Strengths Confirmed
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {result.strengths && result.strengths.length > 0 ? (
                      result.strengths.map((s) => (
                        <span
                          key={s}
                          className="rounded-lg border border-[#596235]/35 bg-[#596235]/10 px-2.5 py-1 text-xs text-emerald-100"
                        >
                          {s}
                        </span>
                      ))
                    ) : (
                      <span className="text-xs text-[#636553]">Building baseline mastery</span>
                    )}
                  </div>
                </div>

                <div className="rounded-2xl border border-rose-500/40 bg-rose-500/10 p-4">
                  <p className="font-mono text-[10px] uppercase tracking-wider text-[#B91C1C]">
                    Weak Concepts to Revise
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {result.weakConcepts && result.weakConcepts.length > 0 ? (
                      result.weakConcepts.map((w) => (
                        <button
                          key={w}
                          type="button"
                          onClick={() => onSelectSection('notes', w)}
                          className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1 text-xs text-[#B91C1C] hover:border-[#D96846] cursor-pointer"
                        >
                          {w} →
                        </button>
                      ))
                    ) : (
                      <span className="text-xs text-[#596235]">Zero weak concepts flagged!</span>
                    )}
                  </div>
                </div>

                <div className="rounded-2xl border border-[#D96846]/35 bg-[#D96846]/10 p-4">
                  <p className="font-mono text-[10px] uppercase tracking-wider text-[#D96846]">
                    Recommended Next Step
                    {result.recommendedDifficulty
                      ? ` · ${result.recommendedDifficulty.toUpperCase()}`
                      : ''}
                  </p>
                  <ul className="mt-2 space-y-1 text-xs text-[#2F3020]">
                    {(result.recommendations ?? []).slice(0, 2).map((rec, i) => (
                      <li key={i}>• {rec}</li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
          </GlassCard>

          {/* Explanations for Incorrect Answers (with All toggle) */}
          <GlassCard className="p-6 sm:p-8">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <HelpCircle className="h-5 w-5 text-[#D96846]" />
                <h2 className="font-display text-xl font-bold text-[#2F3020]">
                  {showAllAnswers
                    ? 'Full Question Breakdown'
                    : `Explanations for Incorrect Answers (${result.incorrectCount})`}
                </h2>
              </div>

              <button
                type="button"
                onClick={() => setShowAllAnswers((prev) => !prev)}
                className="rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 px-3.5 py-2 font-mono text-xs text-[#D96846] hover:border-[#D96846]/50 cursor-pointer"
              >
                {showAllAnswers ? 'Show Incorrect Only' : 'Show All Questions'}
              </button>
            </div>

            <div className="mt-5 space-y-4">
              {result.questionResults
                .filter((qr) => showAllAnswers || !qr.isCorrect)
                .map((qr, idx) => (
                  <div
                    key={qr.questionId}
                    className={`rounded-2xl border p-5 ${
                      qr.isCorrect
                        ? 'border-[#596235]/35 bg-[#596235]/10'
                        : 'border-rose-500/40 bg-rose-500/10'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-xs uppercase text-[#636553]">
                        Question {idx + 1} · {qr.subtopic}
                      </span>
                      <div className="flex items-center gap-2">
                        {qr.sourcePage && (
                          <span className="rounded-md border border-[#D96846]/35 bg-[#D96846]/10 px-2 py-0.5 font-mono text-[10px] text-[#D96846]">
                            PDF Page {qr.sourcePage}
                          </span>
                        )}
                        <span
                          className={`rounded-full px-2.5 py-0.5 font-mono text-[10px] uppercase ${
                            qr.isCorrect
                              ? 'bg-[#596235]/10 text-[#596235]'
                              : 'bg-rose-500/10 text-[#B91C1C]'
                          }`}
                        >
                          {qr.isCorrect ? 'Correct' : 'Incorrect'}
                        </span>
                      </div>
                    </div>

                    <div className="mt-3 text-sm text-[#2F3020]">
                      <RichMessageContent content={qr.prompt} />
                    </div>

                    <div className="mt-4 grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
                      <div className="rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-3">
                        <p className="font-mono text-[10px] uppercase text-[#636553]">
                          Your Answer
                        </p>
                        <p className="mt-1 text-[#2F3020]">
                          {qr.userAnswer || 'No response submitted'}
                        </p>
                      </div>
                      <div className="rounded-xl border border-[#D96846]/30 bg-[#F7F5F1]/75 p-3">
                        <p className="font-mono text-[10px] uppercase text-[#D96846]">
                          Expected Answer
                        </p>
                        <p className="mt-1 text-[#2F3020]">{qr.correctAnswer}</p>
                      </div>
                    </div>

                    <div className="mt-3 rounded-xl border border-[#E5E0D8] bg-[#FFFFFF]/85 p-3.5 text-xs leading-relaxed text-[#2F3020]">
                      <p>
                        <strong className="text-[#D96846]">AI Evaluation:</strong> {qr.aiFeedback}
                      </p>
                      <p className="mt-1.5">
                        <strong className="text-[#D96846]">Explanation:</strong> {qr.explanation}
                      </p>
                    </div>
                  </div>
                ))}
            </div>
          </GlassCard>
        </motion.div>
      )}
    </div>
  );
}
