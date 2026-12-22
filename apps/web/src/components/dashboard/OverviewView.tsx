import type {
  DashboardSectionId,
  DashboardTelemetry,
  StudentProfileDocument,
  WorkflowStageStatus,
  WorkflowStageSummary,
} from '@looplearn/shared';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  BookOpen,
  Bot,
  CalendarClock,
  CheckCircle2,
  Clock,
  Cpu,
  FileText,
  Flame,
  History,
  Layers,
  NotebookPen,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Target,
  TrendingUp,
  Trophy,
} from 'lucide-react';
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
import { useState } from 'react';
import { deriveStudentSubjects } from '../../lib/studentSubjects';
import { MasterySphereCanvas } from '../three/MasterySphereCanvas';
import { GlassCard } from '../ui/GlassCard';
import { NeonButton } from '../ui/NeonButton';
import { StatusPill } from '../ui/StatusPill';
import { SubjectPickerBar } from '../ui/SubjectPickerBar';

interface OverviewViewProps {
  studentName: string;
  studentEmail: string;
  profile: StudentProfileDocument | null;
  isAuthenticated: boolean;
  telemetry: DashboardTelemetry;
  telemetryLoading?: boolean;
  reducedMotion: boolean;
  onRefreshTelemetry?: () => void;
  onNavigateSection: (section: DashboardSectionId, focusTopic?: string) => void;
  onCompleteRevision: (revisionId: string) => void;
}

const STAGE_ICONS: Record<WorkflowStageSummary['id'], typeof FileText> = {
  documents: FileText,
  'ai-tutor': Bot,
  notes: NotebookPen,
  flashcards: Layers,
  quizzes: Trophy,
  adaptive: Cpu,
};

function statusLabel(status: WorkflowStageStatus): string {
  if (status === 'completed') return 'Completed';
  if (status === 'in_progress') return 'In Progress';
  return 'Not Started';
}

function statusPillClasses(status: WorkflowStageStatus): string {
  if (status === 'completed') {
    return 'border-[#596235]/35 bg-[#596235]/10 text-[#596235]';
  }
  if (status === 'in_progress') {
    return 'border-[#D96846]/45 bg-[#D96846]/15 text-[#D96846]';
  }
  return 'border-[#E5E0D8] bg-[#FFFFFF]/85 text-[#636553]';
}

