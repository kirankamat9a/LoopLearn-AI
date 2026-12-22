import type {
  DashboardSectionId,
  DashboardTelemetry,
  QuizResultRecord,
  RevisionPlannerState,
  StudyNoteDocument,
} from '@looplearn/shared';
import { motion } from 'framer-motion';
import {
  Award,
  BookOpen,
  CheckCircle2,
  Flame,
  Lock,
  Sparkles,
  Target,
  Trophy,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { loadAdaptivePracticeState } from '../../lib/adaptivePracticeService';
import { loadSavedNotes } from '../../lib/notesService';
import { loadQuizResults } from '../../lib/quizResultsService';
import { loadRevisionPlannerState } from '../../lib/revisionPlannerService';
import { GlassCard } from '../ui/GlassCard';
import { NeonButton } from '../ui/NeonButton';

interface AchievementsWorkspaceProps {
  uid?: string;
  telemetry: DashboardTelemetry;
  onSelectSection: (section: DashboardSectionId) => void;
}

interface AchievementBadge {
  id: string;
  title: string;
  description: string;
  progress: number;
  target: number;
  unit: string;
  unlocked: boolean;
  accent: string;
  icon: typeof Award;
}

export function AchievementsWorkspace({
  uid,
  telemetry,
  onSelectSection,
}: AchievementsWorkspaceProps) {
  const [quizResults, setQuizResults] = useState<QuizResultRecord[]>([]);
  const [savedNotes, setSavedNotes] = useState<StudyNoteDocument[]>([]);
  const [revisionState, setRevisionState] = useState<RevisionPlannerState | null>(null);

  useEffect(() => {
    let mounted = true;
    void Promise.all([loadQuizResults(uid), loadSavedNotes(uid)]).then(
      async ([quizzes, notes]) => {
        const pState = await loadAdaptivePracticeState(uid, telemetry, quizzes);
        const rState = await loadRevisionPlannerState(uid, telemetry, pState);
        if (!mounted) return;
        setQuizResults(quizzes);
        setSavedNotes(notes);
        setRevisionState(rState);
      },
    );
    return () => {
      mounted = false;
    };
  }, [telemetry, uid]);

  const badges: AchievementBadge[] = useMemo(() => {
    const completedRevisions =
      revisionState?.tasks.filter((t) => t.status === 'completed').length ?? 0;
    const highAccuracyQuiz = quizResults.some((q) => q.accuracy >= 85) ? 1 : 0;

    return [
      {
        id: 'streak-7',
        title: 'Neural Momentum',
        description: 'Maintain a 7-day active learning streak.',
        progress: Math.min(7, telemetry.currentStreakDays),
        target: 7,
        unit: 'days',
        unlocked: telemetry.currentStreakDays >= 7,
        accent: '#D96846',
        icon: Flame,
      },
      {
        id: 'mastery-25',
        title: 'Concept Architect',
        description: 'Master 25+ core concepts above 85% accuracy.',
        progress: Math.min(25, telemetry.conceptsMastered),
        target: 25,
        unit: 'concepts',
        unlocked: telemetry.conceptsMastered >= 25,
        accent: '#D96846',
        icon: Target,
      },
      {
        id: 'quiz-ace',
        title: 'Arena Precision',
        description: 'Score 85% or higher on an AI Quiz Arena run.',
        progress: highAccuracyQuiz,
        target: 1,
        unit: 'quiz',
        unlocked: highAccuracyQuiz >= 1,
        accent: '#D96846',
        icon: Trophy,
      },
      {
        id: 'notes-smith',
        title: 'Knowledge Synthesizer',
        description: 'Create and save 3 structured study notes in Notes Studio.',
        progress: Math.min(3, savedNotes.length),
        target: 3,
        unit: 'notes',
        unlocked: savedNotes.length >= 3,
        accent: '#596235',
        icon: BookOpen,
      },
      {
        id: 'revision-loop',
        title: 'Retention Guardian',
        description: 'Complete 5 spaced-repetition revision tasks.',
        progress: Math.min(5, completedRevisions),
        target: 5,
        unit: 'reviews',
        unlocked: completedRevisions >= 5,
        accent: '#D96846',
        icon: CheckCircle2,
      },
      {
        id: 'mastery-80',
        title: 'Closed-Loop Virtuoso',
        description: 'Reach 80% overall learning mastery across your profile.',
        progress: Math.min(80, telemetry.overallMastery),
        target: 80,
        unit: '%',
        unlocked: telemetry.overallMastery >= 80,
        accent: '#D96846',
        icon: Sparkles,
      },
    ];
  }, [quizResults, revisionState?.tasks, savedNotes.length, telemetry]);

  const unlockedCount = badges.filter((b) => b.unlocked).length;

  return (
    <div className="space-y-6">
      <GlassCard elevated className="p-6 sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#D96846]/50 bg-[#D96846]/15 text-[#D96846]">
              <Award className="h-5 w-5" />
            </div>
            <div>
              <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#D96846]">
                Mastery Milestones & Streaks
              </span>
              <h1 className="font-display text-2xl font-bold text-[#2F3020]">
                Achievements ({unlockedCount} / {badges.length} Unlocked)
              </h1>
            </div>
          </div>

          <div className="flex flex-wrap gap-2.5">
            <NeonButton size="sm" variant="secondary" onClick={() => onSelectSection('quizzes')}>
              Earn in Quiz Arena
            </NeonButton>
            <NeonButton size="sm" onClick={() => onSelectSection('adaptive')}>
              Open Loop Engine
            </NeonButton>
          </div>
        </div>
      </GlassCard>

      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {badges.map((badge, idx) => {
          const Icon = badge.icon;
          const pct = Math.round((badge.progress / badge.target) * 100);
          return (
            <motion.div
              key={badge.id}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3, delay: idx * 0.04 }}
            >
              <GlassCard
                interactive
                elevated={badge.unlocked}
                className={`flex h-full flex-col justify-between p-6 ${
                  badge.unlocked ? 'border-[#D96846]/45' : 'opacity-85'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between">
                    <div
                      className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75"
                      style={
                        badge.unlocked
                          ? { boxShadow: `0 0 24px -6px ${badge.accent}` }
                          : undefined
                      }
                    >
                      <Icon
                        className="h-5 w-5"
                        style={{ color: badge.unlocked ? badge.accent : '#636553' }}
                      />
                    </div>
                    {badge.unlocked ? (
                      <span className="inline-flex items-center gap-1 rounded-full border border-[#D96846]/40 bg-[#D96846]/10 px-2.5 py-0.5 font-mono text-[10px] text-[#D96846]">
                        <CheckCircle2 className="h-3 w-3" />
                        Unlocked
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full border border-[#E5E0D8] bg-[#FFFFFF]/85 px-2.5 py-0.5 font-mono text-[10px] text-[#636553]">
                        <Lock className="h-3 w-3" />
                        In Progress
                      </span>
                    )}
                  </div>

                  <h2 className="mt-5 font-display text-lg font-bold text-[#2F3020]">
                    {badge.title}
                  </h2>
                  <p className="mt-1.5 text-xs leading-relaxed text-[#636553]">
                    {badge.description}
                  </p>
                </div>

                <div className="mt-5">
                  <div className="flex justify-between font-mono text-[11px] text-[#636553]">
                    <span>Progress</span>
                    <span className="text-[#2F3020]">
                      {badge.progress} / {badge.target} {badge.unit}
                    </span>
                  </div>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[#FFFFFF]/85">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${pct}%`,
                        background: `linear-gradient(90deg, ${badge.accent}, #D96846)`,
                      }}
                    />
                  </div>
                </div>
              </GlassCard>
            </motion.div>
          );
        })}
      </div>
    </div>
  );
}
