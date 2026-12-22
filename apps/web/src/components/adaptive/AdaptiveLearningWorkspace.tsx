import type {
  AdaptiveCycleStageId,
  AdaptiveLearningPlanResponse,
  DashboardSectionId,
} from '@looplearn/shared';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  Compass,
  FileText,
  Layers,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Target,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { apiClient, ApiRequestError } from '../../lib/apiClient';
import { GlassCard } from '../ui/GlassCard';
import { NeonButton } from '../ui/NeonButton';
import { AdaptiveLearning3DCanvas } from './AdaptiveLearning3DCanvas';

interface AdaptiveLearningWorkspaceProps {
  uid?: string;
  onSelectSection?: (section: DashboardSectionId, topicHint?: string) => void;
}

export function AdaptiveLearningWorkspace({
  uid,
  onSelectSection,
}: AdaptiveLearningWorkspaceProps) {
  const reducedMotion = useReducedMotion();
  const [plan, setPlan] = useState<AdaptiveLearningPlanResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedStage, setSelectedStage] = useState<AdaptiveCycleStageId>('assess');

  useEffect(() => {
    if (!uid) return;
    let cancelled = false;
    setLoading(true);
    apiClient
      .getAdaptiveLearningPlan()
      .then((res) => {
        if (!cancelled) {
          setPlan(res.plan);
          setSelectedStage(res.plan.activeStage);
          setError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof ApiRequestError ? err.message : 'Unable to load Adaptive Learning Plan.',
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [uid]);

  async function handleRefreshPlan(syncRevision = false) {
    if (!uid) return;
    setSyncing(true);
    setError(null);
    try {
      const res = await apiClient.generateAdaptiveLearningPlan({
        syncRevision,
        includeAiSummary: true,
      });
      setPlan(res.plan);
      setSelectedStage(res.plan.activeStage);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Failed to refresh adaptive plan.');
    } finally {
      setSyncing(false);
    }
  }

  async function handleToggleStep(
    stepId: string,
    currentStatus: 'completed' | 'in_progress' | 'upcoming',
  ) {
    if (!uid) return;
    const nextStatus = currentStatus === 'completed' ? 'in_progress' : 'completed';
    try {
      const res = await apiClient.updateAdaptiveStepStatus(stepId, nextStatus);
      setPlan(res.plan);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Failed to update step status.');
    }
  }

  const activeStageMeta =
    plan?.cycleStages.find((s) => s.id === selectedStage) ?? plan?.cycleStages[0];

  if (!uid) {
    return (
      <GlassCard className="p-6">
        <p className="text-sm text-[#636553]">
          Sign in to generate your personalized Adaptive Learning Plan from live Firestore telemetry.
        </p>
      </GlassCard>
    );
  }

  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-[#B91C1C]">
          {error}
        </div>
      )}

      {/* HEADER + SUMMARY TELEMETRY */}
      <GlassCard elevated className="p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#D96846]/50 bg-gradient-to-br from-[#D96846]/35 to-[#D96846]/30 text-[#D96846] shadow-[0_0_24px_-4px_rgba(217,104,70,0.6)]">
              <Compass className="h-5 w-5" />
            </div>
            <div>
              <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#D96846]">
                Step 6 · Adaptive Learning Engine
              </span>
              <h1 className="font-display text-2xl font-bold text-[#2F3020]">
                Personalized Adaptive Path
              </h1>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <NeonButton
              variant="secondary"
              disabled={syncing || loading}
              onClick={() => void handleRefreshPlan(true)}
            >
              <CalendarClock className="h-4 w-4" />
              <span>{syncing ? 'Syncing...' : 'Sync Revision Schedule'}</span>
            </NeonButton>
            <NeonButton disabled={syncing || loading} onClick={() => void handleRefreshPlan(false)}>
              <RefreshCw className={`h-4 w-4 ${syncing || loading ? 'animate-spin' : ''}`} />
              <span>{syncing ? 'Personalizing...' : 'Recalculate Adaptive Plan'}</span>
            </NeonButton>
          </div>
        </div>

        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          <div className="rounded-2xl border border-[#D96846]/35 bg-[#F7F5F1]/75 p-3.5">
            <p className="font-mono text-[10px] uppercase text-[#636553]">Current Level</p>
            <p className="mt-1.5 font-display text-xl font-bold text-[#D96846]">
              {plan?.currentLevel ?? (loading ? '...' : 'Unassessed')}
            </p>
          </div>
          <div className="rounded-2xl border border-[#D96846]/35 bg-[#F7F5F1]/75 p-3.5">
            <p className="font-mono text-[10px] uppercase text-[#636553]">Recommended Difficulty</p>
            <p className="mt-1.5 font-display text-xl font-bold uppercase text-[#2F3020]">
              {plan?.overallRecommendedDifficulty ?? 'easy'}
            </p>
          </div>
          <div className="rounded-2xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-3.5">
            <p className="font-mono text-[10px] uppercase text-[#636553]">Overall Mastery</p>
            <p className="mt-1.5 font-display text-xl font-bold text-[#2F3020]">
              {plan?.overallMastery !== null && plan?.overallMastery !== undefined
                ? `${plan.overallMastery}%`
                : '—'}
            </p>
          </div>
          <div className="rounded-2xl border border-[#596235]/35 bg-[#F7F5F1]/75 p-3.5">
            <p className="font-mono text-[10px] uppercase text-[#636553]">Completed Steps</p>
            <p className="mt-1.5 font-display text-xl font-bold text-[#596235]">
              {plan?.completedTasksCount ?? 0}
            </p>
          </div>
          <div className="rounded-2xl border border-[#D96846]/40 bg-[#F7F5F1]/75 p-3.5">
            <p className="font-mono text-[10px] uppercase text-[#636553]">Pending Steps</p>
            <p className="mt-1.5 font-display text-xl font-bold text-[#B94A2A]">
              {plan?.pendingTasksCount ?? 0}
            </p>
          </div>
        </div>

        {plan && (
          <div className="mt-4 rounded-2xl border border-[#D96846]/30 bg-[#F7F5F1]/70 p-4 text-xs text-[#2F3020]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase text-[#D96846]">
                <Sparkles className="h-3.5 w-3.5" />
                {plan.generatedWithGemini ? 'Gemini Adaptive Summary' : 'Evidence-Based Summary'}
              </span>
              {!plan.generatedWithGemini && plan.fallbackReason && (
                <span className="font-mono text-[10px] text-[#B94A2A]">
                  Deterministic fallback active
                </span>
              )}
            </div>
            <p className="mt-1.5 leading-relaxed">{plan.aiSummary}</p>
          </div>
        )}
      </GlassCard>

      {plan && !plan.hasSufficientHistory && (
        <div className="rounded-2xl border border-[#D96846]/40 bg-[#D96846]/12 p-4 text-xs text-[#2F3020]">
          <strong className="text-[#D96846]">New Student Baseline:</strong>{' '}
          {plan.insufficientDataReason}
        </div>
      )}

      {/* NEXT RECOMMENDED ACTIVITY + 3D ADAPTIVE PATH */}
      {plan && (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          <GlassCard elevated className="flex flex-col justify-between p-5 xl:col-span-6">
            <div>
              <span className="font-mono text-[10px] uppercase tracking-wider text-[#D96846]">
                ASSESS → ANALYZE → PERSONALIZE → LEARN → PRACTICE → REASSESS → IMPROVE
              </span>
              <div className="relative my-3 h-[350px] w-full sm:h-[380px]">
                <AdaptiveLearning3DCanvas
                  stages={plan.cycleStages}
                  selectedStage={selectedStage}
                  masteryPercent={plan.overallMastery ?? 0}
                  reducedMotion={reducedMotion}
                  onSelectStage={setSelectedStage}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4 lg:grid-cols-7">
              {plan.cycleStages.map((st) => {
                const active = st.id === selectedStage;
                return (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => setSelectedStage(st.id)}
                    className={`rounded-xl border px-1.5 py-2 text-center font-mono text-[9px] font-bold transition-all cursor-pointer ${
                      active
                        ? 'border-[#D96846] bg-[#D96846]/15 text-[#D96846]'
                        : st.status === 'completed'
                          ? 'border-[#596235]/40 bg-[#596235]/10 text-[#596235]'
                          : 'border-[#E5E0D8] bg-[#F7F5F1]/75 text-[#636553] hover:border-[#D96846]/50'
                    }`}
                  >
                    {st.step} {st.label}
                  </button>
                );
              })}
            </div>

            {activeStageMeta && (
              <div className="mt-3 rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[10px] uppercase text-[#D96846]">
                    Stage {activeStageMeta.step}: {activeStageMeta.label}
                  </span>
                  <span className="font-mono text-[10px] uppercase text-[#636553]">
                    {activeStageMeta.status}
                  </span>
                </div>
                <p className="mt-1 text-[#2F3020]">{activeStageMeta.summary}</p>
              </div>
            )}
          </GlassCard>

          {/* NEXT RECOMMENDED ACTIVITY + DIFFICULTY ENGINE */}
          <div className="flex flex-col gap-6 xl:col-span-6">
            <GlassCard className="p-6">
              <div className="flex items-center gap-2">
                <Target className="h-5 w-5 text-[#D96846]" />
                <h2 className="font-display text-lg font-bold text-[#2F3020]">
                  Next Recommended Activity
                </h2>
              </div>

              {plan.nextRecommendedActivity ? (
                <div className="mt-4 rounded-2xl border border-[#D96846]/35 bg-[#F7F5F1]/75 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-[10px] uppercase text-[#D96846]">
                      {plan.nextRecommendedActivity.topic} · {plan.nextRecommendedActivity.subject}
                    </span>
                    <span className="rounded-full border border-[#D96846]/45 bg-[#D96846]/15 px-2.5 py-0.5 font-mono text-[10px] uppercase text-[#D96846]">
                      {plan.nextRecommendedActivity.recommendedDifficulty} ·{' '}
                      {plan.nextRecommendedActivity.estimatedMinutes} min
                    </span>
                  </div>
                  <p className="mt-2 text-sm font-semibold text-[#2F3020]">
                    {plan.nextRecommendedActivity.learningObjective}
                  </p>
                  <p className="mt-1.5 text-xs text-[#636553]">
                    {plan.nextRecommendedActivity.reason}
                  </p>
                  {plan.nextRecommendedActivity.ragDocumentTitle && (
                    <p className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-[#D96846]/30 bg-[#D96846]/10 px-2.5 py-1 font-mono text-[10px] text-[#D96846]">
                      <FileText className="h-3 w-3" />
                      <span>Linked PDF: {plan.nextRecommendedActivity.ragDocumentTitle}</span>
                    </p>
                  )}
                  {onSelectSection && (
                    <div className="mt-4 flex flex-wrap gap-2">
                      <NeonButton
                        size="sm"
                        onClick={() =>
                          onSelectSection(
                            plan.nextRecommendedActivity!.suggestedActivity,
                            plan.nextRecommendedActivity!.topic,
                          )
                        }
                      >
                        <span>{plan.nextRecommendedActivity.activityLabel}</span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </NeonButton>
                    </div>
                  )}
                </div>
              ) : (
                <p className="mt-3 text-xs text-[#636553]">
                  All current learning path steps are completed. Recalculate to generate new steps.
                </p>
              )}
            </GlassCard>

            <GlassCard className="p-6">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-[#D96846]" />
                <h2 className="font-display text-lg font-bold text-[#2F3020]">
                  Adaptive Difficulty Calibration
                </h2>
              </div>
              <p className="mt-1 text-xs text-[#636553]">
                Balances recent accuracy, attempt count, and confidence while preventing sudden jumps.
              </p>

              <div className="mt-3 max-h-56 space-y-2 overflow-y-auto pr-1">
                {plan.difficultyRecommendations.length === 0 ? (
                  <p className="rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-3 text-xs text-[#636553]">
                    Complete a quiz or flashcard session to unlock per-topic difficulty calibration.
                  </p>
                ) : (
                  plan.difficultyRecommendations.map((rec) => (
                    <div
                      key={rec.topic}
                      className="rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-3 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-[#2F3020]">{rec.topic}</span>
                        <div className="flex items-center gap-2 font-mono text-[10px]">
                          {rec.preventedSuddenJump && (
                            <span className="rounded-full border border-[#D96846]/40 bg-[#D96846]/10 px-2 py-0.5 text-[#B94A2A]">
                              Gradual Step Guard
                            </span>
                          )}
                          <span className="rounded-full border border-[#D96846]/40 bg-[#D96846]/10 px-2 py-0.5 uppercase text-[#D96846]">
                            {rec.recommendedDifficulty} ({rec.confidence} conf.)
                          </span>
                        </div>
                      </div>
                      <p className="mt-1 text-[11px] text-[#636553]">{rec.reason}</p>
                    </div>
                  ))
                )}
              </div>
            </GlassCard>
          </div>
        </div>
      )}

      {/* PERSONALIZED LEARNING PATH */}
      {plan && (
        <GlassCard className="p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Layers className="h-5 w-5 text-[#D96846]" />
              <h2 className="font-display text-lg font-bold text-[#2F3020]">
                Personalized Learning Path
              </h2>
            </div>
            <span className="font-mono text-[10px] text-[#636553]">
              {plan.learningPath.length} prioritized step(s)
            </span>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
            {plan.learningPath.map((step) => (
              <motion.div
                key={step.stepId}
                initial={reducedMotion ? false : { opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                className={`flex flex-col justify-between rounded-2xl border p-4 text-xs ${
                  step.status === 'completed'
                    ? 'border-[#596235]/35 bg-[#596235]/5'
                    : 'border-[#E5E0D8] bg-[#F7F5F1]/75'
                }`}
              >
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-[10px] uppercase text-[#D96846]">
                      Step {step.order} · {step.stage} · {step.tier}
                    </span>
                    <span className="font-mono text-[10px] uppercase text-[#D96846]">
                      {step.recommendedDifficulty} · {step.estimatedMinutes}m
                    </span>
                  </div>
                  <p className="mt-1.5 text-sm font-semibold text-[#2F3020]">
                    {step.topic}{' '}
                    <span className="font-mono text-[10px] font-normal text-[#636553]">
                      ({step.subject})
                    </span>
                  </p>
                  <p className="mt-1 text-[#2F3020]">{step.learningObjective}</p>
                  <p className="mt-1.5 text-[11px] text-[#636553]">{step.nextStep}</p>
                  {step.ragDocumentTitle && (
                    <p className="mt-2 inline-flex items-center gap-1 font-mono text-[10px] text-[#D96846]">
                      <FileText className="h-3 w-3" />
                      <span>PDF: {step.ragDocumentTitle}</span>
                    </p>
                  )}
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#E5E0D8] pt-3">
                  <button
                    type="button"
                    onClick={() => void handleToggleStep(step.stepId, step.status)}
                    className="inline-flex items-center gap-1.5 font-mono text-[10px] text-[#596235] hover:underline cursor-pointer"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>
                      {step.status === 'completed' ? 'Completed (Reopen)' : 'Mark Completed'}
                    </span>
                  </button>
                  {onSelectSection && (
                    <button
                      type="button"
                      onClick={() => onSelectSection(step.suggestedActivity, step.topic)}
                      className="inline-flex items-center gap-1 font-mono text-[10px] text-[#D96846] hover:underline cursor-pointer"
                    >
                      <span>{step.activityLabel}</span>
                      <ArrowRight className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </motion.div>
            ))}
          </div>
        </GlassCard>
      )}

      {/* WEAK TOPIC PRIORITIES & INTELLIGENT REVISION SCHEDULE */}
      {plan && (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          <GlassCard className="p-6 xl:col-span-6">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-[#B94A2A]" />
              <h2 className="font-display text-lg font-bold text-[#2F3020]">
                Weak Topic Priorities
              </h2>
            </div>
            <div className="mt-4 space-y-2.5">
              {plan.weakTopicPriorities.length === 0 ? (
                <p className="rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-4 text-xs text-[#636553]">
                  {plan.hasSufficientHistory
                    ? 'No weak concepts flagged right now.'
                    : 'No weak topics flagged yet — take a baseline quiz to assess your knowledge gaps.'}
                </p>
              ) : (
                plan.weakTopicPriorities.map((w) => (
                  <div
                    key={w.topic}
                    className="rounded-xl border border-[#D96846]/40 bg-[#F7F5F1]/75 p-3.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#2F3020]">{w.topic}</span>
                      <span className="font-mono text-[10px] text-[#B94A2A]">
                        {w.tier} · {w.masteryScore ?? '—'}%
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-[#2F3020]">{w.reasons[0]}</p>
                  </div>
                ))
              )}
            </div>
          </GlassCard>

          <GlassCard className="p-6 xl:col-span-6">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CalendarClock className="h-4 w-4 text-[#D96846]" />
                <h2 className="font-display text-lg font-bold text-[#2F3020]">
                  SM-2 & Revision Schedule
                </h2>
              </div>
              <span className="font-mono text-[10px] text-[#636553]">
                {plan.revisionSchedule.length} topic(s)
              </span>
            </div>
            <div className="mt-4 space-y-2.5">
              {plan.revisionSchedule.length === 0 ? (
                <p className="rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-4 text-xs text-[#636553]">
                  No SM-2 flashcards due or weak revision tasks pending right now.
                </p>
              ) : (
                plan.revisionSchedule.map((rev) => (
                  <div
                    key={rev.topic}
                    className="rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-3.5 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-[#2F3020]">{rev.topic}</span>
                      <span className="font-mono text-[10px] uppercase text-[#D96846]">
                        {rev.dueFlashcardsCount} due cards ·{' '}
                        {rev.alreadyScheduled ? 'Scheduled' : 'Needs Sync'}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-[#636553]">{rev.reason}</p>
                  </div>
                ))
              )}
            </div>
          </GlassCard>
        </div>
      )}

      {/* LEARNING PROGRESS TIMELINE */}
      {plan && (
        <GlassCard className="p-6">
          <h2 className="font-display text-lg font-bold text-[#2F3020]">
            Learning Progress Timeline
          </h2>
          <p className="mt-1 text-xs text-[#636553]">
            Real mastery & accuracy trajectory synchronized across quizzes and flashcard reviews.
          </p>
          <div className="mt-4 h-52 rounded-2xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-3">
            {plan.timeline.some((p) => p.overallMastery !== null || p.currentAccuracy !== null) ? (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={plan.timeline}>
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
                Complete a graded quiz or flashcard review to plot your adaptive progress timeline.
              </div>
            )}
          </div>
        </GlassCard>
      )}
    </div>
  );
}
