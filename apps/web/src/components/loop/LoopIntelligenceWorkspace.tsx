import type {
  AdaptivePracticeState,
  DashboardSectionId,
  DashboardTelemetry,
  FlashcardAnalyticsSummary,
  LoopEngineAdaptResponse,
  LoopEngineReEvaluateResponse,
  LoopEngineTelemetrySnapshot,
  LoopIntelligenceAnalysisResponse,
  QuizResultRecord,
  SixStageId,
  StudyNoteDocument,
  TopicMasteryTier,
} from '@looplearn/shared';
import { motion } from 'framer-motion';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Brain,
  CheckCircle2,
  Cpu,
  Dumbbell,
  FileText,
  Layers,
  RefreshCw,
  SearchCheck,
  Send,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import {
  loadAdaptivePracticeState,
  saveAdaptivePracticeState,
  tierForAccuracy,
} from '../../lib/adaptivePracticeService';
import { apiClient, ApiRequestError } from '../../lib/apiClient';
import { loadSavedNotes } from '../../lib/notesService';
import { loadQuizResults } from '../../lib/quizResultsService';
import { RichMessageContent } from '../tutor/RichMessageContent';
import { GlassCard } from '../ui/GlassCard';
import { NeonButton } from '../ui/NeonButton';
import { LOOP_NODES, LoopIntelligence3DCanvas } from './LoopIntelligence3DCanvas';

interface LoopIntelligenceWorkspaceProps {
  uid?: string;
  telemetry: DashboardTelemetry;
  onUpdateTelemetry: (updater: (prev: DashboardTelemetry) => DashboardTelemetry) => void;
  onOpenDiagnostics: () => void;
  onSelectSection?: (section: DashboardSectionId, topic?: string) => void;
}

const STAGE_DESCRIPTIONS: Record<SixStageId, { title: string; summary: string }> = {
  learn: {
    title: 'Stage 01 · LEARN — Studied Topics & Knowledge Intake',
    summary:
      'Aggregates real topics from AI Tutor sessions, uploaded/OCR PDFs, and Notes Studio documents.',
  },
  practice: {
    title: 'Stage 02 · PRACTICE — Quiz & Flashcard Active Recall',
    summary:
      'Collects graded answers from AI Quiz Arena, Adaptive Practice drills, and SM-2 Flashcard reviews.',
  },
  evaluate: {
    title: 'Stage 03 · EVALUATE — Accuracy & Improvement Telemetry',
    summary:
      'Compares earlier vs. recent performance strictly from persisted records to measure real accuracy deltas.',
  },
  identify: {
    title: 'Stage 04 · IDENTIFY WEAKNESS — Evidence-Backed Gap Detection',
    summary:
      'Isolates weak concepts backed by repeated errors, low quiz %. Again/Hard cards, and stale revision.',
  },
  adapt: {
    title: 'Stage 05 · ADAPT — Gemini Personalized Remediation',
    summary:
      'Generates simplified explanations, worked examples, targeted questions, and calibrated difficulty.',
  },
  improve: {
    title: 'Stage 06 · IMPROVE — Re-Evaluate & Update Mastery',
    summary:
      'Re-evaluates understanding after remediation and updates Firestore topic mastery and timeline.',
  },
  repeat: {
    title: 'Stage 07 · REPEAT — Continuous Closed-Loop Sync',
    summary:
      'Routes updated mastery tiers back into Quiz Arena, Flashcards, Notes Studio, and Revision Planner.',
  },
};

function tierBadgeStyle(tier: TopicMasteryTier): string {
  switch (tier) {
    case 'Mastered':
      return 'border-[#596235]/35 bg-[#596235]/10 text-[#596235]';
    case 'Strong':
      return 'border-[#D96846]/45 bg-[#D96846]/15 text-[#D96846]';
    case 'Improving':
      return 'border-[#D96846]/50 bg-[#D96846]/20 text-[#D96846]';
    case 'Needs Revision':
      return 'border-[#D96846]/45 bg-[#D96846]/12 text-[#B94A2A]';
    case 'Weak':
      return 'border-rose-500/40 bg-rose-500/10 text-[#B91C1C]';
    default:
      return 'border-[#E5E0D8] bg-[#FFFFFF]/85 text-[#636553]';
  }
}

