import type {
  PersonalizedLearningProfile,
  StudentOnboardingInput,
  StudentProfileDocument,
} from '@looplearn/shared';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Clock,
  Cpu,
  Plus,
  Sparkles,
  Target,
  Zap,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AmbientBackdrop } from '../components/layout/AmbientBackdrop';
import { GlassCard } from '../components/ui/GlassCard';
import { NeonButton } from '../components/ui/NeonButton';
import { useAuth } from '../context/AuthContext';
import {
  buildPersonalizedProfile,
  saveStudentProfile,
} from '../lib/studentProfileService';

const GOAL_SUGGESTIONS = [
  'Master Core Concepts',
  'Ace Upcoming Exams',
  'Close Weak Topic Gaps',
  'Build Deep Intuition',
  'Technical Interview Prep',
];

const DAILY_TIME_PRESETS = [
  { minutes: 15, label: '15 min', caption: 'Micro-Sprint' },
  { minutes: 30, label: '30 min', caption: 'Focused Loop' },
  { minutes: 45, label: '45 min', caption: 'Deep Mastery' },
  { minutes: 60, label: '60 min', caption: 'Accelerated' },
];

const STEPS = [
  { number: 1, title: 'Subjects', question: 'Which subjects are you studying?' },
  { number: 2, title: 'Goals', question: 'What are your learning goals?' },
  { number: 3, title: 'Challenges', question: 'Which topics are difficult?' },
  { number: 4, title: 'Schedule', question: 'How much time can you study daily?' },
];

