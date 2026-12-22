import type {
  AdaptivePracticeState,
  DashboardSectionId,
  DashboardTelemetry,
  RevisionPlannerState,
  RevisionTaskItem,
  StudentProfileDocument,
  UpcomingExamItem,
  WeekdayShort,
} from '@looplearn/shared';
import {
  AlertCircle,
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  Circle,
  Clock,
  GraduationCap,
  Plus,
  Repeat,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { loadAdaptivePracticeState } from '../../lib/adaptivePracticeService';
import { apiClient, ApiRequestError } from '../../lib/apiClient';
import { loadQuizResults } from '../../lib/quizResultsService';
import {
  addDaysIso,
  loadRevisionPlannerState,
  nextSpacedInterval,
  saveRevisionPlannerState,
} from '../../lib/revisionPlannerService';
import { GlassCard } from '../ui/GlassCard';
import { NeonButton } from '../ui/NeonButton';

interface RevisionPlannerWorkspaceProps {
  uid?: string;
  profile: StudentProfileDocument | null;
  telemetry: DashboardTelemetry;
  onUpdateTelemetry: (updater: (prev: DashboardTelemetry) => DashboardTelemetry) => void;
  onOpenDiagnostics: () => void;
  onSelectSection: (section: DashboardSectionId, topic?: string) => void;
}

const WEEKDAYS: WeekdayShort[] = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function todayWeekdayShort(): WeekdayShort {
  const idx = new Date().getDay(); // 0=Sun..6=Sat
  const map: WeekdayShort[] = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  return map[idx] ?? 'Mon';
}

function daysUntil(dateIso: string): number {
  const target = new Date(dateIso).getTime();
  const now = new Date().setHours(0, 0, 0, 0);
  return Math.ceil((target - now) / (1000 * 60 * 60 * 24));
}

export function RevisionPlannerWorkspace({
  uid,
  profile,
  telemetry,
  onUpdateTelemetry,
  onOpenDiagnostics,
  onSelectSection,
}: RevisionPlannerWorkspaceProps) {
  const dailyBudget = profile?.onboarding?.dailyStudyMinutes ?? 45;

  const [practiceState, setPracticeState] = useState<AdaptivePracticeState | null>(null);
  const [planner, setPlanner] = useState<RevisionPlannerState | null>(null);
  const [activeTab, setActiveTab] = useState<'daily' | 'weekly' | 'spaced' | 'exams'>('daily');
  const [taskFilter, setTaskFilter] = useState<'all' | 'pending' | 'completed'>('all');

  // Add custom task form
  const [newTopic, setNewTopic] = useState('');
  const [newSubject, setNewSubject] = useState(
    telemetry.subjectPerformance[0]?.subject ?? 'Machine Learning',
  );
  const [newDay, setNewDay] = useState<WeekdayShort>(todayWeekdayShort());
  const [newDuration, setNewDuration] = useState(20);

  // Add upcoming exam form
  const [examTitle, setExamTitle] = useState('');
  const [examSubject, setExamSubject] = useState(
    telemetry.subjectPerformance[0]?.subject ?? 'Machine Learning',
  );
  const [examDate, setExamDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 14);
    return d.toISOString().slice(0, 10);
  });
  const [examTopics, setExamTopics] = useState('');

  // AI Plan generator state
  const [aiRationale, setAiRationale] = useState<string | null>(null);
  const [aiGenerating, setAiGenerating] = useState(false);
  const [error, setError] = useState<{ message: string; hint?: string } | null>(null);

  useEffect(() => {
    let mounted = true;
    void loadQuizResults(uid).then(async (quizzes) => {
      const pState = await loadAdaptivePracticeState(uid, telemetry, quizzes);
      const revState = await loadRevisionPlannerState(uid, telemetry, pState, dailyBudget);
      if (!mounted) return;
      setPracticeState(pState);
      setPlanner(revState);
    });
    return () => {
      mounted = false;
    };
  }, [dailyBudget, telemetry, uid]);

  function updatePlanner(updater: (prev: RevisionPlannerState) => RevisionPlannerState) {
    setPlanner((prev) => {
      if (!prev) return prev;
      const next = updater(prev);
      void saveRevisionPlannerState(uid, next);
      return next;
    });
  }

  function handleToggleTask(taskId: string) {
    const target = planner?.tasks.find((t) => t.id === taskId);
    if (!target) return;

    const becomingCompleted = target.status === 'pending';

    updatePlanner((prev) => ({
      ...prev,
      tasks: prev.tasks.map((t) => {
        if (t.id !== taskId) return t;
        if (becomingCompleted) {
          const nextInterval = nextSpacedInterval(t.intervalDays);
          return {
            ...t,
            status: 'completed',
            completedAt: new Date().toISOString(),
            intervalDays: nextInterval,
            repetitionCount: t.repetitionCount + 1,
            nextReviewAt: addDaysIso(nextInterval),
          };
        }
        return {
          ...t,
          status: 'pending',
          completedAt: undefined,
        };
      }),
    }));

    if (becomingCompleted) {
      onUpdateTelemetry((prev) => ({
        ...prev,
        overallMastery: Math.min(100, prev.overallMastery + 1),
        learningHours: Number((prev.learningHours + target.durationMinutes / 60).toFixed(1)),
        recentActivities: [
          {
            id: `rev-done-${Date.now()}`,
            type: 'revision',
            title: `Completed Revision · ${target.topic}`,
            deltaLabel: `Next in ${nextSpacedInterval(target.intervalDays)}d`,
            timestamp: 'Just now',
          },
          ...prev.recentActivities,
        ],
      }));
    }
  }

  function handleAddTask(event: FormEvent) {
    event.preventDefault();
    if (!newTopic.trim()) return;

    const task: RevisionTaskItem = {
      id: `rev-${Date.now()}`,
      topic: newTopic.trim(),
      subject: newSubject.trim() || 'General',
      scheduledDay: newDay,
      durationMinutes: newDuration,
      priorityScore: 75,
      intervalDays: 1,
      repetitionCount: 0,
      nextReviewAt: addDaysIso(1),
      status: 'pending',
      sourceReason: 'Added by student',
    };

    updatePlanner((prev) => ({
      ...prev,
      tasks: [task, ...prev.tasks],
    }));
    setNewTopic('');
  }

  function handleAddExam(event: FormEvent) {
    event.preventDefault();
    if (!examTitle.trim() || !examDate) return;

    const topicList = examTopics
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const exam: UpcomingExamItem = {
      id: `exam-${Date.now()}`,
      title: examTitle.trim(),
      subject: examSubject.trim() || 'General',
      examDate,
      topics: topicList,
    };

    updatePlanner((prev) => {
      // Boost priority on matching revision tasks when an exam is added
      const boostedTasks = prev.tasks.map((t) => {
        const matchesExam =
          t.subject.toLowerCase() === exam.subject.toLowerCase() ||
          topicList.some((et) => t.topic.toLowerCase().includes(et.toLowerCase()));
        return matchesExam
          ? {
              ...t,
              priorityScore: Math.min(99, t.priorityScore + 15),
              sourceReason: `Exam Priority: ${exam.title}`,
            }
          : t;
      });
      return {
        ...prev,
        exams: [...prev.exams, exam],
        tasks: boostedTasks,
      };
    });

    setExamTitle('');
    setExamTopics('');
  }

  async function handleGenerateAiSchedule() {
    if (!planner) return;
    setAiGenerating(true);
    setError(null);

    try {
      const topicMastery =
        practiceState?.masteryNodes.map((n) => ({
          topic: n.topic,
          subject: n.subject,
          mastery: n.mastery,
          mistakeCount: n.mistakeCount,
        })) ??
        telemetry.weakConcepts.map((w) => ({
          topic: w.topic,
          subject: w.subject,
          mastery: w.mastery,
          mistakeCount: 1,
        }));

      const res = await apiClient.generateRevisionPlan({
        dailyBudgetMinutes: planner.dailyBudgetMinutes,
        topicMastery,
        exams: planner.exams,
      });

      setAiRationale(res.planRationale);
      const generatedTasks: RevisionTaskItem[] = res.tasks.map((t, idx) => ({
        id: `ai-rev-${Date.now()}-${idx}`,
        topic: t.topic,
        subject: t.subject,
        scheduledDay: t.scheduledDay,
        durationMinutes: t.durationMinutes,
        priorityScore: t.priorityScore,
        intervalDays: t.priorityScore >= 75 ? 1 : 3,
        repetitionCount: 0,
        nextReviewAt: addDaysIso(t.priorityScore >= 75 ? 1 : 3),
        status: 'pending',
        sourceReason: t.sourceReason,
      }));

      updatePlanner((prev) => ({
        ...prev,
        tasks: [
          ...generatedTasks,
          ...prev.tasks.filter((t) => t.status === 'completed'),
        ],
      }));
    } catch (err) {
      if (err instanceof ApiRequestError) {
        setError({ message: err.message, hint: err.hint });
      } else {
        setError({ message: 'Failed to generate AI revision schedule.' });
      }
    } finally {
      setAiGenerating(false);
    }
  }

  const today = todayWeekdayShort();
  const tasks = planner?.tasks ?? [];
  const exams = planner?.exams ?? [];
  const pendingCount = tasks.filter((t) => t.status === 'pending').length;
  const completedCount = tasks.filter((t) => t.status === 'completed').length;

  const sortedTasks = useMemo(() => {
    return [...tasks]
      .filter((t) => (taskFilter === 'all' ? true : t.status === taskFilter))
      .sort((a, b) => {
        if (a.status !== b.status) return a.status === 'pending' ? -1 : 1;
        return b.priorityScore - a.priorityScore;
      });
  }, [taskFilter, tasks]);

  const todayTasks = useMemo(
    () =>
      tasks
        .filter((t) => t.scheduledDay === today || (t.status === 'pending' && t.priorityScore >= 80))
        .sort((a, b) => b.priorityScore - a.priorityScore),
    [tasks, today],
  );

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

      {/* HEADER */}
      <GlassCard elevated className="p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#D96846]/45 bg-[#D96846]/15 text-[#D96846]">
              <CalendarClock className="h-5 w-5" />
            </div>
            <div>
              <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#D96846]">
                Spaced Repetition & Exam Engine
              </span>
              <h1 className="font-display text-2xl font-bold text-[#2F3020]">
                Smart Revision Planner
              </h1>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <span className="rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 px-3 py-1.5 font-mono text-xs text-[#636553]">
              Pending: <strong className="text-[#2F3020]">{pendingCount}</strong> · Completed:{' '}
              <strong className="text-[#596235]">{completedCount}</strong>
            </span>

            <NeonButton
              size="sm"
              disabled={aiGenerating}
              onClick={() => void handleGenerateAiSchedule()}
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>
                {aiGenerating ? 'Prioritizing via Gemini...' : 'AI Prioritize Schedule'}
              </span>
            </NeonButton>
          </div>
        </div>

        {aiRationale && (
          <div className="mt-4 rounded-xl border border-[#D96846]/35 bg-[#D96846]/10 p-3.5 text-xs text-[#2F3020]">
            <strong className="text-[#D96846]">Gemini Schedule Strategy:</strong> {aiRationale}
          </div>
        )}

        {/* Sub-Navigation Tabs */}
        <div className="mt-5 flex flex-wrap gap-2">
          {[
            { id: 'daily' as const, label: `Daily Plan (${today})`, icon: Clock },
            { id: 'weekly' as const, label: 'Weekly Schedule', icon: CalendarDays },
            { id: 'spaced' as const, label: 'Spaced Repetition', icon: Repeat },
            { id: 'exams' as const, label: `Upcoming Exams (${exams.length})`, icon: GraduationCap },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-xs font-medium transition-all cursor-pointer ${
                  active
                    ? 'border-[#D96846] bg-[#D96846]/15 text-[#D96846]'
                    : 'border-[#E5E0D8] bg-[#F7F5F1]/75 text-[#636553] hover:text-[#2F3020]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </GlassCard>

      {/* TAB 1: DAILY STUDY PLAN + TASKS MANAGER */}
      {activeTab === 'daily' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <GlassCard className="p-6 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-lg font-bold text-[#2F3020]">
                Today&apos;s Priority Revision Queue ({today})
              </h2>
              <span className="font-mono text-xs text-[#D96846]">
                Budget: {planner?.dailyBudgetMinutes ?? dailyBudget}m / day
              </span>
            </div>

            <div className="mt-4 space-y-3">
              {todayTasks.map((task) => (
                <div
                  key={task.id}
                  className="flex flex-col justify-between gap-3 rounded-2xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-4 sm:flex-row sm:items-center"
                >
                  <div className="flex items-start gap-3">
                    <button
                      type="button"
                      onClick={() => handleToggleTask(task.id)}
                      aria-label={`Toggle ${task.topic}`}
                      className="mt-0.5 text-[#D96846] cursor-pointer"
                    >
                      {task.status === 'completed' ? (
                        <CheckCircle2 className="h-5 w-5 text-[#596235]" />
                      ) : (
                        <Circle className="h-5 w-5 text-[#636553] hover:text-[#D96846]" />
                      )}
                    </button>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`font-display text-sm font-semibold ${
                            task.status === 'completed'
                              ? 'line-through text-[#636553]'
                              : 'text-[#2F3020]'
                          }`}
                        >
                          {task.topic}
                        </span>
                        <span className="rounded-md bg-[#D96846]/20 px-2 py-0.5 font-mono text-[10px] text-[#D96846]">
                          Priority {task.priorityScore}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-[#636553]">
                        {task.subject} · {task.durationMinutes}m · {task.sourceReason}
                      </p>
                    </div>
                  </div>

                  <NeonButton
                    size="sm"
                    variant="secondary"
                    onClick={() => onSelectSection('practice', task.topic)}
                  >
                    Drill Now
                  </NeonButton>
                </div>
              ))}
            </div>
          </GlassCard>

          {/* Add Task + Completed/Pending List */}
          <GlassCard className="p-6 lg:col-span-5">
            <h2 className="font-display text-lg font-bold text-[#2F3020]">
              All Revision Tasks
            </h2>

            <form onSubmit={handleAddTask} className="mt-4 space-y-2.5">
              <div className="flex gap-2">
                <input
                  type="text"
                  required
                  value={newTopic}
                  onChange={(e) => setNewTopic(e.target.value)}
                  placeholder="Topic to revise..."
                  className="flex-1 rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 px-3 py-2 text-xs text-[#2F3020] focus:border-[#D96846] focus:outline-none"
                />
                <select
                  value={newDay}
                  onChange={(e) => setNewDay(e.target.value as WeekdayShort)}
                  aria-label="Scheduled weekday"
                  className="rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 px-2.5 py-2 text-xs text-[#2F3020]"
                >
                  {WEEKDAYS.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newSubject}
                  onChange={(e) => setNewSubject(e.target.value)}
                  placeholder="Subject"
                  className="flex-1 rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 px-3 py-2 text-xs text-[#2F3020]"
                />
                <input
                  type="number"
                  min={10}
                  max={120}
                  value={newDuration}
                  onChange={(e) => setNewDuration(Number(e.target.value))}
                  aria-label="Duration minutes"
                  className="w-20 rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 px-2.5 py-2 text-xs text-[#2F3020]"
                />
                <NeonButton type="submit" size="sm">
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add</span>
                </NeonButton>
              </div>
            </form>

            <div className="mt-4 flex gap-1.5">
              {(['all', 'pending', 'completed'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setTaskFilter(f)}
                  className={`rounded-lg px-2.5 py-1 font-mono text-[10px] uppercase cursor-pointer ${
                    taskFilter === f
                      ? 'bg-[#D96846]/30 text-white'
                      : 'bg-[#FFFFFF]/85 text-[#636553]'
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>

            <div className="mt-3 space-y-2 max-h-80 overflow-y-auto pr-1">
              {sortedTasks.map((t) => (
                <div
                  key={t.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 px-3 py-2.5 text-xs"
                >
                  <button
                    type="button"
                    onClick={() => handleToggleTask(t.id)}
                    className="flex min-w-0 flex-1 items-center gap-2.5 text-left cursor-pointer"
                  >
                    {t.status === 'completed' ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-[#596235]" />
                    ) : (
                      <Circle className="h-4 w-4 shrink-0 text-[#636553]" />
                    )}
                    <div className="min-w-0">
                      <p
                        className={`truncate font-medium ${
                          t.status === 'completed' ? 'line-through text-[#636553]' : 'text-[#2F3020]'
                        }`}
                      >
                        {t.topic}
                      </p>
                      <p className="font-mono text-[10px] text-[#636553]">
                        {t.scheduledDay} · {t.durationMinutes}m · P{t.priorityScore}
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      updatePlanner((prev) => ({
                        ...prev,
                        tasks: prev.tasks.filter((item) => item.id !== t.id),
                      }))
                    }
                    aria-label={`Delete ${t.topic}`}
                    className="text-[#636553] hover:text-[#B91C1C] cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </GlassCard>
        </div>
      )}

      {/* TAB 2: WEEKLY SCHEDULE */}
      {activeTab === 'weekly' && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-7">
          {WEEKDAYS.map((day) => {
            const dayTasks = tasks.filter((t) => t.scheduledDay === day);
            const totalMins = dayTasks.reduce((sum, t) => sum + t.durationMinutes, 0);
            const isToday = day === today;
            return (
              <GlassCard
                key={day}
                elevated={isToday}
                className={`p-4 ${isToday ? 'border-[#D96846]/55' : ''}`}
              >
                <div className="flex items-center justify-between border-b border-[#E5E0D8] pb-2">
                  <span className="font-display text-sm font-bold text-[#2F3020]">{day}</span>
                  <span className="font-mono text-[10px] text-[#D96846]">{totalMins}m</span>
                </div>
                <div className="mt-3 space-y-2">
                  {dayTasks.length === 0 ? (
                    <p className="text-[11px] text-[#636553]">Rest / Light review</p>
                  ) : (
                    dayTasks.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => handleToggleTask(t.id)}
                        className={`w-full rounded-xl border p-2.5 text-left text-xs transition-all cursor-pointer ${
                          t.status === 'completed'
                            ? 'border-[#596235]/35 bg-[#596235]/10 text-emerald-100'
                            : 'border-[#E5E0D8] bg-[#F7F5F1]/75 text-[#2F3020] hover:border-[#D96846]/50'
                        }`}
                      >
                        <p className="font-medium leading-snug">{t.topic}</p>
                        <p className="mt-1 font-mono text-[10px] text-[#636553]">
                          {t.durationMinutes}m · P{t.priorityScore}
                        </p>
                      </button>
                    ))
                  )}
                </div>
              </GlassCard>
            );
          })}
        </div>
      )}

      {/* TAB 3: SPACED REPETITION */}
      {activeTab === 'spaced' && (
        <GlassCard className="p-6">
          <h2 className="font-display text-lg font-bold text-[#2F3020]">
            Spaced-Repetition Intervals (1d → 3d → 7d → 14d → 30d)
          </h2>
          <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {sortedTasks.map((task) => (
              <div
                key={task.id}
                className="flex flex-col justify-between rounded-2xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-4"
              >
                <div>
                  <div className="flex items-center justify-between font-mono text-[10px] text-[#D96846]">
                    <span>Interval: {task.intervalDays}d</span>
                    <span>Reps: {task.repetitionCount}</span>
                  </div>
                  <h3 className="mt-2 font-display text-sm font-semibold text-[#2F3020]">
                    {task.topic}
                  </h3>
                  <p className="mt-1 text-xs text-[#636553]">
                    Next review: {new Date(task.nextReviewAt).toLocaleDateString()}
                  </p>
                </div>

                <NeonButton
                  size="sm"
                  variant={task.status === 'completed' ? 'secondary' : 'primary'}
                  className="mt-4"
                  onClick={() => handleToggleTask(task.id)}
                >
                  {task.status === 'completed'
                    ? 'Reset to Pending'
                    : `Complete (+${nextSpacedInterval(task.intervalDays)}d)`}
                </NeonButton>
              </div>
            ))}
          </div>
        </GlassCard>
      )}

      {/* TAB 4: UPCOMING EXAMINATIONS */}
      {activeTab === 'exams' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <GlassCard className="p-6 lg:col-span-5">
            <h2 className="font-display text-lg font-bold text-[#2F3020]">
              Add Upcoming Examination
            </h2>
            <form onSubmit={handleAddExam} className="mt-4 space-y-3.5">
              <input
                type="text"
                required
                value={examTitle}
                onChange={(e) => setExamTitle(e.target.value)}
                placeholder="Exam title (e.g., Midterm II: Deep Learning)"
                className="w-full rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 px-3.5 py-2.5 text-xs text-[#2F3020]"
              />
              <div className="grid grid-cols-2 gap-3">
                <input
                  type="text"
                  required
                  value={examSubject}
                  onChange={(e) => setExamSubject(e.target.value)}
                  placeholder="Subject"
                  className="rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 px-3.5 py-2.5 text-xs text-[#2F3020]"
                />
                <input
                  type="date"
                  required
                  value={examDate}
                  onChange={(e) => setExamDate(e.target.value)}
                  className="rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 px-3.5 py-2.5 text-xs text-[#2F3020]"
                />
              </div>
              <input
                type="text"
                value={examTopics}
                onChange={(e) => setExamTopics(e.target.value)}
                placeholder="Comma-separated topics (e.g., Automata, Normalization)"
                className="w-full rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 px-3.5 py-2.5 text-xs text-[#2F3020]"
              />
              <NeonButton type="submit" className="w-full">
                <Plus className="h-4 w-4" />
                <span>Add Exam & Boost Topic Priorities</span>
              </NeonButton>
            </form>
          </GlassCard>

          <GlassCard className="p-6 lg:col-span-7">
            <h2 className="font-display text-lg font-bold text-[#2F3020]">
              Exam Countdown & Coverage
            </h2>
            <div className="mt-4 space-y-3">
              {exams.length === 0 ? (
                <p className="rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-4 text-xs text-[#636553]">
                  No upcoming exams added yet. Add an exam to automatically boost matching weak
                  topics in your daily study plan.
                </p>
              ) : (
                exams.map((ex) => {
                  const daysLeft = daysUntil(ex.examDate);
                  return (
                    <div
                      key={ex.id}
                      className="flex items-center justify-between gap-4 rounded-2xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-4"
                    >
                      <div>
                        <span className="font-mono text-[10px] uppercase text-[#D96846]">
                          {ex.subject} · {ex.examDate}
                        </span>
                        <h3 className="mt-1 font-display text-base font-bold text-[#2F3020]">
                          {ex.title}
                        </h3>
                        {ex.topics.length > 0 && (
                          <p className="mt-1 text-xs text-[#636553]">
                            Topics: {ex.topics.join(', ')}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-3">
                        <span className="rounded-xl border border-[#D96846]/40 bg-[#D96846]/10 px-3 py-1.5 font-mono text-xs font-bold text-[#D96846]">
                          {daysLeft >= 0 ? `${daysLeft}d left` : 'Completed'}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            updatePlanner((prev) => ({
                              ...prev,
                              exams: prev.exams.filter((item) => item.id !== ex.id),
                            }))
                          }
                          aria-label={`Remove ${ex.title}`}
                          className="text-[#636553] hover:text-[#B91C1C] cursor-pointer"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </GlassCard>
        </div>
      )}
    </div>
  );
}