export function LoopIntelligenceWorkspace({
  uid,
  telemetry,
  onUpdateTelemetry,
  onOpenDiagnostics,
  onSelectSection,
}: LoopIntelligenceWorkspaceProps) {
  const reducedMotion = useReducedMotion();

  const [activeStage, setActiveStage] = useState<SixStageId>('learn');
  const [quizResults, setQuizResults] = useState<QuizResultRecord[]>([]);
  const [practiceState, setPracticeState] = useState<AdaptivePracticeState | null>(null);
  const [savedNotes, setSavedNotes] = useState<StudyNoteDocument[]>([]);
  const [flashcardAnalytics, setFlashcardAnalytics] = useState<FlashcardAnalyticsSummary | null>(
    null,
  );
  const [analysis, setAnalysis] = useState<LoopIntelligenceAnalysisResponse | null>(null);
  const [analysisLoading, setAnalysisLoading] = useState(false);

  // Interactive Stage 5 & 6 adaptation + re-evaluation state
  const [selectedFocusTopic, setSelectedFocusTopic] = useState<string>('');
  const [adaptData, setAdaptData] = useState<LoopEngineAdaptResponse | null>(null);
  const [selectedQuestionIdx, setSelectedQuestionIdx] = useState<number>(0);
  const [reEvalAnswer, setReEvalAnswer] = useState<string>('');
  const [reEvalResult, setReEvalResult] = useState<LoopEngineReEvaluateResponse | null>(null);

  const [adaptLoading, setAdaptLoading] = useState(false);
  const [reEvalLoading, setReEvalLoading] = useState(false);
  const [error, setError] = useState<{ message: string; hint?: string } | null>(null);

  useEffect(() => {
    let mounted = true;
    void Promise.all([loadQuizResults(uid), loadSavedNotes(uid)]).then(
      async ([quizzes, notes]) => {
        if (!mounted) return;
        setQuizResults(quizzes);
        setSavedNotes(notes);
        const state = await loadAdaptivePracticeState(uid, telemetry, quizzes);
        if (!mounted) return;
        setPracticeState(state);
      },
    );

    if (uid) {
      setAnalysisLoading(true);
      void apiClient
        .getLoopAnalysis()
        .then((res) => {
          if (mounted) setAnalysis(res.analysis);
        })
        .catch(() => {})
        .finally(() => {
          if (mounted) setAnalysisLoading(false);
        });

      void apiClient
        .getFlashcardAnalytics()
        .then((res) => {
          if (mounted) setFlashcardAnalytics(res.analytics);
        })
        .catch(() => {});
    }
    return () => {
      mounted = false;
    };
  }, [telemetry, uid]);

  async function handleRefreshFullAnalysis(includeAiFeedback = true) {
    if (!uid) return;
    setAnalysisLoading(true);
    setError(null);
    try {
      const res = await apiClient.analyzeLoop(includeAiFeedback);
      setAnalysis(res.analysis);
    } catch (err) {
      if (err instanceof ApiRequestError) {
        setError({ message: err.message, hint: err.hint });
      } else {
        setError({ message: 'Failed to analyze Loop Intelligence data.' });
      }
    } finally {
      setAnalysisLoading(false);
    }
  }

  // Unified snapshot prioritizing real persisted Loop Analysis telemetry
  const snapshot: LoopEngineTelemetrySnapshot = useMemo(() => {
    const studiedSet = new Set<string>([
      ...(analysis?.topicMasteryMap.map((t) => t.topic) ?? []),
      ...savedNotes.map((n) => n.topic || n.documentTitle || n.title).filter(Boolean),
      ...(flashcardAnalytics?.studiedTopics ?? []),
      ...(!uid ? telemetry.subjectPerformance.map((s) => s.subject) : []),
    ]);

    const quizAnswers = quizResults.flatMap((q) =>
      q.questionResults.map((qr) => ({
        prompt: qr.prompt,
        isCorrect: qr.isCorrect,
        topic: qr.subtopic,
      })),
    );
    const practiceLogs = (practiceState?.attemptLogs ?? []).map((log) => ({
      prompt: `Adaptive drill on ${log.topic}`,
      isCorrect: log.isCorrect,
      topic: log.topic,
    }));
    const recentAnswers = [...practiceLogs, ...quizAnswers].slice(0, 12);

    const totalPracticeAnswers =
      quizAnswers.length +
      (practiceState?.attemptLogs.length ?? 0) +
      (analysis?.moduleSources.flashcardsReviewedCount ?? 0);
    const totalMistakes =
      quizAnswers.filter((a) => !a.isCorrect).length +
      (practiceState?.attemptLogs.filter((l) => !l.isCorrect).length ?? 0) +
      ((analysis?.moduleSources.flashcardRatings.again ?? 0) +
        (analysis?.moduleSources.flashcardRatings.hard ?? 0));

    const currentMastery = analysis
      ? analysis.currentMastery ?? 0
      : !uid
        ? telemetry.overallMastery
        : 0;
    const previousAccuracy = reEvalResult
      ? reEvalResult.previousAccuracy
      : analysis
        ? analysis.previousAccuracy ?? analysis.currentAccuracy ?? 0
        : telemetry.averageAccuracy;
    const newAccuracy = reEvalResult
      ? reEvalResult.newAccuracy
      : analysis
        ? analysis.currentAccuracy ?? 0
        : telemetry.averageAccuracy;
    const improvementPercentage = reEvalResult
      ? reEvalResult.improvementPercentage
      : analysis
        ? analysis.improvementPoints ?? 0
        : newAccuracy - previousAccuracy;

    const weakConcepts = analysis
      ? analysis.weaknesses.map((w) => ({
          topic: w.topic,
          mastery: w.masteryScore ?? 0,
          reason: w.reasons[0] || `Classified ${w.tier}`,
        }))
      : (practiceState?.masteryNodes ?? [])
          .filter((n) => n.mastery < 75)
          .map((n) => ({
            topic: n.topic,
            mastery: n.mastery,
            reason: n.lastErrorPattern || `${n.mistakeCount} recorded mistakes`,
          }));

    const resolvedConcepts = analysis
      ? analysis.strongestTopics.map((s) => ({
          topic: s.topic,
          mastery: s.masteryScore,
        }))
      : (practiceState?.masteryNodes ?? [])
          .filter((n) => n.mastery >= 75)
          .map((n) => ({ topic: n.topic, mastery: n.mastery }));

    return {
      studiedTopics: Array.from(studiedSet),
      totalPracticeAnswers,
      totalMistakes,
      currentMastery,
      previousAccuracy,
      newAccuracy,
      improvementPercentage,
      weakConcepts,
      resolvedConcepts,
      recentAnswers,
    };
  }, [analysis, flashcardAnalytics, practiceState, quizResults, reEvalResult, savedNotes, telemetry, uid]);

  useEffect(() => {
    if (!selectedFocusTopic) {
      setSelectedFocusTopic(
        snapshot.weakConcepts[0]?.topic ?? snapshot.studiedTopics[0] ?? 'Core Foundations',
      );
    }
  }, [selectedFocusTopic, snapshot.studiedTopics, snapshot.weakConcepts]);

  async function handleRunAdaptation(topicOverride?: string) {
    const focus = topicOverride ?? selectedFocusTopic;
    setAdaptLoading(true);
    setError(null);
    setActiveStage('adapt');

    try {
      const response = await apiClient.runLoopAdaptation({
        snapshot,
        focusTopic: focus,
      });

      setAdaptData(response);
      setSelectedQuestionIdx(0);
      setReEvalAnswer('');
      setReEvalResult(null);

      if (response.personalizedRecommendations.length > 0) {
        onUpdateTelemetry((prev) => ({
          ...prev,
          aiRecommendation: {
            headline: `Loop Engine Focus: ${response.targetTopic}`,
            detail: response.personalizedRecommendations[0],
            focusTopic: response.targetTopic,
          },
        }));
      }
    } catch (err) {
      if (err instanceof ApiRequestError) {
        setError({ message: err.message, hint: err.hint });
      } else {
        setError({ message: 'Failed to run Loop Intelligence adaptation.' });
      }
    } finally {
      setAdaptLoading(false);
    }
  }

  async function handleSubmitReEvaluation(event: FormEvent) {
    event.preventDefault();
    const targetQ = adaptData?.targetedPracticeQuestions[selectedQuestionIdx];
    if (!targetQ || !reEvalAnswer.trim() || reEvalLoading) return;

    setReEvalLoading(true);
    setError(null);

    try {
      const currentTopicMastery =
        snapshot.weakConcepts.find((w) => w.topic === targetQ.topic)?.mastery ??
        snapshot.currentMastery;

      const evalRes = await apiClient.reEvaluateLoop({
        question: targetQ,
        studentAnswer: reEvalAnswer.trim(),
        previousAccuracy: snapshot.newAccuracy,
        currentMastery: currentTopicMastery,
      });

      setReEvalResult(evalRes);
      setActiveStage('improve');

      if (practiceState) {
        const existing = practiceState.masteryNodes.find((n) => n.topic === evalRes.topic);
        const updatedNode = {
          topic: evalRes.topic,
          subject: existing?.subject ?? snapshot.studiedTopics[0] ?? 'Core Studies',
          mastery: evalRes.masteryAfter,
          tier: tierForAccuracy(evalRes.masteryAfter),
          attemptsCount: (existing?.attemptsCount ?? 0) + 1,
          mistakeCount: (existing?.mistakeCount ?? 0) + (evalRes.isCorrect ? 0 : 1),
          lastErrorPattern: evalRes.isCorrect ? existing?.lastErrorPattern : evalRes.feedback,
        };

        const nextState: AdaptivePracticeState = {
          ...practiceState,
          masteryNodes: [
            updatedNode,
            ...practiceState.masteryNodes.filter((n) => n.topic !== evalRes.topic),
          ],
          attemptLogs: [
            {
              id: `loop-${Date.now()}`,
              topic: evalRes.topic,
              tier: tierForAccuracy(evalRes.masteryAfter),
              isCorrect: evalRes.isCorrect,
              accuracyAfter: evalRes.masteryAfter,
              timestamp: new Date().toISOString(),
            },
            ...practiceState.attemptLogs,
          ].slice(0, 30),
          updatedAt: new Date().toISOString(),
        };
        setPracticeState(nextState);
        void saveAdaptivePracticeState(uid, nextState);
      }

      if (uid) {
        void apiClient.getLoopAnalysis().then((res) => setAnalysis(res.analysis)).catch(() => {});
      }

      onUpdateTelemetry((prev) => ({
        ...prev,
        averageAccuracy: evalRes.newAccuracy,
        overallMastery: Math.max(
          0,
          Math.min(100, Math.round((prev.overallMastery * 2 + evalRes.masteryAfter) / 3)),
        ),
        conceptsMastered: evalRes.conceptResolved
          ? prev.conceptsMastered + 1
          : prev.conceptsMastered,
        weakConcepts: prev.weakConcepts.map((wc) =>
          wc.topic === evalRes.topic ? { ...wc, mastery: evalRes.masteryAfter } : wc,
        ),
        recentActivities: [
          {
            id: `loop-improve-${Date.now()}`,
            type: 'tutor',
            title: `Loop Intelligence Re-Evaluation · ${evalRes.topic}`,
            deltaLabel: `${evalRes.improvementPercentage >= 0 ? '+' : ''}${evalRes.improvementPercentage}% accuracy`,
            timestamp: 'Just now',
          },
          ...prev.recentActivities,
        ],
      }));
    } catch (err) {
      if (err instanceof ApiRequestError) {
        setError({ message: err.message, hint: err.hint });
      } else {
        setError({ message: 'Failed to re-evaluate performance.' });
      }
    } finally {
      setReEvalLoading(false);
    }
  }

  const stageMeta = STAGE_DESCRIPTIONS[activeStage];
  const insufficientLabel = uid && analysis && !analysis.hasSufficientHistory;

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

      {/* TOP HEADER + REAL CLOSED-LOOP TELEMETRY METRICS */}
      <GlassCard elevated className="p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#D96846]/50 bg-gradient-to-br from-[#D96846]/35 to-[#D96846]/35 text-[#D96846] shadow-[0_0_24px_-4px_rgba(217,104,70,0.6)]">
              <Cpu className="h-5 w-5" />
            </div>
            <div>
              <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#D96846]">
                Step 5 · Closed-Loop Learning Intelligence
              </span>
              <h1 className="font-display text-2xl font-bold text-[#2F3020]">
                Loop Intelligence Engine
              </h1>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {uid && (
              <NeonButton
                variant="secondary"
                disabled={analysisLoading}
                onClick={() => void handleRefreshFullAnalysis(true)}
              >
                <RefreshCw className={`h-4 w-4 ${analysisLoading ? 'animate-spin' : ''}`} />
                <span>{analysisLoading ? 'Analyzing...' : 'Generate AI Learning Report'}</span>
              </NeonButton>
            )}
            <NeonButton disabled={adaptLoading} onClick={() => void handleRunAdaptation()}>
              <Sparkles className="h-4 w-4" />
              <span>{adaptLoading ? 'Adapting...' : 'Run Stage 05 Adaptation'}</span>
            </NeonButton>
          </div>
        </div>

        {/* 6 Live Metrics (honest Insufficient Data when no history exists) */}
        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <div className="rounded-2xl border border-[#D96846]/35 bg-[#F7F5F1]/75 p-3.5">
            <p className="font-mono text-[10px] uppercase text-[#636553]">Current Mastery</p>
            <p className="mt-1.5 font-display text-2xl font-bold text-[#D96846]">
              {insufficientLabel ? '—' : `${snapshot.currentMastery}%`}
            </p>
          </div>
          <div className="rounded-2xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-3.5">
            <p className="font-mono text-[10px] uppercase text-[#636553]">Previous Accuracy</p>
            <p className="mt-1.5 font-display text-2xl font-bold text-[#2F3020]">
              {analysis && analysis.previousAccuracy === null
                ? '—'
                : `${snapshot.previousAccuracy}%`}
            </p>
          </div>
          <div className="rounded-2xl border border-[#D96846]/35 bg-[#F7F5F1]/75 p-3.5">
            <p className="font-mono text-[10px] uppercase text-[#636553]">Current Accuracy</p>
            <p className="mt-1.5 font-display text-2xl font-bold text-[#2F3020]">
              {analysis && analysis.currentAccuracy === null ? '—' : `${snapshot.newAccuracy}%`}
            </p>
          </div>
          <div className="rounded-2xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-3.5">
            <p className="font-mono text-[10px] uppercase text-[#636553]">Improvement</p>
            <p
              className={`mt-1.5 font-display text-2xl font-bold ${
                snapshot.improvementPercentage >= 0 ? 'text-[#596235]' : 'text-[#B94A2A]'
              }`}
            >
              {analysis && analysis.improvementPoints === null
                ? '—'
                : snapshot.improvementPercentage >= 0
                  ? `+${snapshot.improvementPercentage} pts`
                  : `${snapshot.improvementPercentage} pts`}
            </p>
          </div>
          <div className="rounded-2xl border border-[#D96846]/45 bg-[#F7F5F1]/75 p-3.5">
            <p className="font-mono text-[10px] uppercase text-[#636553]">Weak Concepts</p>
            <p className="mt-1.5 font-display text-2xl font-bold text-[#B94A2A]">
              {snapshot.weakConcepts.length}
            </p>
          </div>
          <div className="rounded-2xl border border-[#596235]/35 bg-[#F7F5F1]/75 p-3.5">
            <p className="font-mono text-[10px] uppercase text-[#636553]">Strong / Mastered</p>
            <p className="mt-1.5 font-display text-2xl font-bold text-[#596235]">
              {snapshot.resolvedConcepts.length}
            </p>
          </div>
        </div>

        {/* 6 Connected Module Evidence Strip */}
        {analysis && (
          <div className="mt-4 grid grid-cols-2 gap-2 border-t border-[#E5E0D8] pt-4 sm:grid-cols-3 lg:grid-cols-6">
            {[
              { label: 'AI Tutor Qs', val: analysis.moduleSources.tutorQuestionsCount },
              { label: 'PDF Documents', val: analysis.moduleSources.documentsCount },
              { label: 'Study Notes', val: analysis.moduleSources.notesCount },
              { label: 'Quizzes Taken', val: analysis.moduleSources.quizzesCompleted },
              { label: 'Flashcard Reviews', val: analysis.moduleSources.flashcardsReviewedCount },
              {
                label: 'Revision Tasks',
                val: `${analysis.moduleSources.revisionCompletedCount}/${
                  analysis.moduleSources.revisionCompletedCount +
                  analysis.moduleSources.revisionPendingCount
                }`,
              },
            ].map((item) => (
              <div
                key={item.label}
                className="flex items-center justify-between rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 px-3 py-2 text-[11px]"
              >
                <span className="text-[#636553]">{item.label}</span>
                <span className="font-mono font-semibold text-[#D96846]">{item.val}</span>
              </div>
            ))}
          </div>
        )}
      </GlassCard>

      {insufficientLabel && (
        <div className="rounded-2xl border border-[#D96846]/40 bg-[#D96846]/12 p-4 text-xs text-[#2F3020]">
          <strong className="text-[#D96846]">Insufficient Learning History:</strong>{' '}
          {analysis.insufficientDataReason}
        </div>
      )}

      {/* 3D 7-STAGE CLOSED-LOOP VISUALIZATION + LIVE STAGE INSPECTOR */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <GlassCard elevated className="flex flex-col justify-between p-4 sm:p-5 xl:col-span-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-[11px] uppercase tracking-wider text-[#D96846]">
              LEARN → PRACTICE → EVALUATE → IDENTIFY WEAKNESS → ADAPT → IMPROVE → REPEAT
            </span>
          </div>

          <div className="relative my-3 h-[370px] w-full sm:h-[410px]">
            <LoopIntelligence3DCanvas
              activeStage={activeStage}
              masteryPercent={snapshot.currentMastery}
              reducedMotion={reducedMotion}
              onSelectStage={setActiveStage}
            />
          </div>

          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4 lg:grid-cols-7">
            {LOOP_NODES.map((node) => {
              const active = node.id === activeStage;
              return (
                <button
                  key={node.id}
                  type="button"
                  onClick={() => setActiveStage(node.id)}
                  className={`rounded-xl border px-1.5 py-2 text-center font-mono text-[9px] font-bold transition-all cursor-pointer ${
                    active
                      ? 'border-[#D96846] bg-[#D96846]/15 text-[#D96846]'
                      : 'border-[#E5E0D8] bg-[#F7F5F1]/75 text-[#636553] hover:border-[#D96846]/50'
                  }`}
                >
                  {node.step} {node.label}
                </button>
              );
            })}
          </div>
        </GlassCard>

        {/* RIGHT: Interactive Selected Stage Details + Stage 5/6 Remediation Loop */}
        <GlassCard className="flex flex-col justify-between p-6 xl:col-span-6">
          <div>
            <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#D96846]">
              Selected Stage Telemetry
            </span>
            <h2 className="mt-1.5 font-display text-xl font-bold text-[#2F3020]">
              {stageMeta.title}
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-[#636553]">{stageMeta.summary}</p>

            <motion.div
              key={activeStage}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              className="mt-5 space-y-4"
            >
              {activeStage === 'learn' && (
                <div className="space-y-3">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#D96846]">
                    <BookOpen className="h-4 w-4" />
                    <span>Studied Topics Across All Modules ({snapshot.studiedTopics.length})</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {snapshot.studiedTopics.length === 0 ? (
                      <p className="text-xs text-[#636553]">
                        No topics recorded yet. Upload a PDF, generate Notes, or ask AI Tutor to begin.
                      </p>
                    ) : (
                      snapshot.studiedTopics.map((t) => (
                        <span
                          key={t}
                          className="rounded-full border border-[#D96846]/35 bg-[#D96846]/10 px-3 py-1 text-xs text-[#2F3020]"
                        >
                          {t}
                        </span>
                      ))
                    )}
                  </div>
                </div>
              )}

              {activeStage === 'practice' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="inline-flex items-center gap-2 font-semibold text-[#596235]">
                      <Dumbbell className="h-4 w-4" />
                      Collected Quiz & Flashcard Evidence
                    </span>
                    <span className="font-mono text-[#636553]">
                      {snapshot.totalPracticeAnswers} checks · {snapshot.totalMistakes} misses
                    </span>
                  </div>
                  <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
                    {snapshot.recentAnswers.length === 0 ? (
                      <p className="rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-3 text-xs text-[#636553]">
                        Complete a Quiz Arena attempt or Flashcard review session to log answers.
                      </p>
                    ) : (
                      snapshot.recentAnswers.map((ans, idx) => (
                        <div
                          key={idx}
                          className="flex items-center justify-between gap-2 rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 px-3 py-2 text-xs"
                        >
                          <span className="truncate text-[#2F3020]">
                            [{ans.topic}] {ans.prompt}
                          </span>
                          <span
                            className={`shrink-0 font-mono text-[10px] ${
                              ans.isCorrect ? 'text-[#596235]' : 'text-[#B91C1C]'
                            }`}
                          >
                            {ans.isCorrect ? 'Correct' : 'Missed'}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}

              {activeStage === 'evaluate' && (
                <div className="space-y-4">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#D96846]">
                    <TrendingUp className="h-4 w-4" />
                    <span>Previous vs. Current Accuracy & Mastery</span>
                  </div>
                  <div className="h-48 rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-3">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={[
                          { phase: 'Previous Accuracy', value: snapshot.previousAccuracy },
                          { phase: 'Current Accuracy', value: snapshot.newAccuracy },
                          { phase: 'Overall Mastery', value: snapshot.currentMastery },
                        ]}
                      >
                        <CartesianGrid stroke="rgba(99,101,83,0.12)" strokeDasharray="3 3" />
                        <XAxis dataKey="phase" stroke="#636553" fontSize={10} />
                        <YAxis domain={[0, 100]} stroke="#636553" fontSize={10} />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: '#FFFFFF',
                            borderColor: 'rgba(217,104,70,0.4)',
                            borderRadius: '10px',
                          }}
                        />
                        <Bar dataKey="value" fill="#D96846" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )}

              {activeStage === 'identify' && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="rounded-xl border border-[#D96846]/45 bg-[#F7F5F1]/75 p-3.5">
                    <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase text-[#B94A2A]">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      <span>Weak Concepts ({snapshot.weakConcepts.length})</span>
                    </div>
                    <div className="mt-2.5 space-y-2">
                      {snapshot.weakConcepts.length === 0 ? (
                        <p className="text-[11px] text-[#636553]">No weak concepts detected from current records.</p>
                      ) : (
                        snapshot.weakConcepts.map((wc) => (
                          <button
                            key={wc.topic}
                            type="button"
                            onClick={() => {
                              setSelectedFocusTopic(wc.topic);
                              void handleRunAdaptation(wc.topic);
                            }}
                            className="w-full rounded-lg border border-[#E5E0D8] bg-[#FFFFFF]/85 p-2 text-left text-xs hover:border-[#D96846] cursor-pointer"
                          >
                            <div className="flex justify-between font-semibold text-[#2F3020]">
                              <span>{wc.topic}</span>
                              <span className="text-[#B94A2A]">{wc.mastery}%</span>
                            </div>
                            <p className="mt-0.5 text-[10px] text-[#636553]">{wc.reason}</p>
                          </button>
                        ))
                      )}
                    </div>
                  </div>

                  <div className="rounded-xl border border-[#596235]/35 bg-[#F7F5F1]/75 p-3.5">
                    <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase text-[#596235]">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>Strong / Mastered ({snapshot.resolvedConcepts.length})</span>
                    </div>
                    <div className="mt-2.5 space-y-2">
                      {snapshot.resolvedConcepts.length === 0 ? (
                        <p className="text-[11px] text-[#636553]">
                          Reach &gt;= 72% verified mastery on a topic to unlock strong classification.
                        </p>
                      ) : (
                        snapshot.resolvedConcepts.map((rc) => (
                          <div
                            key={rc.topic}
                            className="flex items-center justify-between rounded-lg border border-[#596235]/35 bg-[#596235]/10 px-2.5 py-2 text-xs text-emerald-100"
                          >
                            <span>{rc.topic}</span>
                            <span className="font-mono">{rc.mastery}%</span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              )}

              {activeStage === 'adapt' && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={selectedFocusTopic}
                      onChange={(e) => setSelectedFocusTopic(e.target.value)}
                      aria-label="Focus topic for Gemini adaptation"
                      className="flex-1 rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 px-3 py-2 text-xs text-[#2F3020]"
                    >
                      {Array.from(
                        new Set([
                          ...snapshot.weakConcepts.map((w) => w.topic),
                          ...snapshot.studiedTopics,
                        ]),
                      ).map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                    <NeonButton
                      size="sm"
                      disabled={adaptLoading}
                      onClick={() => void handleRunAdaptation()}
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>{adaptLoading ? 'Generating...' : 'Generate Adaptation'}</span>
                    </NeonButton>
                  </div>

                  {adaptData ? (
                    <div className="max-h-72 space-y-3 overflow-y-auto pr-1">
                      <div className="rounded-xl border border-[#D96846]/30 bg-[#F7F5F1]/75 p-3.5 text-xs">
                        <p className="font-mono text-[10px] uppercase text-[#D96846]">
                          Simplified Explanation · {adaptData.targetTopic}
                        </p>
                        <div className="mt-1.5">
                          <RichMessageContent content={adaptData.simplifiedExplanation} />
                        </div>
                      </div>
                      <div className="rounded-xl border border-[#D96846]/30 bg-[#F7F5F1]/75 p-3.5 text-xs">
                        <p className="font-mono text-[10px] uppercase text-[#D96846]">
                          Additional Examples
                        </p>
                        <ul className="mt-1.5 space-y-1.5 text-[#2F3020]">
                          {adaptData.additionalExamples.map((ex, idx) => (
                            <li key={idx}>• {ex}</li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  ) : (
                    <p className="rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-4 text-xs text-[#636553]">
                      Click <strong>Generate Adaptation</strong> to invoke Gemini using your real
                      weak concepts and verified accuracy history.
                    </p>
                  )}
                </div>
              )}

              {activeStage === 'improve' && (
                <div className="space-y-3">
                  {adaptData && adaptData.targetedPracticeQuestions.length > 0 ? (
                    <>
                      <div className="flex items-center justify-between text-xs">
                        <span className="inline-flex items-center gap-1.5 font-mono uppercase text-[#D96846]">
                          <SearchCheck className="h-3.5 w-3.5" />
                          Re-Evaluate After Adaptation
                        </span>
                        <div className="flex gap-1.5">
                          {adaptData.targetedPracticeQuestions.map((q, idx) => (
                            <button
                              key={q.id}
                              type="button"
                              onClick={() => setSelectedQuestionIdx(idx)}
                              className={`rounded-md px-2 py-0.5 font-mono text-[10px] cursor-pointer ${
                                selectedQuestionIdx === idx
                                  ? 'bg-[#D96846]/20 text-[#D96846]'
                                  : 'bg-[#FFFFFF]/85 text-[#636553]'
                              }`}
                            >
                              Q{idx + 1}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-3.5 text-xs">
                        <RichMessageContent
                          content={adaptData.targetedPracticeQuestions[selectedQuestionIdx].prompt}
                        />
                      </div>

                      <form onSubmit={handleSubmitReEvaluation} className="space-y-2.5">
                        <textarea
                          rows={3}
                          required
                          value={reEvalAnswer}
                          onChange={(e) => setReEvalAnswer(e.target.value)}
                          placeholder="Answer the targeted question to measure mastery improvement..."
                          className="w-full rounded-xl border border-[#D96846]/45 bg-[#F7F5F1]/75 p-3 text-xs text-[#2F3020] focus:border-[#D96846] focus:outline-none"
                        />
                        <NeonButton type="submit" size="sm" disabled={reEvalLoading}>
                          <Send className="h-3.5 w-3.5" />
                          <span>{reEvalLoading ? 'Re-Evaluating...' : 'Submit & Update Mastery'}</span>
                        </NeonButton>
                      </form>

                      {reEvalResult && (
                        <div className="rounded-xl border border-[#D96846]/40 bg-[#D96846]/10 p-3.5 text-xs">
                          <p className="font-semibold text-[#2F3020]">
                            {reEvalResult.isCorrect ? 'Improved!' : 'Keep Refining'} ·{' '}
                            {reEvalResult.previousAccuracy}% →{' '}
                            <strong className="text-[#D96846]">{reEvalResult.newAccuracy}%</strong>
                          </p>
                          <p className="mt-1 text-[#2F3020]">{reEvalResult.feedback}</p>
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-4 text-xs text-[#636553]">
                      <p>Run Stage 05 (ADAPT) to generate targeted practice questions, then submit your response here.</p>
                      <NeonButton size="sm" className="mt-3" onClick={() => void handleRunAdaptation()}>
                        <span>Run Stage 05 Adaptation</span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </NeonButton>
                    </div>
                  )}
                </div>
              )}

              {activeStage === 'repeat' && (
                <div className="space-y-3">
                  <p className="rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-3.5 text-xs text-[#2F3020]">
                    Every quiz attempt and flashcard review automatically recalculates your persistent{' '}
                    <code className="text-[#D96846]">learningAnalysis</code> profile in Firestore and updates your next recommended module actions.
                  </p>
                  {onSelectSection && (
                    <div className="flex flex-wrap gap-2">
                      <NeonButton
                        size="sm"
                        onClick={() => onSelectSection('quizzes', selectedFocusTopic)}
                      >
                        <span>Start Calibrated Quiz</span>
                      </NeonButton>
                      <NeonButton
                        size="sm"
                        variant="secondary"
                        onClick={() => onSelectSection('flashcards', selectedFocusTopic)}
                      >
                        <span>Review Spaced Flashcards</span>
                      </NeonButton>
                    </div>
                  )}
                </div>
              )}
            </motion.div>
          </div>

          {onSelectSection && activeStage !== 'repeat' && (
            <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-[#E5E0D8] pt-4">
              <span className="font-mono text-[10px] uppercase tracking-wider text-[#636553]">
                Launch Stage Activity
              </span>
              <div className="flex flex-wrap gap-2">
                {activeStage === 'learn' && (
                  <>
                    <NeonButton
                      size="sm"
                      variant="secondary"
                      onClick={() => onSelectSection('documents', selectedFocusTopic)}
                    >
                      <span>My Documents</span>
                    </NeonButton>
                    <NeonButton
                      size="sm"
                      onClick={() => onSelectSection('ai-tutor', selectedFocusTopic)}
                    >
                      <span>Open AI Tutor</span>
                    </NeonButton>
                  </>
                )}
                {activeStage === 'practice' && (
                  <>
                    <NeonButton
                      size="sm"
                      variant="secondary"
                      onClick={() => onSelectSection('flashcards', selectedFocusTopic)}
                    >
                      <span>Flashcards</span>
                    </NeonButton>
                    <NeonButton
                      size="sm"
                      onClick={() => onSelectSection('practice', selectedFocusTopic)}
                    >
                      <span>Practice Arena</span>
                    </NeonButton>
                  </>
                )}
                {activeStage === 'evaluate' && (
                  <NeonButton
                    size="sm"
                    onClick={() => onSelectSection('quizzes', selectedFocusTopic)}
                  >
                    <span>Open Quiz Arena</span>
                  </NeonButton>
                )}
                {activeStage === 'identify' && (
                  <>
                    <NeonButton
                      size="sm"
                      variant="secondary"
                      onClick={() => onSelectSection('notes', selectedFocusTopic)}
                    >
                      <span>Notes Studio</span>
                    </NeonButton>
                    <NeonButton
                      size="sm"
                      onClick={() => onSelectSection('ai-tutor', selectedFocusTopic)}
                    >
                      <span>Clarify with AI Tutor</span>
                    </NeonButton>
                  </>
                )}
                {(activeStage === 'adapt' || activeStage === 'improve') && (
                  <NeonButton
                    size="sm"
                    variant="secondary"
                    onClick={() => onSelectSection('analytics', selectedFocusTopic)}
                  >
                    <span>View Full Analytics</span>
                  </NeonButton>
                )}
              </div>
            </div>
          )}
        </GlassCard>
      </div>

      {/* PANEL 1 & 2: TOPIC MASTERY MAP + WEAK CONCEPTS EVIDENCE */}
      {analysis && (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          <GlassCard className="p-6 xl:col-span-7">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-lg font-bold text-[#2F3020]">Topic Mastery Map</h2>
                <p className="text-xs text-[#636553]">
                  Classified strictly from quiz accuracy, attempts, flashcard ratings, and revision consistency.
                </p>
              </div>
              <span className="font-mono text-[10px] text-[#D96846]">
                {analysis.topicMasteryMap.length} topic(s)
              </span>
            </div>

            {analysis.topicMasteryMap.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {(
                  [
                    'Mastered',
                    'Strong',
                    'Improving',
                    'Needs Revision',
                    'Weak',
                    'Insufficient Data',
                  ] as TopicMasteryTier[]
                )
                  .map((tier) => ({
                    tier,
                    count: analysis.topicMasteryMap.filter((t) => t.tier === tier).length,
                  }))
                  .filter((item) => item.count > 0)
                  .map((item) => (
                    <span
                      key={item.tier}
                      className={`rounded-full border px-2 py-0.5 font-mono text-[10px] ${tierBadgeStyle(item.tier)}`}
                    >
                      {item.tier}: {item.count}
                    </span>
                  ))}
              </div>
            )}

            <div className="mt-4 max-h-80 space-y-2.5 overflow-y-auto pr-1">
              {analysis.topicMasteryMap.length === 0 ? (
                <p className="rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-4 text-xs text-[#636553]">
                  No topic activity tracked yet.
                </p>
              ) : (
                analysis.topicMasteryMap.map((t) => (
                  <div
                    key={t.topicKey}
                    className="rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-3.5 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-semibold text-[#2F3020]">{t.topic}</span>
                        <span className="ml-2 font-mono text-[10px] text-[#636553]">{t.subject}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span
                          className={`rounded-full border px-2 py-0.5 font-mono text-[10px] ${tierBadgeStyle(t.tier)}`}
                        >
                          {t.tier}
                        </span>
                        <span className="font-mono text-xs font-semibold text-[#2F3020]">
                          {t.masteryScore !== null ? `${t.masteryScore}%` : '—'}
                        </span>
                      </div>
                    </div>
                    {t.masteryScore !== null && (
                      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[#FFFFFF]/85">
                        <div
                          style={{ width: `${t.masteryScore}%` }}
                          className="h-full rounded-full bg-gradient-to-r from-[#D96846] via-[#596235] to-[#D96846]"
                        />
                      </div>
                    )}
                    <p className="mt-2 font-mono text-[10px] text-[#636553]">{t.evidenceSummary}</p>
                    {t.classificationReason && (
                      <p className="mt-1 text-[11px] text-[#2F3020]">{t.classificationReason}</p>
                    )}
                  </div>
                ))
              )}
            </div>
          </GlassCard>

          {/* WEAK CONCEPTS PANEL */}
          <GlassCard className="p-6 xl:col-span-5">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-[#B94A2A]" />
              <h2 className="font-display text-lg font-bold text-[#2F3020]">Weak Concepts Panel</h2>
            </div>
            <p className="mt-1 text-xs text-[#636553]">
              Flagged from repeated wrong answers, low quiz %, Again/Hard cards, and overdue revision.
            </p>

            <div className="mt-4 max-h-80 space-y-2.5 overflow-y-auto pr-1">
              {analysis.weaknesses.length === 0 ? (
                <p className="rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-4 text-xs text-[#636553]">
                  {analysis.hasSufficientHistory
                    ? 'No weak concepts detected from your recent assessments.'
                    : 'Waiting for >= 2 graded quiz or flashcard reviews before flagging weaknesses.'}
                </p>
              ) : (
                analysis.weaknesses.map((w) => (
                  <div
                    key={w.topic}
                    className="rounded-xl border border-[#D96846]/45 bg-[#F7F5F1]/75 p-3.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#2F3020]">{w.topic}</span>
                      <span className="font-mono text-[10px] text-[#B94A2A]">
                        {w.tier} · {w.masteryScore ?? '—'}%
                      </span>
                    </div>
                    <ul className="mt-2 space-y-1 text-[11px] text-[#2F3020]">
                      {w.reasons.map((r, i) => (
                        <li key={i}>• {r}</li>
                      ))}
                    </ul>
                  </div>
                ))
              )}
            </div>
          </GlassCard>
        </div>
      )}

      {/* PANEL 3 & 4: PERSONALIZED AI LEARNING REPORT + RECOMMENDED NEXT ACTIONS */}
      {analysis && (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          <GlassCard elevated className="p-6 xl:col-span-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Brain className="h-5 w-5 text-[#D96846]" />
                <h2 className="font-display text-lg font-bold text-[#2F3020]">
                  Personalized AI Learning Report
                </h2>
              </div>
              <button
                type="button"
                disabled={analysisLoading}
                onClick={() => void handleRefreshFullAnalysis(true)}
                className="rounded-lg border border-[#D96846]/40 bg-[#D96846]/10 px-2.5 py-1 font-mono text-[10px] text-[#D96846] hover:bg-[#D96846]/20 cursor-pointer"
              >
                {analysisLoading ? 'Generating...' : 'Refresh via Gemini'}
              </button>
            </div>

            {analysis.aiFeedback ? (
              <div className="mt-4 space-y-3 text-xs">
                {analysis.aiFeedback.generatedWithGemini === false && (
                  <div className="rounded-xl border border-[#D96846]/40 bg-[#D96846]/10 px-3 py-2 text-[11px] text-[#B94A2A]">
                    Gemini AI was temporarily unavailable — showing deterministic evidence-based summary.
                  </div>
                )}
                <p className="rounded-xl border border-[#D96846]/30 bg-[#D96846]/10 p-3 text-white">
                  {analysis.aiFeedback.summaryNarrative}
                </p>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="rounded-xl border border-[#596235]/35 bg-[#F7F5F1]/75 p-3">
                    <p className="font-mono text-[10px] uppercase text-[#596235]">Doing Well</p>
                    <ul className="mt-1.5 space-y-1 text-[#2F3020]">
                      {analysis.aiFeedback.whatDoingWell.map((item, i) => (
                        <li key={i}>• {item}</li>
                      ))}
                    </ul>
                  </div>
                  <div className="rounded-xl border border-[#D96846]/45 bg-[#F7F5F1]/75 p-3">
                    <p className="font-mono text-[10px] uppercase text-[#B94A2A]">Needs Attention</p>
                    <ul className="mt-1.5 space-y-1 text-[#2F3020]">
                      {analysis.aiFeedback.conceptsNeedingAttention.map((item, i) => (
                        <li key={i}>• {item}</li>
                      ))}
                    </ul>
                  </div>
                </div>
                <p className="rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-3 text-[#636553]">
                  <strong className="text-[#D96846]">Root Diagnostic:</strong>{' '}
                  {analysis.aiFeedback.whyStruggling}
                </p>
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 px-3 py-2 font-mono text-[10px]">
                  <span className="text-[#636553]">Recommended Practice Difficulty:</span>
                  <span className="uppercase text-[#D96846]">
                    {analysis.aiFeedback.recommendedPracticeDifficulty}
                  </span>
                </div>
              </div>
            ) : (
              <div className="mt-4 rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-4 text-xs text-[#636553]">
                Click <strong>Refresh via Gemini</strong> above to generate an evidence-grounded AI report from your live Firestore activity.
              </div>
            )}
          </GlassCard>

          <GlassCard className="p-6 xl:col-span-6">
            <div className="flex items-center gap-2">
              <Layers className="h-5 w-5 text-[#D96846]" />
              <h2 className="font-display text-lg font-bold text-[#2F3020]">
                Recommended Next Actions
              </h2>
            </div>
            <p className="mt-1 text-xs text-[#636553]">
              Connected directly to AI Tutor, Notes Studio, Quiz Arena, Flashcards, and Revision Planner.
            </p>

            <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {analysis.recommendations.map((rec) => (
                <button
                  key={rec.id}
                  type="button"
                  onClick={() => onSelectSection?.(rec.module, rec.topic)}
                  className="flex flex-col justify-between rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-3.5 text-left transition-colors hover:border-[#D96846]/55 cursor-pointer"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[10px] uppercase text-[#D96846]">
                        {rec.module}
                      </span>
                      {rec.difficulty && (
                        <span className="rounded-full border border-[#D96846]/45 bg-[#D96846]/15 px-2 py-0.5 font-mono text-[9px] uppercase text-[#D96846]">
                          {rec.difficulty}
                        </span>
                      )}
                    </div>
                    <p className="mt-1.5 font-semibold text-xs text-[#2F3020]">{rec.title}</p>
                    <p className="mt-1 text-[11px] leading-relaxed text-[#636553]">{rec.reason}</p>
                  </div>
                  <span className="mt-2.5 inline-flex items-center gap-1 font-mono text-[10px] text-[#D96846]">
                    <span>Open Module</span>
                    <ArrowRight className="h-3 w-3" />
                  </span>
                </button>
              ))}
            </div>
          </GlassCard>
        </div>
      )}

      {/* PANEL 5: LEARNING IMPROVEMENT TIMELINE + TOPIC PROGRESS SUMMARY */}
      {analysis && (
        <GlassCard className="p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-lg font-bold text-[#2F3020]">
                Learning Improvement Timeline
              </h2>
              <p className="text-xs text-[#636553]">
                Persisted accuracy & mastery trajectory across quizzes, flashcard reviews, and recalculations.
              </p>
            </div>
            <div className="flex flex-wrap gap-2 font-mono text-[10px]">
              <span className="rounded-full border border-[#596235]/35 bg-[#596235]/10 px-2.5 py-1 text-[#596235]">
                Strongest: {analysis.strongestTopics[0]?.topic ?? 'Pending'}
              </span>
              <span className="rounded-full border border-[#D96846]/30 bg-[#D96846]/10 px-2.5 py-1 text-[#D96846]">
                Recently Improved: {analysis.recentlyImprovedConcepts[0]?.topic ?? 'None yet'}
              </span>
              <span className="rounded-full border border-[#D96846]/35 bg-[#D96846]/10 px-2.5 py-1 text-[#B94A2A]">
                Declined: {analysis.decliningTopics?.[0]?.topic ?? 'None'}
              </span>
            </div>
          </div>

          <div className="mt-4 h-56 rounded-2xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-3">
            {analysis.timeline.some((p) => p.overallMastery !== null || p.currentAccuracy !== null) ? (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={analysis.timeline}>
                  <CartesianGrid stroke="rgba(99,101,83,0.12)" strokeDasharray="3 3" />
                  <XAxis dataKey="label" stroke="#636553" fontSize={10} />
                  <YAxis domain={[0, 100]} stroke="#636553" fontSize={10} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      borderColor: 'rgba(217,104,70,0.4)',
                      borderRadius: '10px',
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="overallMastery"
                    name="Mastery %"
                    stroke="#D96846"
                    fill="#D96846"
                    fillOpacity={0.18}
                  />
                  <Area
                    type="monotone"
                    dataKey="currentAccuracy"
                    name="Accuracy %"
                    stroke="#D96846"
                    fill="#D96846"
                    fillOpacity={0.16}
                  />
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex h-full items-center justify-center text-xs text-[#636553]">
                <FileText className="mr-2 h-4 w-4 text-[#D96846]" />
                Complete quizzes or flashcard reviews to plot your real Firestore improvement timeline.
              </div>
            )}
          </div>
        </GlassCard>
      )}
    </div>
  );
}
