import type {
  AdaptivePracticeState,
  AnalyticsInsightsResponse,
  DashboardSectionId,
  DashboardTelemetry,
  FlashcardAnalyticsSummary,
  QuizResultRecord,
  RevisionPlannerState,
  StudentProfileDocument,
} from '@looplearn/shared';
import {
  AlertCircle,
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Clock,
  Flame,
  Sparkles,
  Target,
  TrendingUp,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  PolarAngleAxis,
  PolarGrid,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { loadAdaptivePracticeState } from '../../lib/adaptivePracticeService';
import { apiClient, ApiRequestError } from '../../lib/apiClient';
import { loadQuizResults } from '../../lib/quizResultsService';
import { loadRevisionPlannerState } from '../../lib/revisionPlannerService';
import { GlassCard } from '../ui/GlassCard';
import { NeonButton } from '../ui/NeonButton';

interface AnalyticsWorkspaceProps {
  uid?: string;
  profile: StudentProfileDocument | null;
  telemetry: DashboardTelemetry;
  onOpenDiagnostics: () => void;
  onSelectSection: (section: DashboardSectionId, topic?: string) => void;
}

export function AnalyticsWorkspace({
  uid,
  profile,
  telemetry,
  onOpenDiagnostics,
  onSelectSection,
}: AnalyticsWorkspaceProps) {
  const [quizResults, setQuizResults] = useState<QuizResultRecord[]>([]);
  const [practiceState, setPracticeState] = useState<AdaptivePracticeState | null>(null);
  const [revisionState, setRevisionState] = useState<RevisionPlannerState | null>(null);
  const [flashcardAnalytics, setFlashcardAnalytics] = useState<FlashcardAnalyticsSummary | null>(
    null,
  );

  const [insights, setInsights] = useState<AnalyticsInsightsResponse | null>(null);
  const [insightsLoading, setInsightsLoading] = useState(false);
  const [error, setError] = useState<{ message: string; hint?: string } | null>(null);

  useEffect(() => {
    let mounted = true;
    const budget = profile?.onboarding?.dailyStudyMinutes ?? 45;
    void loadQuizResults(uid).then(async (quizzes) => {
      const pState = await loadAdaptivePracticeState(uid, telemetry, quizzes);
      const rState = await loadRevisionPlannerState(uid, telemetry, pState, budget);
      if (!mounted) return;
      setQuizResults(quizzes);
      setPracticeState(pState);
      setRevisionState(rState);
    });
    if (uid) {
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
  }, [profile?.onboarding?.dailyStudyMinutes, telemetry, uid]);

  // Real Monthly / Chronological Improvement from actual quiz + practice logs (no fabrication!)
  const realProgressSeries = useMemo(() => {
    const quizPoints = [...quizResults]
      .reverse()
      .map((q, idx) => ({
        label: `Quiz #${idx + 1} (${new Date(q.completedAt).toLocaleDateString()})`,
        accuracy: q.accuracy,
        topic: q.topic,
      }));

    const practicePoints = [...(practiceState?.attemptLogs ?? [])]
      .reverse()
      .map((log, idx) => ({
        label: `Drill #${idx + 1}`,
        accuracy: log.accuracyAfter,
        topic: log.topic,
      }));

    return [...quizPoints, ...practicePoints];
  }, [practiceState?.attemptLogs, quizResults]);

  const revisionMetrics = useMemo(() => {
    const tasks = revisionState?.tasks ?? [];
    const completed = tasks.filter((t) => t.status === 'completed').length;
    const pending = tasks.filter((t) => t.status === 'pending').length;
    const total = completed + pending;
    const effectivenessPercent = total > 0 ? Math.round((completed / total) * 100) : 0;
    return {
      completed,
      pending,
      effectivenessPercent,
      pieData: [
        { name: 'Completed Revisions', value: completed, color: '#D96846' },
        { name: 'Pending Revisions', value: pending, color: '#D96846' },
      ],
    };
  }, [revisionState?.tasks]);

  const weakTopicNodes = useMemo(
    () =>
      (practiceState?.masteryNodes ?? [])
        .filter((n) => n.mastery < 75 || n.mistakeCount > 0)
        .sort((a, b) => a.mastery - b.mastery),
    [practiceState?.masteryNodes],
  );

  async function handleGenerateInsights() {
    setInsightsLoading(true);
    setError(null);

    try {
      const response = await apiClient.generateAnalyticsInsights({
        overallMastery: telemetry.overallMastery,
        averageAccuracy: telemetry.averageAccuracy,
        learningHours: telemetry.learningHours,
        quizzesCompleted: telemetry.quizzesCompleted,
        conceptsMastered: telemetry.conceptsMastered,
        subjectMastery: telemetry.subjectPerformance.map((s) => ({
          subject: s.subject,
          mastery: s.mastery,
          accuracy: s.accuracy,
        })),
        topicNodes: (practiceState?.masteryNodes ?? []).map((n) => ({
          topic: n.topic,
          subject: n.subject,
          mastery: n.mastery,
          mistakeCount: n.mistakeCount,
        })),
        recentQuizzes: quizResults.slice(0, 8).map((q) => ({
          topic: q.topic,
          subject: q.subject,
          accuracy: q.accuracy,
          timeTakenSeconds: q.timeTakenSeconds,
          completedAt: q.completedAt,
        })),
        revisionCompletedCount: revisionMetrics.completed,
        revisionPendingCount: revisionMetrics.pending,
        upcomingExams: revisionState?.exams ?? [],
      });

      setInsights(response);
    } catch (err) {
      if (err instanceof ApiRequestError) {
        setError({ message: err.message, hint: err.hint });
      } else {
        setError({ message: 'Failed to analyze performance with Gemini.' });
      }
    } finally {
      setInsightsLoading(false);
    }
  }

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

      {/* HEADER + REAL KPI SUMMARY */}
      <GlassCard elevated className="p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#D96846]/45 bg-[#D96846]/20 text-[#D96846]">
              <BarChart3 className="h-5 w-5" />
            </div>
            <div>
              <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#D96846]">
                Authentic Learning Intelligence
              </span>
              <h1 className="font-display text-2xl font-bold text-[#2F3020]">
                Performance Analytics
              </h1>
            </div>
          </div>

          <NeonButton
            disabled={insightsLoading}
            onClick={() => void handleGenerateInsights()}
          >
            <Sparkles className="h-4 w-4" />
            <span>
              {insightsLoading ? 'Analyzing Real Records...' : 'Generate Gemini AI Insights'}
            </span>
          </NeonButton>
        </div>

        {/* Learning Time & Core Telemetry */}
        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-2xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-4">
            <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase text-[#636553]">
              <Clock className="h-3.5 w-3.5 text-[#D96846]" />
              <span>Learning Time</span>
            </div>
            <p className="mt-2 font-display text-2xl font-bold text-[#2F3020]">
              {telemetry.learningHours} hrs
            </p>
          </div>
          <div className="rounded-2xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-4">
            <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase text-[#636553]">
              <Target className="h-3.5 w-3.5 text-[#D96846]" />
              <span>Overall Mastery</span>
            </div>
            <p className="mt-2 font-display text-2xl font-bold text-[#D96846]">
              {telemetry.overallMastery}%
            </p>
          </div>
          <div className="rounded-2xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-4">
            <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase text-[#636553]">
              <Flame className="h-3.5 w-3.5 text-[#D96846]" />
              <span>Recorded Quizzes</span>
            </div>
            <p className="mt-2 font-display text-2xl font-bold text-[#2F3020]">
              {quizResults.length}
            </p>
          </div>
          <div className="rounded-2xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-4">
            <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase text-[#636553]">
              <CheckCircle2 className="h-3.5 w-3.5 text-[#596235]" />
              <span>Revision Completion</span>
            </div>
            <p className="mt-2 font-display text-2xl font-bold text-[#596235]">
              {flashcardAnalytics && flashcardAnalytics.totalCards > 0
                ? flashcardAnalytics.dailyCompletionPercent
                : revisionMetrics.effectivenessPercent}
              %
            </p>
          </div>
        </div>

        {flashcardAnalytics && (
          <div className="mt-4 grid grid-cols-2 gap-3 rounded-2xl border border-[#D96846]/30 bg-[#F7F5F1]/75 p-4 text-xs sm:grid-cols-5">
            <div>
              <span className="font-mono text-[10px] uppercase text-[#636553]">
                Flashcards Generated
              </span>
              <p className="mt-1 font-display text-lg font-bold text-[#2F3020]">
                {flashcardAnalytics.totalCards}
              </p>
            </div>
            <div>
              <span className="font-mono text-[10px] uppercase text-[#596235]">
                Cards Mastered
              </span>
              <p className="mt-1 font-display text-lg font-bold text-[#596235]">
                {flashcardAnalytics.masteredCount}
              </p>
            </div>
            <div>
              <span className="font-mono text-[10px] uppercase text-[#B91C1C]">
                Need Practice
              </span>
              <p className="mt-1 font-display text-lg font-bold text-[#B91C1C]">
                {flashcardAnalytics.needPracticeCount}
              </p>
            </div>
            <div>
              <span className="font-mono text-[10px] uppercase text-[#D96846]">
                SM-2 Review Accuracy
              </span>
              <p className="mt-1 font-display text-lg font-bold text-[#D96846]">
                {flashcardAnalytics.reviewAccuracy}%
              </p>
            </div>
            <div>
              <span className="font-mono text-[10px] uppercase text-[#D96846]">
                Study Streak
              </span>
              <p className="mt-1 font-display text-lg font-bold text-[#2F3020]">
                {telemetry.currentStreakDays} day(s)
              </p>
            </div>
          </div>
        )}
      </GlassCard>

      {/* GEMINI AI INSIGHTS PANEL */}
      {insights && (
        <GlassCard elevated className="border-[#D96846]/45 p-6">
          <div className="flex items-center gap-2 font-mono text-xs uppercase tracking-wider text-[#D96846]">
            <Sparkles className="h-4 w-4" />
            <span>Gemini Performance Intelligence ({insights.modelUsed})</span>
          </div>
          <p className="mt-3 text-sm leading-relaxed text-[#2F3020]">
            {insights.executiveSummary}
          </p>

          <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="rounded-xl border border-[#596235]/35 bg-[#F7F5F1]/75 p-4 text-xs">
              <p className="font-mono uppercase text-[#596235]">Strengths</p>
              <ul className="mt-2 space-y-1.5 text-[#2F3020]">
                {insights.strengths.map((s, i) => (
                  <li key={i}>• {s}</li>
                ))}
              </ul>
            </div>
            <div className="rounded-xl border border-[#D96846]/45 bg-[#F7F5F1]/75 p-4 text-xs">
              <p className="font-mono uppercase text-[#B94A2A]">Critical Gaps</p>
              <ul className="mt-2 space-y-1.5 text-[#2F3020]">
                {insights.criticalGaps.map((g, i) => (
                  <li key={i}>• {g}</li>
                ))}
              </ul>
            </div>
            <div className="rounded-xl border border-[#D96846]/25 bg-[#F7F5F1]/75 p-4 text-xs">
              <p className="font-mono uppercase text-[#D96846]">Recommended Actions</p>
              <ul className="mt-2 space-y-1.5 text-[#2F3020]">
                {insights.actionableRecommendations.map((r, i) => (
                  <li key={i}>→ {r}</li>
                ))}
              </ul>
            </div>
          </div>

          <p className="mt-4 rounded-xl border border-[#E5E0D8] bg-[#FFFFFF]/85 px-4 py-2.5 text-xs text-[#D96846]">
            <strong>Exam & Readiness Note:</strong> {insights.examReadinessNote}
          </p>
        </GlassCard>
      )}

      {/* CHARTS ROW 1: SUBJECT-WISE MASTERY + TOPIC-WISE ACCURACY */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <GlassCard className="p-6 lg:col-span-6">
          <h2 className="font-display text-lg font-bold text-[#2F3020]">
            Subject-Wise Mastery
          </h2>
          <div className="mt-4 h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <RadarChart data={telemetry.subjectPerformance}>
                <PolarGrid stroke="rgba(99,101,83,0.12)" />
                <PolarAngleAxis dataKey="subject" stroke="#636553" fontSize={11} />
                <Radar
                  name="Mastery %"
                  dataKey="mastery"
                  stroke="#D96846"
                  fill="#D96846"
                  fillOpacity={0.45}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#FFFFFF',
                    borderColor: 'rgba(217,104,70,0.4)',
                    borderRadius: '12px',
                  }}
                />
              </RadarChart>
            </ResponsiveContainer>
          </div>
        </GlassCard>

        <GlassCard className="p-6 lg:col-span-6">
          <h2 className="font-display text-lg font-bold text-[#2F3020]">
            Topic-Wise Accuracy
          </h2>
          <div className="mt-4 h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={(practiceState?.masteryNodes ?? []).slice(0, 6)}
                margin={{ top: 8, right: 8, left: -20, bottom: 0 }}
              >
                <CartesianGrid stroke="rgba(99,101,83,0.12)" strokeDasharray="3 3" />
                <XAxis dataKey="topic" stroke="#636553" fontSize={10} />
                <YAxis domain={[0, 100]} stroke="#636553" fontSize={10} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#FFFFFF',
                    borderColor: 'rgba(217,104,70,0.4)',
                    borderRadius: '12px',
                  }}
                />
                <Bar dataKey="mastery" name="Accuracy %" fill="#D96846" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </GlassCard>
      </div>

      {/* CHARTS ROW 2: WEEKLY PERFORMANCE + REAL CHRONOLOGICAL / MONTHLY IMPROVEMENT */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <GlassCard className="p-6 lg:col-span-6">
          <h2 className="font-display text-lg font-bold text-[#2F3020]">
            Weekly Performance (Minutes & Accuracy)
          </h2>
          <div className="mt-4 h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={telemetry.weeklyActivity}
                margin={{ top: 8, right: 8, left: -20, bottom: 0 }}
              >
                <CartesianGrid stroke="rgba(99,101,83,0.12)" strokeDasharray="3 3" />
                <XAxis dataKey="day" stroke="#636553" fontSize={11} />
                <YAxis stroke="#636553" fontSize={11} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#FFFFFF',
                    borderColor: 'rgba(217,104,70,0.4)',
                    borderRadius: '12px',
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="minutes"
                  name="Study Minutes"
                  stroke="#D96846"
                  fill="#D96846"
                  fillOpacity={0.25}
                />
                <Area
                  type="monotone"
                  dataKey="accuracy"
                  name="Accuracy %"
                  stroke="#D96846"
                  fill="#D96846"
                  fillOpacity={0.18}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </GlassCard>

        <GlassCard className="p-6 lg:col-span-6">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-bold text-[#2F3020]">
              Monthly / Recorded Improvement Trajectory
            </h2>
            <TrendingUp className="h-4 w-4 text-[#D96846]" />
          </div>

          {realProgressSeries.length >= 2 ? (
            <div className="mt-4 h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={realProgressSeries}
                  margin={{ top: 8, right: 8, left: -20, bottom: 0 }}
                >
                  <CartesianGrid stroke="rgba(99,101,83,0.12)" strokeDasharray="3 3" />
                  <XAxis dataKey="label" stroke="#636553" fontSize={10} />
                  <YAxis domain={[0, 100]} stroke="#636553" fontSize={10} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      borderColor: 'rgba(192,76,255,0.4)',
                      borderRadius: '12px',
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="accuracy"
                    name="Recorded Accuracy %"
                    stroke="#D96846"
                    fill="#D96846"
                    fillOpacity={0.22}
                    strokeWidth={2.5}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="mt-4 flex h-64 flex-col items-center justify-center rounded-2xl border border-dashed border-[#E5E0D8] bg-[#F7F5F1]/75 p-6 text-center">
              <p className="font-display text-sm font-semibold text-[#2F3020]">
                Awaiting 2+ Recorded Assessments ({realProgressSeries.length} logged)
              </p>
              <p className="mt-1.5 max-w-sm text-xs text-[#636553]">
                LoopLearn never fabricates historical improvement curves. Complete at least 2 Quiz
                Arena runs or Adaptive Practice drills to plot your authentic progression.
              </p>
              <NeonButton
                size="sm"
                className="mt-4"
                onClick={() => onSelectSection('quizzes')}
              >
                Take a Diagnostic Quiz
              </NeonButton>
            </div>
          )}
        </GlassCard>
      </div>

      {/* ROW 3: QUIZ HISTORY + WEAK CONCEPT ANALYSIS + REVISION EFFECTIVENESS */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Quiz History */}
        <GlassCard className="p-6 lg:col-span-5">
          <h2 className="font-display text-lg font-bold text-[#2F3020]">Quiz History</h2>
          <div className="mt-4 space-y-2.5 max-h-64 overflow-y-auto pr-1">
            {quizResults.length === 0 ? (
              <p className="rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-4 text-xs text-[#636553]">
                No real quiz attempts recorded yet. Launch Quiz Center to generate your first
                assessment.
              </p>
            ) : (
              quizResults.map((q) => (
                <div
                  key={q.attemptId}
                  className="flex items-center justify-between rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-3 text-xs"
                >
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-[#2F3020]">{q.topic}</p>
                    <p className="mt-0.5 font-mono text-[10px] text-[#636553]">
                      {q.subject} · {q.correctCount}/{q.maxScore} ·{' '}
                      {new Date(q.completedAt).toLocaleDateString()}
                    </p>
                  </div>
                  <span className="shrink-0 rounded-lg border border-[#D96846]/35 bg-[#D96846]/10 px-2.5 py-1 font-mono font-bold text-[#D96846]">
                    {q.accuracy}%
                  </span>
                </div>
              ))
            )}
          </div>
        </GlassCard>

        {/* Weak Concept Analysis */}
        <GlassCard className="p-6 lg:col-span-4">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-[#B94A2A]" />
            <h2 className="font-display text-lg font-bold text-[#2F3020]">
              Weak Concept Analysis
            </h2>
          </div>
          <div className="mt-4 space-y-2.5 max-h-64 overflow-y-auto pr-1">
            {weakTopicNodes.length === 0 ? (
              <p className="rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-4 text-xs text-[#596235]">
                All tracked concepts are currently above 75% mastery with zero flagged errors.
              </p>
            ) : (
              weakTopicNodes.map((node) => (
                <div
                  key={node.topic}
                  className="rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-3 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-[#2F3020]">{node.topic}</span>
                    <span className="font-mono text-[#B94A2A]">{node.mastery}%</span>
                  </div>
                  <p className="mt-1 text-[11px] text-[#636553]">
                    {node.mistakeCount} mistakes · {node.lastErrorPattern || 'Needs spaced review'}
                  </p>
                </div>
              ))
            )}
          </div>
        </GlassCard>

        {/* Revision Effectiveness */}
        <GlassCard className="p-6 lg:col-span-3">
          <h2 className="font-display text-lg font-bold text-[#2F3020]">
            Revision Effectiveness
          </h2>
          <div className="mt-3 h-44 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={revisionMetrics.pieData}
                  dataKey="value"
                  nameKey="name"
                  innerRadius={42}
                  outerRadius={64}
                  paddingAngle={4}
                >
                  {revisionMetrics.pieData.map((entry) => (
                    <Cell key={entry.name} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#FFFFFF',
                    borderColor: 'rgba(217,104,70,0.4)',
                    borderRadius: '10px',
                    fontSize: '12px',
                  }}
                />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <p className="text-center font-mono text-xs text-[#636553]">
            <strong className="text-[#D96846]">{revisionMetrics.completed}</strong> completed /{' '}
            <strong className="text-[#D96846]">{revisionMetrics.pending}</strong> pending
          </p>
        </GlassCard>
      </div>
    </div>
  );
}