export function OverviewView({
  studentName,
  studentEmail,
  profile,
  isAuthenticated,
  telemetry,
  telemetryLoading = false,
  reducedMotion,
  onRefreshTelemetry,
  onNavigateSection,
  onCompleteRevision,
}: OverviewViewProps) {
  const workflowStages: WorkflowStageSummary[] = telemetry.workflowStages ?? [];
  const completedStagesCount = workflowStages.filter((s) => s.status === 'completed').length;
  const hasRealMastery = Boolean(telemetry.hasMasteryData || telemetry.quizzesCompleted > 0);
  const hasWeeklyActivity = telemetry.weeklyActivity.some((d) => d.minutes > 0 || d.accuracy > 0);
  const syncedSubjects = deriveStudentSubjects(profile, telemetry);
  const [activeSubjectChip, setActiveSubjectChip] = useState<string>(syncedSubjects[0] ?? '');

  const stats = [
    {
      label: 'Learning Hours',
      value: `${telemetry.learningHours}h`,
      sub: telemetry.learningHours > 0 ? 'Recorded study sessions' : 'No study sessions yet',
      icon: Clock,
      accent: '#D96846',
    },
    {
      label: 'Average Accuracy',
      value: hasRealMastery ? `${telemetry.averageAccuracy}%` : '—',
      sub:
        telemetry.quizzesCompleted > 0
          ? `Across ${telemetry.quizzesCompleted} quiz(zes)`
          : 'No quizzes evaluated yet',
      icon: Target,
      accent: '#D96846',
    },
    {
      label: 'Quizzes Completed',
      value: String(telemetry.quizzesCompleted),
      sub: telemetry.quizzesCompleted > 0 ? 'Persisted in Firestore' : '0 quizzes completed',
      icon: CheckCircle2,
      accent: '#596235',
    },
    {
      label: 'Concepts Mastered',
      value: String(telemetry.conceptsMastered),
      sub: telemetry.conceptsMastered > 0 ? 'Verified >= 72%' : 'No mastery data yet',
      icon: Award,
      accent: '#D96846',
    },
    {
      label: 'Current Streak',
      value: `${telemetry.currentStreakDays}d`,
      sub: telemetry.currentStreakDays > 0 ? 'Active dated days' : '0 active days',
      icon: Flame,
      accent: '#D96846',
    },
  ];

  return (
    <div className="space-y-8">
      {/* 1. COMPACT WELCOME HERO + 3D LEARNING PROGRESS SPHERE */}
      <GlassCard elevated className="p-6 sm:p-8">
        <div className="grid items-center gap-8 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-7">
            <div className="flex flex-wrap items-center gap-2.5">
              <StatusPill
                label={
                  isAuthenticated
                    ? 'Live Firestore Telemetry'
                    : 'Sign In to Save Progress'
                }
                tone={isAuthenticated ? 'cyan' : 'purple'}
                pulse={!reducedMotion && isAuthenticated}
              />
              <span className="rounded-full border border-[#E5E0D8] bg-[#F7F5F1]/75 px-3 py-1 font-mono text-[11px] text-[#636553]">
                Overall Mastery:{' '}
                <strong className="text-[#D96846]">
                  {hasRealMastery ? `${telemetry.overallMastery}%` : 'No mastery data yet'}
                </strong>
              </span>
              {onRefreshTelemetry && (
                <button
                  type="button"
                  onClick={onRefreshTelemetry}
                  disabled={telemetryLoading}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#E5E0D8] bg-[#F7F5F1]/75 px-3 py-1 font-mono text-[10px] text-[#636553] hover:border-[#D96846]/50 hover:text-[#D96846] cursor-pointer"
                >
                  <RefreshCw className={`h-3 w-3 ${telemetryLoading ? 'animate-spin' : ''}`} />
                  <span>Sync</span>
                </button>
              )}
            </div>

            <div>
              <h1 className="font-display text-3xl font-bold tracking-tight text-[#2F3020] sm:text-4xl">
                Welcome back, {studentName}
              </h1>
              {(studentEmail || profile?.college || profile?.institution || profile?.department) && (
                <div className="mt-1.5 flex flex-wrap items-center gap-2 font-mono text-xs text-[#D96846]">
                  {studentEmail && <span>{studentEmail}</span>}
                  {(profile?.college || profile?.institution) && (
                    <span className="text-[#636553]">
                      · {profile.college || profile.institution}
                    </span>
                  )}
                  {profile?.department && (
                    <span className="text-[#636553]">· {profile.department}</span>
                  )}
                  {profile?.academicYear && (
                    <span className="text-[#636553]">· {profile.academicYear}</span>
                  )}
                </div>
              )}
              <p className="mt-2 text-sm text-[#636553] sm:text-base">
                Your personalised learning journey starts here.
              </p>

              <div className="mt-3">
                <SubjectPickerBar
                  subjects={syncedSubjects}
                  selectedSubject={activeSubjectChip || syncedSubjects[0] || ''}
                  onSelectSubject={setActiveSubjectChip}
                  onUploadMaterial={() => onNavigateSection('documents')}
                  onSubjectAdded={() => onRefreshTelemetry?.()}
                />
              </div>
            </div>

            {/* Real Evidence-Driven Recommendation (meaningful empty state for new students) */}
            <div className="rounded-2xl border border-[#D96846]/30 bg-[#F7F5F1]/75 p-4 sm:p-5">
              <div className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-wider text-[#D96846]">
                <Sparkles className="h-3.5 w-3.5" />
                <span>Next Recommended Action</span>
              </div>
              <h2 className="mt-1.5 font-display text-base font-semibold text-[#2F3020] sm:text-lg">
                {telemetry.aiRecommendation.headline}
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-[#636553] sm:text-sm">
                {telemetry.aiRecommendation.detail}
              </p>

              <div className="mt-4 flex flex-wrap gap-2.5">
                {hasRealMastery && telemetry.aiRecommendation.focusTopic ? (
                  <>
                    <NeonButton
                      size="sm"
                      onClick={() =>
                        onNavigateSection('ai-tutor', telemetry.aiRecommendation.focusTopic)
                      }
                    >
                      <Bot className="h-3.5 w-3.5" />
                      <span>Open AI Tutor</span>
                    </NeonButton>
                    <NeonButton
                      variant="secondary"
                      size="sm"
                      onClick={() =>
                        onNavigateSection('quizzes', telemetry.aiRecommendation.focusTopic)
                      }
                    >
                      <span>Take Quiz</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </NeonButton>
                  </>
                ) : (
                  <>
                    <NeonButton size="sm" onClick={() => onNavigateSection('documents')}>
                      <FileText className="h-3.5 w-3.5" />
                      <span>Stage 01: Upload PDF</span>
                    </NeonButton>
                    <NeonButton
                      variant="secondary"
                      size="sm"
                      onClick={() => onNavigateSection('ai-tutor')}
                    >
                      <Bot className="h-3.5 w-3.5" />
                      <span>Ask AI Tutor</span>
                    </NeonButton>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* 3D Interactive Learning Progress Sphere */}
          <div className="relative flex flex-col items-center lg:col-span-5">
            <div className="relative h-64 w-full sm:h-72">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-6 rounded-full opacity-50 blur-3xl"
                style={{
                  background:
                    'radial-gradient(circle, rgba(217,104,70,0.28) 0%, rgba(217,104,70,0.24) 55%, transparent 100%)',
                }}
              />
              <MasterySphereCanvas
                masteryPercent={telemetry.overallMastery}
                reducedMotion={reducedMotion}
              />

              <div className="pointer-events-none absolute bottom-2 left-1/2 -translate-x-1/2 rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 px-4 py-2 text-center backdrop-blur-md">
                <p className="font-mono text-[10px] uppercase tracking-widest text-[#636553]">
                  Mastery Sphere
                </p>
                <p className="font-display text-base font-bold text-[#D96846]">
                  {hasRealMastery ? `${telemetry.overallMastery}% Verified` : '0% · No Data'}
                </p>
              </div>
            </div>
          </div>
        </div>
      </GlassCard>

      {/* 2. CENTRAL CONNECTED 6-STAGE END-TO-END LEARNING WORKFLOW */}
      <GlassCard elevated className="p-6 sm:p-7">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#D96846]">
              Integrated Closed-Loop Pipeline
            </span>
            <h2 className="mt-1 font-display text-xl font-bold text-[#2F3020] sm:text-2xl">
              End-to-End Personalized Learning Workflow
            </h2>
            <p className="mt-1 text-xs text-[#636553]">
              Click any stage to enter its workspace. Completion states update automatically from your Firestore records.
            </p>
          </div>

          <span className="rounded-full border border-[#D96846]/45 bg-[#D96846]/15 px-3 py-1 font-mono text-xs text-[#D96846]">
            {completedStagesCount} / {workflowStages.length} Stages Active
          </span>
        </div>

        {/* 6 Connected Stage Cards with Glowing Directional Arrows */}
        {telemetryLoading ? (
          <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-6">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div
                key={idx}
                className="h-40 animate-pulse rounded-2xl border border-[#E5E0D8] bg-[#F7F5F1]/75"
              />
            ))}
          </div>
        ) : (
          <div className="mt-6 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-11 xl:items-stretch xl:gap-1.5">
            {workflowStages.map((stage, idx) => {
              const Icon = STAGE_ICONS[stage.id];
              const isDone = stage.status === 'completed';
              return (
                <div key={stage.id} className="contents">
                  <motion.button
                    type="button"
                    whileHover={reducedMotion ? undefined : { y: -3 }}
                    onClick={() => onNavigateSection(stage.id)}
                    className={`group relative flex flex-col justify-between rounded-2xl border p-4 text-left transition-all xl:col-span-2 cursor-pointer ${
                      isDone
                        ? 'border-[#596235]/40 bg-gradient-to-br from-[#FFFFFF]/95 to-[#0B1B36]/85 shadow-sm'
                        : stage.status === 'in_progress'
                          ? 'border-[#D96846]/55 bg-[#FFFFFF]/85'
                          : 'border-[#E5E0D8] bg-[#F7F5F1]/75 hover:border-[#D96846]/45'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[10px] font-bold text-[#D96846]">
                          0{stage.step}
                        </span>
                        <span
                          className={`rounded-full border px-2 py-0.5 font-mono text-[9px] uppercase ${statusPillClasses(
                            stage.status,
                          )}`}
                        >
                          {statusLabel(stage.status)}
                        </span>
                      </div>

                      <div className="mt-3 flex items-center gap-2.5">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#E5E0D8] bg-[#FFFFFF]/85 text-[#D96846]">
                          <Icon className="h-4 w-4" />
                        </div>
                        <div className="min-w-0">
                          <h3 className="truncate font-display text-sm font-bold text-[#2F3020]">
                            {stage.title}
                          </h3>
                          <p className="truncate text-[10px] text-[#636553]">{stage.subtitle}</p>
                        </div>
                      </div>
                    </div>

                    <div className="mt-4 border-t border-[#E5E0D8] pt-2.5">
                      <p className="font-mono text-[10px] text-[#2F3020]">{stage.metricLabel}</p>
                      <span className="mt-1 inline-flex items-center gap-1 font-mono text-[10px] text-[#D96846] opacity-85 group-hover:opacity-100">
                        <span>Open Stage</span>
                        <ArrowRight className="h-3 w-3" />
                      </span>
                    </div>
                  </motion.button>

                  {/* Glowing Connector Between Stages */}
                  {idx < workflowStages.length - 1 && (
                    <div
                      aria-hidden="true"
                      className="hidden items-center justify-center xl:flex"
                    >
                      <div className="flex items-center">
                        <div
                          className={`h-0.5 w-3 rounded-full ${
                            isDone
                              ? 'bg-gradient-to-r from-[#D96846] to-[#D96846]'
                              : 'bg-[#FFFFFF]/85'
                          }`}
                        />
                        <ArrowRight
                          className={`h-3.5 w-3.5 ${
                            isDone ? 'text-[#D96846]' : 'text-[#636553]/45'
                          }`}
                        />
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Closed-Loop Return Feedback Path from Stage 06 back to Stages 02–05 */}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#D96846]/30 bg-[#F7F5F1]/75 px-4 py-3 text-xs">
          <div className="flex items-center gap-2 text-[#D96846]">
            <RotateCcw className="h-4 w-4 text-[#D96846]" />
            <span>
              <strong>Closed Feedback Loop:</strong> Insights from{' '}
              <span className="text-[#D96846]">Loop Intelligence</span> route weak topics directly back to:
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            {(
              [
                { id: 'ai-tutor', label: 'AI Tutor' },
                { id: 'notes', label: 'Notes Studio' },
                { id: 'flashcards', label: 'Flashcards' },
                { id: 'quizzes', label: 'Quiz Arena' },
              ] as const
            ).map((target) => (
              <button
                key={target.id}
                type="button"
                onClick={() =>
                  onNavigateSection(
                    target.id,
                    telemetry.weakConcepts[0]?.topic || undefined,
                  )
                }
                className="rounded-lg border border-[#E5E0D8] bg-[#FFFFFF]/85 px-2.5 py-1 font-mono text-[10px] text-[#2F3020] transition-colors hover:border-[#D96846]/60 hover:text-[#D96846] cursor-pointer"
              >
                ↺ {target.label}
              </button>
            ))}
          </div>
        </div>
      </GlassCard>

      {/* 3. REAL STATISTICS STRIP */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {stats.map((stat, idx) => {
          const Icon = stat.icon;
          return (
            <motion.div
              key={stat.label}
              initial={reducedMotion ? undefined : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3, delay: idx * 0.03 }}
            >
              <GlassCard interactive className="p-5">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[11px] uppercase tracking-wider text-[#636553]">
                    {stat.label}
                  </span>
                  <Icon className="h-4 w-4" style={{ color: stat.accent }} />
                </div>
                <p className="mt-3 font-display text-2xl font-bold text-[#2F3020]">
                  {stat.value}
                </p>
                <p className="mt-1 text-xs text-[#636553]">{stat.sub}</p>
              </GlassCard>
            </motion.div>
          );
        })}
      </div>

      {/* 4. REAL WEAK CONCEPTS + AI RECOMMENDED ACTIONS */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <GlassCard className="p-6 lg:col-span-7">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <AlertTriangle className="h-4 w-4 text-[#B94A2A]" />
              <h2 className="font-display text-lg font-bold text-[#2F3020]">
                Identified Weak Concepts
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigateSection('adaptive')}
              className="font-mono text-xs text-[#D96846] hover:underline cursor-pointer"
            >
              Open Loop Intelligence →
            </button>
          </div>

          {telemetry.weakConcepts.length === 0 ? (
            <div className="mt-5 rounded-2xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-6 text-center text-xs text-[#636553]">
              No weak topics identified yet. Complete a quiz in Stage 05 or review flashcards in
              Stage 04 to collect diagnostic evidence.
            </div>
          ) : (
            <div className="mt-5 grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              {telemetry.weakConcepts.map((concept) => (
                <div
                  key={concept.id}
                  className="flex flex-col justify-between rounded-2xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-4"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[10px] uppercase text-[#D96846]">
                        {concept.subject}
                      </span>
                      <span className="font-mono text-xs font-semibold text-[#B94A2A]">
                        {concept.mastery}%
                      </span>
                    </div>
                    <h3 className="mt-1.5 font-display text-sm font-semibold text-[#2F3020]">
                      {concept.topic}
                    </h3>
                    <p className="mt-1.5 text-xs text-[#636553]">{concept.errorPattern}</p>
                  </div>

                  <div className="mt-4 flex flex-wrap gap-2">
                    <NeonButton
                      size="sm"
                      variant="secondary"
                      className="flex-1"
                      onClick={() => onNavigateSection('ai-tutor', concept.topic)}
                    >
                      Tutor
                    </NeonButton>
                    <NeonButton
                      size="sm"
                      className="flex-1"
                      onClick={() => onNavigateSection('quizzes', concept.topic)}
                    >
                      Quiz
                    </NeonButton>
                  </div>
                </div>
              ))}
            </div>
          )}
        </GlassCard>

        <GlassCard className="p-6 lg:col-span-5">
          <div className="flex items-center gap-2.5">
            <Sparkles className="h-4 w-4 text-[#D96846]" />
            <h2 className="font-display text-lg font-bold text-[#2F3020]">
              Personalized Recommendations
            </h2>
          </div>

          {telemetry.recommendedActions.length === 0 ? (
            <div className="mt-5 rounded-2xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-6 text-center text-xs text-[#636553]">
              No recommendations yet until sufficient learning evidence is recorded.
            </div>
          ) : (
            <div className="mt-5 space-y-3">
              {telemetry.recommendedActions.map((act) => (
                <div
                  key={act.id}
                  className="rounded-2xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-4 transition-colors hover:border-[#D96846]/45"
                >
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="font-display text-sm font-semibold text-[#2F3020]">
                      {act.title}
                    </h3>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 font-mono text-[9px] uppercase ${
                        act.priority === 'high'
                          ? 'border border-[#D96846]/40 bg-[#D96846]/15 text-[#D96846]'
                          : 'border border-[#E5E0D8] bg-[#FFFFFF]/85 text-[#636553]'
                      }`}
                    >
                      {act.priority}
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-[#636553]">{act.reason}</p>
                  <button
                    type="button"
                    onClick={() => onNavigateSection(act.targetSection, act.topic)}
                    className="mt-3 inline-flex items-center gap-1.5 font-mono text-[11px] text-[#D96846] hover:text-[#2F3020] cursor-pointer"
                  >
                    <span>Open {act.targetSection}</span>
                    <ArrowRight className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </GlassCard>
      </div>

      {/* 5. REAL SUBJECT PERFORMANCE + WEEKLY LEARNING ACTIVITY */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <GlassCard className="p-6 lg:col-span-6">
          <div className="flex items-center justify-between">
            <div>
              <span className="font-mono text-[10px] uppercase tracking-wider text-[#D96846]">
                Verified Mastery & Accuracy
              </span>
              <h2 className="mt-1 font-display text-lg font-bold text-[#2F3020]">
                Subject Performance
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigateSection('analytics')}
              className="font-mono text-xs text-[#636553] hover:text-[#D96846] cursor-pointer"
            >
              Deep Analytics →
            </button>
          </div>

          <div className="mt-5 h-60 w-full">
            {telemetry.subjectPerformance.length === 0 ? (
              <div className="flex h-full items-center justify-center rounded-2xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-6 text-center text-xs text-[#636553]">
                No learning activity yet. Subject mastery bars appear after your first graded quiz or flashcard review.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={telemetry.subjectPerformance}
                  margin={{ top: 8, right: 8, left: -20, bottom: 0 }}
                >
                  <CartesianGrid stroke="rgba(99,101,83,0.12)" strokeDasharray="3 3" />
                  <XAxis
                    dataKey="subject"
                    stroke="#636553"
                    fontSize={11}
                    tickLine={false}
                    axisLine={false}
                  />
                  <YAxis
                    domain={[0, 100]}
                    stroke="#636553"
                    fontSize={11}
                    tickLine={false}
                    axisLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      borderColor: 'rgba(217, 104, 70, 0.4)',
                      borderRadius: '12px',
                      color: '#2F3020',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="mastery" name="Mastery %" fill="#D96846" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="accuracy" name="Accuracy %" fill="#D96846" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </GlassCard>

        <GlassCard className="p-6 lg:col-span-6">
          <div className="flex items-center justify-between">
            <div>
              <span className="font-mono text-[10px] uppercase tracking-wider text-[#D96846]">
                Recorded Study Time
              </span>
              <h2 className="mt-1 font-display text-lg font-bold text-[#2F3020]">
                Weekly Learning Activity
              </h2>
            </div>
            <TrendingUp className="h-4 w-4 text-[#D96846]" />
          </div>

          <div className="mt-5 h-60 w-full">
            {!hasWeeklyActivity ? (
              <div className="flex h-full items-center justify-center rounded-2xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-6 text-center text-xs text-[#636553]">
                No learning activity recorded over the past 7 days.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={telemetry.weeklyActivity}
                  margin={{ top: 8, right: 8, left: -20, bottom: 0 }}
                >
                  <defs>
                    <linearGradient id="weeklyMinutesGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#D96846" stopOpacity={0.5} />
                      <stop offset="95%" stopColor="#596235" stopOpacity={0.04} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke="rgba(99,101,83,0.12)" strokeDasharray="3 3" />
                  <XAxis
                    dataKey="day"
                    stroke="#636553"
                    fontSize={11}
                    tickLine={false}
                    axisLine={false}
                  />
                  <YAxis stroke="#636553" fontSize={11} tickLine={false} axisLine={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      borderColor: 'rgba(217, 104, 70, 0.4)',
                      borderRadius: '12px',
                      color: '#2F3020',
                      fontSize: '12px',
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="minutes"
                    name="Study Minutes"
                    stroke="#D96846"
                    fill="url(#weeklyMinutesGrad)"
                    strokeWidth={2.5}
                  />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </GlassCard>
      </div>

      {/* 6. RECENT ACTIVITY + UPCOMING REVISION + GOALS */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <GlassCard className="p-6 lg:col-span-5">
          <div className="flex items-center gap-2.5">
            <History className="h-4 w-4 text-[#D96846]" />
            <h2 className="font-display text-lg font-bold text-[#2F3020]">
              Recent Learning Activity
            </h2>
          </div>

          {telemetry.recentActivities.length === 0 ? (
            <div className="mt-5 rounded-2xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-6 text-center text-xs text-[#636553]">
              No learning activity yet.
            </div>
          ) : (
            <div className="mt-5 space-y-3">
              {telemetry.recentActivities.slice(0, 5).map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 px-4 py-3"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-[#2F3020]">{item.title}</p>
                    <p className="mt-0.5 font-mono text-[10px] text-[#636553]">
                      {item.timestamp}
                    </p>
                  </div>
                  <span className="shrink-0 rounded-lg border border-[#D96846]/30 bg-[#D96846]/10 px-2.5 py-1 font-mono text-[11px] text-[#D96846]">
                    {item.deltaLabel}
                  </span>
                </div>
              ))}
            </div>
          )}
        </GlassCard>

        <GlassCard className="p-6 lg:col-span-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <CalendarClock className="h-4 w-4 text-[#D96846]" />
              <h2 className="font-display text-lg font-bold text-[#2F3020]">
                Upcoming Revision
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigateSection('revision')}
              className="font-mono text-xs text-[#636553] hover:text-[#D96846] cursor-pointer"
            >
              Planner →
            </button>
          </div>

          {telemetry.upcomingRevision.length === 0 ? (
            <div className="mt-5 rounded-2xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-6 text-center text-xs text-[#636553]">
              No pending revision tasks scheduled yet.
            </div>
          ) : (
            <div className="mt-5 space-y-3">
              {telemetry.upcomingRevision.map((rev) => (
                <div
                  key={rev.id}
                  className="flex items-center justify-between gap-3 rounded-2xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-3.5"
                >
                  <div>
                    <span
                      className={`inline-block rounded-full px-2 py-0.5 font-mono text-[9px] uppercase ${
                        rev.retentionRisk === 'high'
                          ? 'border border-rose-500/40 bg-rose-500/10 text-[#B91C1C]'
                          : rev.retentionRisk === 'moderate'
                            ? 'border border-[#D96846]/45 bg-[#D96846]/12 text-[#B94A2A]'
                            : 'border border-[#D96846]/35 bg-[#D96846]/10 text-[#D96846]'
                      }`}
                    >
                      {rev.retentionRisk} priority
                    </span>
                    <h3 className="mt-1 font-display text-sm font-semibold text-[#2F3020]">
                      {rev.topic}
                    </h3>
                    <p className="mt-0.5 font-mono text-[10px] text-[#636553]">{rev.dueLabel}</p>
                  </div>

                  <NeonButton
                    size="sm"
                    variant="secondary"
                    onClick={() => onCompleteRevision(rev.id)}
                  >
                    Done
                  </NeonButton>
                </div>
              ))}
            </div>
          )}
        </GlassCard>

        <GlassCard className="p-6 lg:col-span-3">
          <div className="flex items-center gap-2.5">
            <BookOpen className="h-4 w-4 text-[#D96846]" />
            <h2 className="font-display text-lg font-bold text-[#2F3020]">Study Goals</h2>
          </div>

          {telemetry.learningGoalProgress.length === 0 ? (
            <div className="mt-5 rounded-2xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-6 text-center text-xs text-[#636553]">
              No study goals configured yet. Set goals in Settings or Onboarding.
            </div>
          ) : (
            <div className="mt-5 space-y-3.5">
              {telemetry.learningGoalProgress.map((goal) => (
                <div
                  key={goal.id}
                  className="rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-3.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-display text-xs font-semibold text-[#2F3020]">
                      {goal.goal}
                    </span>
                    <span className="shrink-0 font-mono text-xs text-[#D96846]">
                      {goal.progress}%
                    </span>
                  </div>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[#FFFFFF]/85">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#D96846] via-[#596235] to-[#D96846]"
                      style={{ width: `${goal.progress}%` }}
                    />
                  </div>
                  <p className="mt-1.5 font-mono text-[10px] text-[#636553]">{goal.targetLabel}</p>
                </div>
              ))}
            </div>
          )}
        </GlassCard>
      </div>
    </div>
  );
}
