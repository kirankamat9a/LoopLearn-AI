import type {
  AdaptivePracticeQuestion,
  AdaptivePracticeState,
  AdaptiveTierId,
  DashboardTelemetry,
  QuizResultRecord,
  SubmitAdaptiveStepResponse,
} from '@looplearn/shared';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Cpu,
  Flame,
  Lightbulb,
  Play,
  Send,
  Sparkles,
  Swords,
  TrendingUp,
  XCircle,
} from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  loadAdaptivePracticeState,
  saveAdaptivePracticeState,
  tierForAccuracy,
  tierLabel,
} from '../../lib/adaptivePracticeService';
import { apiClient, ApiRequestError } from '../../lib/apiClient';
import { loadQuizResults } from '../../lib/quizResultsService';
import { RichMessageContent } from '../tutor/RichMessageContent';
import { GlassCard } from '../ui/GlassCard';
import { NeonButton } from '../ui/NeonButton';

interface AdaptivePracticeWorkspaceProps {
  uid?: string;
  focusTopic: string | null;
  telemetry: DashboardTelemetry;
  onUpdateTelemetry: (updater: (prev: DashboardTelemetry) => DashboardTelemetry) => void;
  onOpenDiagnostics: () => void;
}

const TIER_BANDS: Array<{
  id: AdaptiveTierId;
  range: string;
  title: string;
  desc: string;
  color: string;
}> = [
  {
    id: 'beginner',
    range: '< 40%',
    title: 'Beginner',
    desc: 'Simpler explanations & core scaffolding',
    color: '#D96846',
  },
  {
    id: 'intermediate',
    range: '40–69%',
    title: 'Foundational / Int.',
    desc: 'Bridging concepts to problem solving',
    color: '#596235',
  },
  {
    id: 'advanced',
    range: '70–89%',
    title: 'Advanced',
    desc: 'Multi-step application challenges',
    color: '#D96846',
  },
  {
    id: 'expert',
    range: '90%+',
    title: 'Expert',
    desc: 'Deep conceptual edge-case synthesis',
    color: '#D96846',
  },
];