export function OnboardingPage() {
  const navigate = useNavigate();
  const { user, profile, loading, setProfileLocal } = useAuth();

  const [step, setStep] = useState<number>(1);
  const [subjects, setSubjects] = useState<string[]>([]);
  const [customSubject, setCustomSubject] = useState('');

  const [learningGoals, setLearningGoals] = useState<string[]>(
    profile?.learningGoals?.length ? profile.learningGoals : [],
  );
  const [customGoal, setCustomGoal] = useState('');

  const [difficultTopics, setDifficultTopics] = useState<string[]>([]);
  const [customTopic, setCustomTopic] = useState('');

  const [dailyStudyMinutes, setDailyStudyMinutes] = useState<number>(30);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [generatedProfile, setGeneratedProfile] = useState<PersonalizedLearningProfile | null>(
    null,
  );

  useEffect(() => {
    if (profile?.learningGoals && profile.learningGoals.length > 0) {
      setLearningGoals(profile.learningGoals);
    }
    if (profile?.onboarding) {
      setSubjects(profile.onboarding.subjects);
      setDifficultTopics(profile.onboarding.difficultTopics);
      setDailyStudyMinutes(profile.onboarding.dailyStudyMinutes);
    }
  }, [profile]);

  const previewProfile = useMemo(() => {
    const style = profile?.preferredLearningStyle ?? 'visual';
    return buildPersonalizedProfile(style, {
      subjects,
      learningGoals,
      difficultTopics,
      dailyStudyMinutes,
    });
  }, [dailyStudyMinutes, difficultTopics, learningGoals, profile?.preferredLearningStyle, subjects]);

  function toggleItem(list: string[], setList: (next: string[]) => void, value: string) {
    setList(list.includes(value) ? list.filter((item) => item !== value) : [...list, value]);
  }

  function addCustomItem(
    value: string,
    clear: (v: string) => void,
    list: string[],
    setList: (next: string[]) => void,
  ) {
    const trimmed = value.trim();
    if (!trimmed) return;
    if (!list.includes(trimmed)) {
      setList([...list, trimmed]);
    }
    clear('');
  }

  function canAdvance(): boolean {
    if (step === 2) return learningGoals.length > 0;
    return true;
  }

  async function handleFinish() {
    if (!user) return;
    setSaving(true);
    setError(null);

    try {
      const now = new Date().toISOString();
      const onboarding: StudentOnboardingInput & { completedAt: string } = {
        subjects,
        learningGoals,
        difficultTopics,
        dailyStudyMinutes,
        completedAt: now,
      };

      const style = profile?.preferredLearningStyle ?? 'visual';
      const personalized = buildPersonalizedProfile(style, onboarding);

      const displayName =
        profile?.name ?? profile?.fullName ?? user.displayName ?? 'LoopLearn Student';
      const collegeName = profile?.college ?? profile?.institution ?? '';

      const updatedDoc: StudentProfileDocument = {
        uid: user.uid,
        name: displayName,
        email: profile?.email ?? user.email ?? '',
        fullName: displayName,
        institution: collegeName,
        college: collegeName,
        department: profile?.department ?? '',
        academicYear: profile?.academicYear ?? '',
        preferredLearningStyle: style,
        learningGoals,
        learningPreferences: {
          preferredStyle: style,
          goals: learningGoals,
        },
        onboardingCompleted: true,
        onboarding,
        personalizedProfile: personalized,
        createdAt: profile?.createdAt ?? now,
        updatedAt: now,
      };

      const saved = await saveStudentProfile(updatedDoc);
      setProfileLocal(saved);
      setGeneratedProfile(personalized);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to save your onboarding profile to Firestore.',
      );
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="relative flex min-h-screen items-center justify-center bg-[#F7F5F1]/75 text-[#2F3020]">
        <AmbientBackdrop />
        <p className="font-mono text-sm text-[#D96846]">Initializing neural calibration...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="relative flex min-h-screen items-center justify-center px-4 text-[#2F3020]">
        <AmbientBackdrop />
        <GlassCard elevated className="max-w-md p-8 text-center">
          <Sparkles className="mx-auto h-8 w-8 text-[#D96846]" />
          <h1 className="mt-4 font-display text-2xl font-bold">Sign In to Calibrate</h1>
          <p className="mt-2 text-sm text-[#636553]">
            Create a LoopLearn AI account or sign in with Firebase Authentication so your
            personalized learning profile is securely stored in Firestore.
          </p>
          <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:justify-center">
            <NeonButton onClick={() => navigate('/register')}>Create Account</NeonButton>
            <NeonButton variant="secondary" onClick={() => navigate('/login')}>
              Sign In
            </NeonButton>
          </div>
        </GlassCard>
      </div>
    );
  }

  const activeStepMeta = STEPS[step - 1];

  return (
    <div className="relative min-h-screen px-4 py-10 text-[#2F3020] sm:px-6 lg:py-14">
      <AmbientBackdrop />

      <div className="mx-auto max-w-4xl">
        {/* Top Header */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <Link to="/" className="inline-flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#D96846]/50 bg-gradient-to-br from-[#D96846]/35 to-[#D96846]/35">
              <Sparkles className="h-4 w-4 text-[#D96846]" />
            </div>
            <span className="font-display text-lg font-bold">
              LoopLearn <span className="text-[#D96846]">AI</span>
            </span>
          </Link>

          <span className="rounded-full border border-[#D96846]/40 bg-[#D96846]/15 px-3.5 py-1 font-mono text-[11px] uppercase tracking-wider text-[#D96846]">
            {profile?.fullName ?? user.displayName ?? user.email}
          </span>
        </div>

        {/* Completion View OR Multi-Step Wizard */}
        {generatedProfile ? (
          <motion.div
            initial={{ opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.45 }}
            className="mt-8"
          >
            <GlassCard elevated className="p-8 sm:p-11">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#D96846]/15 text-[#D96846]">
                  <CheckCircle2 className="h-6 w-6" />
                </div>
                <div>
                  <span className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#D96846]">
                    Saved to Cloud Firestore
                  </span>
                  <h1 className="font-display text-2xl font-bold sm:text-3xl">
                    Your Personalized Learning Profile Is Ready
                  </h1>
                </div>
              </div>

              <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="rounded-2xl border border-[#D96846]/35 bg-[#F7F5F1]/75 p-5">
                  <p className="font-mono text-[10px] uppercase tracking-wider text-[#636553]">
                    Cognitive Archetype
                  </p>
                  <p className="mt-1.5 font-display text-xl font-bold text-[#2F3020]">
                    {generatedProfile.archetype}
                  </p>
                </div>

                <div className="rounded-2xl border border-[#D96846]/35 bg-[#F7F5F1]/75 p-5">
                  <p className="font-mono text-[10px] uppercase tracking-wider text-[#636553]">
                    Adaptive Focus Mode
                  </p>
                  <p className="mt-1.5 font-display text-xl font-bold capitalize text-[#D96846]">
                    {generatedProfile.adaptiveFocusMode}
                  </p>
                </div>

                <div className="rounded-2xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-5">
                  <p className="font-mono text-[10px] uppercase tracking-wider text-[#636553]">
                    Recommended Daily Loop
                  </p>
                  <p className="mt-1.5 text-sm font-medium text-[#2F3020]">
                    {generatedProfile.recommendedLoopCadence}
                  </p>
                </div>

                <div className="rounded-2xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-5">
                  <p className="font-mono text-[10px] uppercase tracking-wider text-[#636553]">
                    Weekly Target Commitment
                  </p>
                  <p className="mt-1.5 font-display text-xl font-bold text-[#D96846]">
                    {generatedProfile.weeklyTargetMinutes} mins / week
                  </p>
                </div>
              </div>

              <div className="mt-6 rounded-2xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-5">
                <p className="font-mono text-[10px] uppercase tracking-wider text-[#636553]">
                  Priority Remediation Topics
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {generatedProfile.priorityTopics.map((topic) => (
                    <span
                      key={topic}
                      className="rounded-full border border-[#D96846]/40 bg-[#D96846]/10 px-3 py-1 text-xs font-medium text-[#2F3020]"
                    >
                      {topic}
                    </span>
                  ))}
                </div>
              </div>

              <div className="mt-8 flex flex-wrap items-center justify-between gap-4">
                <NeonButton variant="secondary" onClick={() => setGeneratedProfile(null)}>
                  Adjust Calibration
                </NeonButton>
                <NeonButton size="lg" onClick={() => navigate('/dashboard')}>
                  <span>Enter Personalized Workspace</span>
                  <ArrowRight className="h-4 w-4" />
                </NeonButton>
              </div>
            </GlassCard>
          </motion.div>
        ) : (
          <div className="mt-8 space-y-6">
            {/* Step Progress Bar */}
            <div className="grid grid-cols-4 gap-3">
              {STEPS.map((item) => {
                const isDone = step > item.number;
                const isActive = step === item.number;
                return (
                  <button
                    key={item.number}
                    type="button"
                    onClick={() => {
                      if (item.number < step || canAdvance()) {
                        setStep(item.number);
                      }
                    }}
                    className={`rounded-xl border p-3 text-left transition-all cursor-pointer ${
                      isActive
                        ? 'border-[#D96846]/60 bg-[#FFFFFF]/85'
                        : isDone
                          ? 'border-[#D96846]/45 bg-[#D96846]/10'
                          : 'border-[#E5E0D8] bg-[#FFFFFF]/85 opacity-70'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-[10px] text-[#D96846]">
                        0{item.number}
                      </span>
                      {isDone && <CheckCircle2 className="h-3.5 w-3.5 text-[#D96846]" />}
                    </div>
                    <p className="mt-1 font-display text-xs font-semibold text-[#2F3020]">
                      {item.title}
                    </p>
                  </button>
                );
              })}
            </div>

            <GlassCard elevated className="p-7 sm:p-10">
              <div className="mb-6">
                <span className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#D96846]">
                  Step {activeStepMeta.number} of 4 · Neural Calibration
                </span>
                <h1 className="mt-2 font-display text-2xl font-bold text-[#2F3020] sm:text-3xl">
                  {activeStepMeta.question}
                </h1>
              </div>

              {error && (
                <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3.5 text-xs text-[#B91C1C]">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#B91C1C]" />
                  <span>{error}</span>
                </div>
              )}

              <AnimatePresence mode="wait">
                {step === 1 && (
                  <motion.div
                    key="step-1"
                    initial={{ opacity: 0, x: 14 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -14 }}
                    className="space-y-5"
                  >
                    <div className="flex items-center gap-2 text-sm text-[#636553]">
                      <BookOpen className="h-4 w-4 text-[#D96846]" />
                      <span>Add the subjects you are studying now (or skip and add them later from your dashboard).</span>
                    </div>

                    {subjects.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-[#E5E0D8] bg-[#F7F5F1]/75 px-4 py-3 text-xs text-[#636553]">
                        No subjects added yet. Type a subject below or click Next to start with an empty list.
                      </div>
                    ) : (
                      <div className="flex flex-wrap gap-2.5">
                        {subjects.map((custom) => (
                          <button
                            key={custom}
                            type="button"
                            onClick={() => toggleItem(subjects, setSubjects, custom)}
                            className="rounded-full border border-[#D96846]/40 bg-[#D96846]/10 px-4 py-2 text-xs font-medium text-[#2F3020] cursor-pointer"
                          >
                            {custom} ×
                          </button>
                        ))}
                      </div>
                    )}

                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={customSubject}
                        onChange={(e) => setCustomSubject(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            addCustomItem(
                              customSubject,
                              setCustomSubject,
                              subjects,
                              setSubjects,
                            );
                          }
                        }}
                        placeholder="Add another subject (e.g., Distributed Systems)..."
                        className="flex-1 rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 px-4 py-2.5 text-sm text-[#2F3020] placeholder:text-[#636553]/55 focus:border-[#D96846] focus:outline-none"
                      />
                      <NeonButton
                        variant="secondary"
                        onClick={() =>
                          addCustomItem(customSubject, setCustomSubject, subjects, setSubjects)
                        }
                      >
                        <Plus className="h-4 w-4" />
                        <span>Add</span>
                      </NeonButton>
                    </div>
                  </motion.div>
                )}

                {step === 2 && (
                  <motion.div
                    key="step-2"
                    initial={{ opacity: 0, x: 14 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -14 }}
                    className="space-y-5"
                  >
                    <div className="flex items-center gap-2 text-sm text-[#636553]">
                      <Target className="h-4 w-4 text-[#D96846]" />
                      <span>Choose outcomes LoopLearn AI should optimize your sessions toward.</span>
                    </div>

                    <div className="flex flex-wrap gap-2.5">
                      {GOAL_SUGGESTIONS.map((goal) => {
                        const selected = learningGoals.includes(goal);
                        return (
                          <button
                            key={goal}
                            type="button"
                            onClick={() => toggleItem(learningGoals, setLearningGoals, goal)}
                            className={`rounded-full border px-4 py-2 text-xs font-medium transition-all cursor-pointer ${
                              selected
                                ? 'border-[#D96846] bg-[#D96846]/20 text-white shadow-[0_0_20px_-6px_rgba(217,104,70,0.65)]'
                                : 'border-[#E5E0D8] bg-[#F7F5F1]/75 text-[#636553] hover:border-[#D96846]/45'
                            }`}
                          >
                            {goal}
                          </button>
                        );
                      })}
                      {learningGoals
                        .filter((g) => !GOAL_SUGGESTIONS.includes(g))
                        .map((custom) => (
                          <button
                            key={custom}
                            type="button"
                            onClick={() => toggleItem(learningGoals, setLearningGoals, custom)}
                            className="rounded-full border border-[#D96846] bg-[#D96846]/15 px-4 py-2 text-xs font-medium text-[#2F3020] cursor-pointer"
                          >
                            {custom} ×
                          </button>
                        ))}
                    </div>

                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={customGoal}
                        onChange={(e) => setCustomGoal(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            addCustomItem(
                              customGoal,
                              setCustomGoal,
                              learningGoals,
                              setLearningGoals,
                            );
                          }
                        }}
                        placeholder="Add a personal goal (e.g., Publish first ML paper)..."
                        className="flex-1 rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 px-4 py-2.5 text-sm text-[#2F3020] placeholder:text-[#636553]/55 focus:border-[#D96846] focus:outline-none"
                      />
                      <NeonButton
                        variant="secondary"
                        onClick={() =>
                          addCustomItem(
                            customGoal,
                            setCustomGoal,
                            learningGoals,
                            setLearningGoals,
                          )
                        }
                      >
                        <Plus className="h-4 w-4" />
                        <span>Add</span>
                      </NeonButton>
                    </div>
                  </motion.div>
                )}

                {step === 3 && (
                  <motion.div
                    key="step-3"
                    initial={{ opacity: 0, x: 14 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -14 }}
                    className="space-y-5"
                  >
                    <div className="flex items-center gap-2 text-sm text-[#636553]">
                      <Zap className="h-4 w-4 text-[#D96846]" />
                      <span>
                        Optional: add any topics you find challenging so the closed-loop engine can prioritize them later.
                      </span>
                    </div>

                    {difficultTopics.length > 0 && (
                      <div className="flex flex-wrap gap-2.5">
                        {difficultTopics.map((custom) => (
                          <button
                            key={custom}
                            type="button"
                            onClick={() =>
                              toggleItem(difficultTopics, setDifficultTopics, custom)
                            }
                            className="rounded-full border border-[#D96846]/40 bg-[#D96846]/10 px-4 py-2 text-xs font-medium text-[#2F3020] cursor-pointer"
                          >
                            {custom} ×
                          </button>
                        ))}
                      </div>
                    )}

                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={customTopic}
                        onChange={(e) => setCustomTopic(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            addCustomItem(
                              customTopic,
                              setCustomTopic,
                              difficultTopics,
                              setDifficultTopics,
                            );
                          }
                        }}
                        placeholder="Add a difficult topic (e.g., Fourier Transforms)..."
                        className="flex-1 rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 px-4 py-2.5 text-sm text-[#2F3020] placeholder:text-[#636553]/55 focus:border-[#D96846] focus:outline-none"
                      />
                      <NeonButton
                        variant="secondary"
                        onClick={() =>
                          addCustomItem(
                            customTopic,
                            setCustomTopic,
                            difficultTopics,
                            setDifficultTopics,
                          )
                        }
                      >
                        <Plus className="h-4 w-4" />
                        <span>Add</span>
                      </NeonButton>
                    </div>
                  </motion.div>
                )}

                {step === 4 && (
                  <motion.div
                    key="step-4"
                    initial={{ opacity: 0, x: 14 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -14 }}
                    className="space-y-6"
                  >
                    <div className="flex items-center gap-2 text-sm text-[#636553]">
                      <Clock className="h-4 w-4 text-[#D96846]" />
                      <span>Pick your realistic daily study budget for adaptive micro-loops.</span>
                    </div>

                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                      {DAILY_TIME_PRESETS.map((preset) => {
                        const active = dailyStudyMinutes === preset.minutes;
                        return (
                          <button
                            key={preset.minutes}
                            type="button"
                            onClick={() => setDailyStudyMinutes(preset.minutes)}
                            className={`rounded-2xl border p-4 text-center transition-all cursor-pointer ${
                              active
                                ? 'border-[#D96846] bg-[#D96846]/15 shadow-[0_0_24px_-6px_rgba(217,104,70,0.65)]'
                                : 'border-[#E5E0D8] bg-[#F7F5F1]/75 hover:border-[#E5E0D8]'
                            }`}
                          >
                            <p className="font-display text-lg font-bold text-[#2F3020]">
                              {preset.label}
                            </p>
                            <p className="mt-1 font-mono text-[10px] uppercase text-[#636553]">
                              {preset.caption}
                            </p>
                          </button>
                        );
                      })}
                    </div>

                    <div className="rounded-2xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-4">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-mono uppercase text-[#636553]">Custom Slider</span>
                        <span className="font-mono font-semibold text-[#D96846]">
                          {dailyStudyMinutes} mins / day ({dailyStudyMinutes * 7} mins / week)
                        </span>
                      </div>
                      <input
                        type="range"
                        min={15}
                        max={180}
                        step={5}
                        value={dailyStudyMinutes}
                        onChange={(e) => setDailyStudyMinutes(Number(e.target.value))}
                        className="mt-3 w-full accent-[#D96846]"
                      />
                    </div>

                    {/* Live Preview of Generated Profile */}
                    <div className="rounded-2xl border border-[#D96846]/35 bg-[#D96846]/10 p-4">
                      <div className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-wider text-[#D96846]">
                        <Cpu className="h-3.5 w-3.5" />
                        <span>Live Profile Preview</span>
                      </div>
                      <p className="mt-1.5 text-sm text-[#2F3020]">
                        <strong>{previewProfile.archetype}</strong> · Mode:{' '}
                        <span className="capitalize text-[#D96846]">
                          {previewProfile.adaptiveFocusMode}
                        </span>{' '}
                        · {previewProfile.recommendedLoopCadence}
                      </p>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Wizard Footer Controls */}
              <div className="mt-8 flex items-center justify-between border-t border-[#E5E0D8] pt-6">
                <NeonButton
                  variant="secondary"
                  disabled={step === 1 || saving}
                  onClick={() => setStep((s) => Math.max(1, s - 1))}
                >
                  <ArrowLeft className="h-4 w-4" />
                  <span>Previous</span>
                </NeonButton>

                {step < 4 ? (
                  <NeonButton
                    disabled={!canAdvance()}
                    onClick={() => setStep((s) => Math.min(4, s + 1))}
                  >
                    <span>Continue</span>
                    <ArrowRight className="h-4 w-4" />
                  </NeonButton>
                ) : (
                  <NeonButton size="lg" disabled={saving} onClick={handleFinish}>
                    <Sparkles className="h-4 w-4" />
                    <span>{saving ? 'Saving to Firestore...' : 'Generate Personalized Profile'}</span>
                  </NeonButton>
                )}
              </div>
            </GlassCard>
          </div>
        )}
      </div>
    </div>
  );
}
