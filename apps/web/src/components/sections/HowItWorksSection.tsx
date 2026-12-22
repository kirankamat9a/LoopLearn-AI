import type { LoopStageId, SixStageId } from '@looplearn/shared';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Cpu,
  Dumbbell,
  RefreshCw,
  SearchCheck,
  TrendingUp,
} from 'lucide-react';
import { useState } from 'react';
import { GlassCard } from '../ui/GlassCard';
import { SectionHeader } from '../ui/SectionHeader';

interface HowItWorksSectionProps {
  onSyncHeroCore?: (stage: LoopStageId) => void;
}

interface SixStageItem {
  id: SixStageId;
  coreStage: LoopStageId;
  step: string;
  label: string;
  title: string;
  description: string;
  telemetry: string;
  accent: string;
  icon: typeof BookOpen;
}

const SIX_STAGES: SixStageItem[] = [
  {
    id: 'learn',
    coreStage: 'ingest',
    step: '01',
    label: 'LEARN',
    title: 'Ingest & Conceptualize',
    description:
      'Upload PDFs or select a topic. LoopLearn extracts semantic chunks and distills core mental models tailored to your baseline.',
    telemetry: 'RAG Semantic Grounding',
    accent: '#D96846',
    icon: BookOpen,
  },
  {
    id: 'practice',
    coreStage: 'ingest',
    step: '02',
    label: 'PRACTICE',
    title: 'Active Recall Synthesis',
    description:
      'Apply concepts immediately through dynamic micro-prompts and scenario challenges rather than passive rereading.',
    telemetry: 'Targeted Challenge Prompt',
    accent: '#596235',
    icon: Dumbbell,
  },
  {
    id: 'evaluate',
    coreStage: 'diagnose',
    step: '03',
    label: 'EVALUATE',
    title: 'Deep Reasoning Inspection',
    description:
      'Gemini evaluates the logic behind your explanation against retrieved source truth—not just surface keyword matching.',
    telemetry: 'Structured AI Evaluation',
    accent: '#D96846',
    icon: CheckCircle2,
  },
  {
    id: 'identify',
    coreStage: 'diagnose',
    step: '04',
    label: 'IDENTIFY',
    title: 'Misconception Pinpointing',
    description:
      'Surfaces exact knowledge blind spots, flawed assumptions, and fragile dependencies inside your cognitive map.',
    telemetry: 'Gap Vector Detection',
    accent: '#D96846',
    icon: SearchCheck,
  },
  {
    id: 'adapt',
    coreStage: 'adapt',
    step: '05',
    label: 'ADAPT',
    title: 'Pedagogical Re-Routing',
    description:
      'Automatically chooses scaffold, remediate, reinforce, or challenge mode and generates your next optimal question.',
    telemetry: '4-Mode Adaptive Engine',
    accent: '#D96846',
    icon: Cpu,
  },
  {
    id: 'improve',
    coreStage: 'calibrate',
    step: '06',
    label: 'IMPROVE',
    title: 'Continuous Mastery Compounding',
    description:
      'Recalibrates your mastery score and spaced-revision schedule so every cycle measurably accelerates retention.',
    telemetry: 'Closed-Loop Delta Sync',
    accent: '#D96846',
    icon: TrendingUp,
  },
];

export function HowItWorksSection({ onSyncHeroCore }: HowItWorksSectionProps) {
  const [selectedId, setSelectedId] = useState<SixStageId>('learn');
  const active = SIX_STAGES.find((s) => s.id === selectedId) ?? SIX_STAGES[0];

  const handleSelect = (item: SixStageItem) => {
    setSelectedId(item.id);
    onSyncHeroCore?.(item.coreStage);
  };

  return (
    <section id="how-it-works" className="relative py-24 lg:py-32">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.25 }}
          transition={{ duration: 0.6 }}
        >
          <SectionHeader
            eyebrow="How It Works"
            title="Six Stages. One Unbroken Feedback Loop."
            description="Every learning session flows through a self-reinforcing cycle that turns every mistake into diagnostic signal and every insight into lasting mastery."
            align="center"
          />
        </motion.div>

        {/* Animated Six-Stage Cycle Pipeline */}
        <div className="mt-16 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
          {SIX_STAGES.map((stage, index) => {
            const Icon = stage.icon;
            const isSelected = stage.id === selectedId;

            return (
              <motion.div
                key={stage.id}
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.2 }}
                transition={{ duration: 0.45, delay: index * 0.06 }}
                className="relative flex items-stretch"
              >
                <button
                  type="button"
                  onClick={() => handleSelect(stage)}
                  className={`group relative flex w-full flex-col justify-between rounded-2xl border p-5 text-left transition-all duration-300 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D96846] ${
                    isSelected
                      ? 'glass-panel-elevated border-[#D96846]/60 -translate-y-1'
                      : 'glass-panel border-[#E5E0D8] hover:border-[#D96846]/50 hover:-translate-y-0.5'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[11px] font-semibold" style={{ color: stage.accent }}>
                      {stage.step}
                    </span>
                    <div
                      className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#E5E0D8] bg-[#F7F5F1]/75"
                      style={
                        isSelected ? { boxShadow: `0 0 18px -4px ${stage.accent}` } : undefined
                      }
                    >
                      <Icon className="h-4 w-4" style={{ color: stage.accent }} />
                    </div>
                  </div>

                  <div className="mt-5">
                    <p className="font-mono text-xs font-bold tracking-[0.16em] text-[#2F3020]">
                      {stage.label}
                    </p>
                    <p className="mt-1 text-xs text-[#636553]">{stage.title}</p>
                  </div>

                  {isSelected && (
                    <motion.div
                      layoutId="six-stage-underline"
                      className="mt-4 h-0.5 w-full rounded-full"
                      style={{
                        background: `linear-gradient(90deg, ${stage.accent}, #D96846)`,
                      }}
                    />
                  )}
                </button>

                {index < SIX_STAGES.length - 1 && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute -right-2.5 top-1/2 z-10 hidden -translate-y-1/2 lg:flex"
                  >
                    <ArrowRight className="h-4 w-4 text-[#D96846]/70" />
                  </div>
                )}
              </motion.div>
            );
          })}
        </div>

        {/* Active Stage Detail Readout */}
        <motion.div
          key={active.id}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3 }}
          className="mt-6"
        >
          <GlassCard className="flex flex-col items-start justify-between gap-6 p-6 sm:flex-row sm:items-center sm:p-8">
            <div className="max-w-2xl">
              <div className="flex items-center gap-2.5">
                <RefreshCw className="h-4 w-4 text-[#D96846]" />
                <span className="font-mono text-xs uppercase tracking-[0.18em] text-[#D96846]">
                  Stage {active.step} · {active.label}
                </span>
              </div>
              <h3 className="mt-2 font-display text-2xl font-bold text-[#2F3020]">
                {active.title}
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-[#636553] sm:text-base">
                {active.description}
              </p>
            </div>

            <div className="shrink-0 rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 px-5 py-3.5">
              <p className="font-mono text-[10px] uppercase tracking-wider text-[#636553]">
                Engine Module
              </p>
              <p className="mt-1 font-display text-sm font-semibold text-[#2F3020]">
                {active.telemetry}
              </p>
            </div>
          </GlassCard>
        </motion.div>
      </div>
    </section>
  );
}