export function AdaptivePracticeWorkspace({
  uid,
  focusTopic,
  telemetry,
  onUpdateTelemetry,
  onOpenDiagnostics,
}: AdaptivePracticeWorkspaceProps) {
  const [quizResults, setQuizResults] = useState<QuizResultRecord[]>([]);
  const [practiceState, setPracticeState] = useState<AdaptivePracticeState | null>(null);
  const [selectedTopic, setSelectedTopic] = useState<string>(
    focusTopic || telemetry.weakConcepts[0]?.topic || '',
  );
  const [customTopic, setCustomTopic] = useState<string>('');

  // Active session state
  const [diagnosticReason, setDiagnosticReason] = useState<string | null>(null);
  const [currentQuestion, setCurrentQuestion] = useState<AdaptivePracticeQuestion | null>(null);
  const [studentAnswer, setStudentAnswer] = useState<string>('');
  const [showHint, setShowHint] = useState<boolean>(false);
  const [lastFeedback, setLastFeedback] = useState<SubmitAdaptiveStepResponse | null>(null);
  const [answeredHistory, setAnsweredHistory] = useState<
    Array<{ prompt: string; isCorrect: boolean; tier: AdaptiveTierId }>
  >([]);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<{ message: string; hint?: string } | null>(null);

  useEffect(() => {
    if (focusTopic) {
      setSelectedTopic(focusTopic);
    }
  }, [focusTopic]);

  useEffect(() => {
    let mounted = true;
    void loadQuizResults(uid).then(async (quizzes) => {
      if (!mounted) return;
      setQuizResults(quizzes);
      const state = await loadAdaptivePracticeState(uid, telemetry, quizzes);
      if (!mounted) return;
      setPracticeState(state);
      if (!focusTopic && state.masteryNodes.length > 0) {
        // Default to the lowest-mastery topic so adaptive remediation starts where impact is highest
        const weakest = [...state.masteryNodes].sort((a, b) => a.mastery - b.mastery)[0];
        if (weakest) setSelectedTopic(weakest.topic);
      }
    });
    return () => {
      mounted = false;
    };
  }, [focusTopic, telemetry, uid]);

  const activeNode = useMemo(() => {
    return (
      practiceState?.masteryNodes.find((n) => n.topic === selectedTopic) ?? {
        topic: selectedTopic,
        subject: telemetry.subjectPerformance[0]?.subject ?? 'Core Studies',
        mastery: telemetry.overallMastery,
        tier: tierForAccuracy(telemetry.overallMastery),
        attemptsCount: 0,
        mistakeCount: 0,
      }
    );
  }, [practiceState?.masteryNodes, selectedTopic, telemetry.overallMastery, telemetry.subjectPerformance]);

  const performanceContext = useMemo(() => {
    const recentQuizScores = quizResults.slice(0, 5).map((q) => q.accuracy);
    const incorrectExamples = quizResults
      .flatMap((q) => q.questionResults)
      .filter((qr) => !qr.isCorrect)
      .slice(0, 4)
      .map((qr) => ({
        prompt: qr.prompt,
        mistake: qr.aiFeedback || qr.explanation,
      }));

    const repeatedMistakes =
      practiceState?.repeatedMistakesByTopic[selectedTopic] ??
      (activeNode.lastErrorPattern ? [activeNode.lastErrorPattern] : []);

    const previousDifficulties = (practiceState?.attemptLogs ?? [])
      .filter((l) => l.topic === selectedTopic)
      .slice(-5)
      .map((l) => l.tier);

    return {
      subject: activeNode.subject,
      topic: selectedTopic,
      historicalAccuracy: activeNode.mastery,
      recentQuizScores,
      repeatedMistakes,
      incorrectExamples,
      previousDifficulties,
    };
  }, [activeNode, practiceState, quizResults, selectedTopic]);

  async function handleStartSession(targetTopic?: string) {
    const topicToRun = (targetTopic ?? selectedTopic).trim();
    if (!topicToRun) return;

    if (targetTopic) {
      setSelectedTopic(targetTopic);
    }

    setLoading(true);
    setError(null);
    setLastFeedback(null);
    setStudentAnswer('');
    setShowHint(false);

    try {
      const res = await apiClient.startAdaptivePractice({
        performance: {
          ...performanceContext,
          topic: topicToRun,
        },
      });

      setDiagnosticReason(res.diagnosticReason);
      setCurrentQuestion(res.question);
    } catch (err) {
      if (err instanceof ApiRequestError) {
        setError({ message: err.message, hint: err.hint });
      } else {
        setError({ message: 'Unable to start adaptive practice session.' });
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleSubmitStep(event: FormEvent) {
    event.preventDefault();
    if (!currentQuestion || !studentAnswer.trim() || loading) return;

    setLoading(true);
    setError(null);

    try {
      const response = await apiClient.submitAdaptiveStep({
        performance: performanceContext,
        currentQuestion,
        studentAnswer: studentAnswer.trim(),
        answeredHistory,
      });

      setAnsweredHistory((prev) => [
        ...prev,
        {
          prompt: currentQuestion.prompt,
          isCorrect: response.isCorrect,
          tier: currentQuestion.tier,
        },
      ]);
      setLastFeedback(response);
      setCurrentQuestion(response.nextQuestion);
      setStudentAnswer('');
      setShowHint(false);

      // Update Visual Mastery Map & persist to Firestore
      if (practiceState) {
        const existingNode = practiceState.masteryNodes.find(
          (n) => n.topic === selectedTopic,
        );
        const updatedNode = {
          topic: selectedTopic,
          subject: activeNode.subject,
          mastery: response.masteryAfter,
          tier: response.nextTier,
          attemptsCount: (existingNode?.attemptsCount ?? 0) + 1,
          mistakeCount:
            (existingNode?.mistakeCount ?? 0) + (response.isCorrect ? 0 : 1),
          lastErrorPattern:
            response.detectedRepeatedMistake ??
            (!response.isCorrect ? response.mistakeExplanation : existingNode?.lastErrorPattern),
        };

        const otherNodes = practiceState.masteryNodes.filter(
          (n) => n.topic !== selectedTopic,
        );
        const existingMistakes =
          practiceState.repeatedMistakesByTopic[selectedTopic] ?? [];
        const updatedMistakes = response.detectedRepeatedMistake
          ? Array.from(
              new Set([response.detectedRepeatedMistake, ...existingMistakes]),
            ).slice(0, 6)
          : existingMistakes;

        const nextState: AdaptivePracticeState = {
          masteryNodes: [updatedNode, ...otherNodes],
          repeatedMistakesByTopic: {
            ...practiceState.repeatedMistakesByTopic,
            [selectedTopic]: updatedMistakes,
          },
          attemptLogs: [
            {
              id: `ap-${Date.now()}`,
              topic: selectedTopic,
              tier: currentQuestion.tier,
              isCorrect: response.isCorrect,
              accuracyAfter: response.masteryAfter,
              timestamp: new Date().toISOString(),
            },
            ...practiceState.attemptLogs,
          ].slice(0, 30),
          updatedAt: new Date().toISOString(),
        };

        setPracticeState(nextState);
        void saveAdaptivePracticeState(uid, nextState);
      }

      onUpdateTelemetry((prev) => ({
        ...prev,
        overallMastery: Math.max(
          0,
          Math.min(
            100,
            Math.round((prev.overallMastery * 3 + response.masteryAfter) / 4),
          ),
        ),
        conceptsMastered:
          response.masteryAfter >= 85 && response.masteryBefore < 85
            ? prev.conceptsMastered + 1
            : prev.conceptsMastered,
        weakConcepts: prev.weakConcepts.map((wc) =>
          wc.topic === selectedTopic ? { ...wc, mastery: response.masteryAfter } : wc,
        ),
        recentActivities: [
          {
            id: `prac-${Date.now()}`,
            type: 'tutor',
            title: `Adaptive Practice (${response.nextTierLabel}) · ${selectedTopic}`,
            deltaLabel: `${response.masteryDelta >= 0 ? '+' : ''}${response.masteryDelta}% mastery`,
            timestamp: 'Just now',
          },
          ...prev.recentActivities,
        ],
      }));
    } catch (err) {
      if (err instanceof ApiRequestError) {
        setError({ message: err.message, hint: err.hint });
      } else {
        setError({ message: 'Failed to evaluate adaptive practice response.' });
      }
    } finally {
      setLoading(false);
    }
  }

  const activeTier = activeNode.tier;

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

      {/* HEADER + 4-TIER ADAPTIVE ENGINE INDICATOR */}
      <GlassCard elevated className="p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#D96846]/50 bg-gradient-to-br from-[#D96846]/35 to-[#D96846]/35 text-[#D96846]">
              <Swords className="h-5 w-5" />
            </div>
            <div>
              <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#D96846]">
                Performance-Driven Closed Loop
              </span>
              <h1 className="font-display text-2xl font-bold text-[#2F3020]">
                Adaptive Practice Arena
              </h1>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 px-3 py-1.5 font-mono text-[#636553]">
              Target: <strong className="text-[#2F3020]">{selectedTopic}</strong>
            </span>
            <span className="rounded-xl border border-[#D96846]/40 bg-[#D96846]/10 px-3 py-1.5 font-mono text-[#D96846]">
              Accuracy: <strong>{activeNode.mastery}%</strong>
            </span>
          </div>
        </div>

        {/* 4 Adaptive Engine Bands */}
        <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {TIER_BANDS.map((band) => {
            const isCurrent = band.id === activeTier;
            return (
              <div
                key={band.id}
                className={`rounded-2xl border p-3.5 transition-all ${
                  isCurrent
                    ? 'border-[#D96846]/65 bg-[#F7F5F1]/75 shadow-[0_0_24px_-8px_rgba(217,104,70,0.65)]'
                    : 'border-[#E5E0D8] bg-[#F7F5F1]/75 opacity-70'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-bold" style={{ color: band.color }}>
                    {band.range}
                  </span>
                  {isCurrent && (
                    <span className="rounded-full bg-[#D96846]/15 px-2 py-0.5 font-mono text-[9px] uppercase text-[#D96846]">
                      Active Tier
                    </span>
                  )}
                </div>
                <p className="mt-1.5 font-display text-sm font-semibold text-[#2F3020]">
                  {band.title}
                </p>
                <p className="mt-0.5 text-[11px] text-[#636553]">{band.desc}</p>
              </div>
            );
          })}
        </div>
      </GlassCard>

      {/* MAIN GRID: VISUAL MASTERY MAP (LEFT) + LIVE ADAPTIVE SESSION (RIGHT) */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* VISUAL MASTERY MAP */}
        <div className="space-y-5 xl:col-span-5">
          <GlassCard className="p-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Cpu className="h-4 w-4 text-[#D96846]" />
                <h2 className="font-display text-lg font-bold text-[#2F3020]">
                  Visual Mastery Map
                </h2>
              </div>
              <span className="font-mono text-[10px] text-[#636553]">
                Click a node to adapt
              </span>
            </div>

            {/* Interactive Topic Mastery Nodes */}
            <div className="mt-4 space-y-2.5">
              {(practiceState?.masteryNodes ?? []).map((node) => {
                const isSelected = node.topic === selectedTopic;
                return (
                  <button
                    key={node.topic}
                    type="button"
                    onClick={() => {
                      setSelectedTopic(node.topic);
                      setCurrentQuestion(null);
                      setLastFeedback(null);
                    }}
                    className={`w-full rounded-2xl border p-3.5 text-left transition-all cursor-pointer ${
                      isSelected
                        ? 'border-[#D96846] bg-[#D96846]/10'
                        : 'border-[#E5E0D8] bg-[#F7F5F1]/75 hover:border-[#D96846]/50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-display text-sm font-semibold text-[#2F3020]">
                        {node.topic}
                      </span>
                      <span className="font-mono text-xs font-bold text-[#D96846]">
                        {node.mastery}%
                      </span>
                    </div>

                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[#FFFFFF]/85">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-[#D96846] via-[#596235] to-[#D96846]"
                        style={{ width: `${node.mastery}%` }}
                      />
                    </div>

                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono text-[#636553]">
                      <span>{tierLabel(node.tier)}</span>
                      {node.mistakeCount > 0 && (
                        <span className="inline-flex items-center gap-1 text-[#B94A2A]">
                          <AlertTriangle className="h-3 w-3" />
                          {node.mistakeCount} mistakes
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Custom Topic Input */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!customTopic.trim()) return;
                const topicName = customTopic.trim();
                setCustomTopic('');
                void handleStartSession(topicName);
              }}
              className="mt-4 flex gap-2 border-t border-[#E5E0D8] pt-4"
            >
              <input
                type="text"
                value={customTopic}
                onChange={(e) => setCustomTopic(e.target.value)}
                placeholder="Practice another topic..."
                className="flex-1 rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 px-3 py-2 text-xs text-[#2F3020] focus:border-[#D96846] focus:outline-none"
              />
              <NeonButton type="submit" size="sm" variant="secondary">
                Target
              </NeonButton>
            </form>
          </GlassCard>

          {/* Recharts Mastery Map Visualization */}
          <GlassCard className="p-5">
            <div className="flex items-center gap-2 font-mono text-xs uppercase tracking-wider text-[#D96846]">
              <TrendingUp className="h-4 w-4" />
              <span>Topic Mastery Distribution</span>
            </div>
            <div className="mt-4 h-52 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={(practiceState?.masteryNodes ?? []).slice(0, 5)}
                  margin={{ top: 8, right: 8, left: -24, bottom: 0 }}
                >
                  <CartesianGrid stroke="rgba(99,101,83,0.12)" strokeDasharray="3 3" />
                  <XAxis dataKey="topic" stroke="#636553" fontSize={10} />
                  <YAxis domain={[0, 100]} stroke="#636553" fontSize={10} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      borderColor: 'rgba(217,104,70,0.4)',
                      borderRadius: '12px',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="mastery" name="Mastery %" fill="#D96846" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </GlassCard>
        </div>

        {/* LIVE ADAPTIVE PRACTICE ENGINE */}
        <div className="space-y-5 xl:col-span-7">
          {/* Performance Signals Analyzed */}
          <GlassCard className="p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-mono text-[10px] uppercase tracking-wider text-[#D96846]">
                  Analyzed Performance Signals for {selectedTopic}
                </p>
                <p className="mt-1 text-xs text-[#636553]">
                  Quiz history ({performanceContext.recentQuizScores.length} recent scores) ·{' '}
                  {performanceContext.repeatedMistakes.length} tracked error patterns ·{' '}
                  {activeNode.attemptsCount} historical attempts
                </p>
              </div>

              <NeonButton
                size="sm"
                disabled={loading}
                onClick={() => void handleStartSession()}
              >
                <Play className="h-3.5 w-3.5" />
                <span>
                  {loading
                    ? 'Calibrating...'
                    : currentQuestion
                      ? 'Restart Session'
                      : 'Start Adaptive Practice'}
                </span>
              </NeonButton>
            </div>
          </GlassCard>

          {/* Last Evaluation & Mistake Explanation Feedback */}
          <AnimatePresence>
            {lastFeedback && (
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
              >
                <GlassCard
                  className={`border p-5 ${
                    lastFeedback.isCorrect
                      ? 'border-[#596235]/35 bg-[#596235]/10'
                      : 'border-[#D96846]/45 bg-[#D96846]/12'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {lastFeedback.isCorrect ? (
                        <CheckCircle2 className="h-5 w-5 text-[#596235]" />
                      ) : (
                        <XCircle className="h-5 w-5 text-[#B94A2A]" />
                      )}
                      <span className="font-display text-base font-bold text-[#2F3020]">
                        {lastFeedback.isCorrect ? 'Concept Verified!' : 'Misconception Detected'}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 font-mono text-xs">
                      <span className="text-[#636553]">
                        Mastery: {lastFeedback.masteryBefore}% →{' '}
                        <strong className="text-[#D96846]">{lastFeedback.masteryAfter}%</strong>
                      </span>
                      <span className="rounded-lg border border-[#D96846]/40 bg-[#D96846]/15 px-2 py-0.5 text-[#D96846]">
                        {lastFeedback.masteryDelta >= 0
                          ? `+${lastFeedback.masteryDelta}%`
                          : `${lastFeedback.masteryDelta}%`}
                      </span>
                    </div>
                  </div>

                  {lastFeedback.tierShifted && (
                    <div className="mt-3 inline-flex items-center gap-2 rounded-full border border-[#D96846]/45 bg-[#D96846]/15 px-3 py-1 font-mono text-[11px] text-[#D96846]">
                      <Flame className="h-3.5 w-3.5" />
                      <span>Difficulty Shifted → {lastFeedback.nextTierLabel}</span>
                    </div>
                  )}

                  <div className="mt-3 text-sm leading-relaxed text-[#2F3020]">
                    <RichMessageContent content={lastFeedback.mistakeExplanation} />
                  </div>

                  {lastFeedback.detectedRepeatedMistake && (
                    <p className="mt-2 font-mono text-[11px] text-[#B94A2A]">
                      Pattern Tracked: {lastFeedback.detectedRepeatedMistake}
                    </p>
                  )}
                </GlassCard>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Current Calibrated Question Card */}
          {currentQuestion ? (
            <GlassCard elevated className="p-6 sm:p-8">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="rounded-full border border-[#D96846]/40 bg-[#D96846]/10 px-3 py-0.5 font-mono text-[10px] uppercase text-[#D96846]">
                    {tierLabel(currentQuestion.tier)}
                  </span>
                  <span className="rounded-full border border-[#E5E0D8] bg-[#F7F5F1]/75 px-2.5 py-0.5 font-mono text-[10px] uppercase text-[#636553]">
                    {currentQuestion.format}
                  </span>
                </div>

                {currentQuestion.hint && (
                  <button
                    type="button"
                    onClick={() => setShowHint((h) => !h)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E0D8] bg-[#F7F5F1]/75 px-3 py-1 font-mono text-[11px] text-[#D96846] cursor-pointer"
                  >
                    <Lightbulb className="h-3.5 w-3.5" />
                    <span>{showHint ? 'Hide Hint' : 'Hint'}</span>
                  </button>
                )}
              </div>

              {diagnosticReason && !lastFeedback && (
                <div className="mt-4 rounded-xl border border-[#D96846]/35 bg-[#D96846]/10 p-3 text-xs text-[#D96846]">
                  <Sparkles className="mr-1.5 inline h-3.5 w-3.5" />
                  {diagnosticReason}
                </div>
              )}

              {showHint && currentQuestion.hint && (
                <div className="mt-3 rounded-xl border border-[#D96846]/35 bg-[#D96846]/10 p-3 text-xs text-[#2F3020]">
                  {currentQuestion.hint}
                </div>
              )}

              <div className="mt-5 text-base leading-relaxed text-[#2F3020]">
                <RichMessageContent content={currentQuestion.prompt} />
              </div>

              <form onSubmit={handleSubmitStep} className="mt-6 space-y-4">
                {currentQuestion.options && currentQuestion.options.length > 0 ? (
                  <div className="grid grid-cols-1 gap-2.5">
                    {currentQuestion.options.map((opt, idx) => {
                      const selected = studentAnswer === opt;
                      return (
                        <button
                          key={opt}
                          type="button"
                          onClick={() => setStudentAnswer(opt)}
                          className={`flex items-center gap-3 rounded-2xl border p-3.5 text-left transition-all cursor-pointer ${
                            selected
                              ? 'border-[#D96846] bg-[#D96846]/10'
                              : 'border-[#E5E0D8] bg-[#F7F5F1]/75 hover:border-[#D96846]/50'
                          }`}
                        >
                          <span
                            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg font-mono text-xs font-bold ${
                              selected
                                ? 'bg-[#D96846] text-white'
                                : 'border border-[#E5E0D8] bg-[#FFFFFF]/85 text-[#636553]'
                            }`}
                          >
                            {String.fromCharCode(65 + idx)}
                          </span>
                          <span className="text-sm text-[#2F3020]">{opt}</span>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <textarea
                    rows={4}
                    required
                    value={studentAnswer}
                    onChange={(e) => setStudentAnswer(e.target.value)}
                    placeholder="Write your reasoning here. Gemini will evaluate it, explain any mistakes, and calibrate your next question..."
                    className="w-full rounded-2xl border border-[#D96846]/45 bg-[#F7F5F1]/75 px-4 py-3 text-sm text-[#2F3020] focus:border-[#D96846] focus:outline-none"
                  />
                )}

                <div className="flex justify-end">
                  <NeonButton type="submit" disabled={loading || !studentAnswer.trim()}>
                    <Send className="h-3.5 w-3.5" />
                    <span>
                      {loading ? 'Evaluating & Adapting...' : 'Submit & Adapt Next Question'}
                    </span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </NeonButton>
                </div>
              </form>
            </GlassCard>
          ) : (
            <GlassCard className="flex min-h-[280px] flex-col items-center justify-center p-8 text-center">
              <Swords className="h-10 w-10 text-[#D96846]" />
              <h2 className="mt-4 font-display text-xl font-bold text-[#2F3020]">
                Ready to Train “{selectedTopic}”
              </h2>
              <p className="mt-2 max-w-md text-xs leading-relaxed text-[#636553]">
                Currently calibrated to <strong className="text-[#D96846]">{tierLabel(activeTier)}</strong>{' '}
                based on {activeNode.mastery}% accuracy and {activeNode.mistakeCount} recorded
                mistakes. Click Start Adaptive Practice to launch your live Gemini loop.
              </p>
              <NeonButton className="mt-6" disabled={loading} onClick={() => void handleStartSession()}>
                <Play className="h-4 w-4" />
                <span>{loading ? 'Starting...' : 'Start Adaptive Practice'}</span>
              </NeonButton>
            </GlassCard>
          )}
        </div>
      </div>
    </div>
  );
}
