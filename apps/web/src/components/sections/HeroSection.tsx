import type { LoopStageId } from '@looplearn/shared';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  BookOpen,
  Bot,
  Cpu,
  FileText,
  HelpCircle,
  Layers,
  Sparkles,
} from 'lucide-react';
import { NeuralCoreCanvas } from '../three/NeuralCoreCanvas';
import { NeonButton } from '../ui/NeonButton';

interface HeroSectionProps {
  activeStage: LoopStageId;
  onSelectStage: (stage: LoopStageId) => void;
  reducedMotion: boolean;
  isAuthenticated: boolean;
  onStartLearning: () => void;
}

const STAGE_CARDS: Array<{
  step: string;
  label: string;
  stage: LoopStageId;
  icon: typeof FileText;
  color: string;
}> = [
  { step: '01', label: 'My Documents', stage: 'ingest', icon: FileText, color: '#D96846' },
  { step: '02', label: 'AI Tutor', stage: 'ingest', icon: Bot, color: '#596235' },
  { step: '03', label: 'Notes Studio', stage: 'adapt', icon: BookOpen, color: '#D96846' },
  { step: '04', label: 'Flashcards', stage: 'adapt', icon: Layers, color: '#596235' },
  { step: '05', label: 'Quiz Arena', stage: 'diagnose', icon: HelpCircle, color: '#596235' },
  { step: '06', label: 'Loop Intelligence', stage: 'calibrate', icon: Cpu, color: '#D96846' },
];

export function HeroSection({
  activeStage,
  onSelectStage,
  reducedMotion,
  isAuthenticated,
  onStartLearning,
}: HeroSectionProps) {
  return (
    <section
      id="top"
      className="relative flex min-h-[calc(100vh-140px)] items-center overflow-hidden py-14 lg:py-20"
    >
      <div className="mx-auto grid w-full max-w-7xl items-center gap-12 px-4 sm:px-6 lg:grid-cols-12 lg:px-8">
        {/* LEFT SIDE */}
        <motion.div
          initial={reducedMotion ? undefined : { opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.55 }}
          className="flex flex-col items-start gap-6 lg:col-span-6"
        >
          <div className="inline-flex items-center gap-2 rounded-full border border-[#D96846]/40 bg-[#FFFFFF]/85 px-4 py-1.5 shadow-[0_0_24px_-6px_rgba(217,104,70,0.55)] backdrop-blur-xl">
            <Sparkles className="h-3.5 w-3.5 text-[#D96846]" />
            <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.2em] text-[#2F3020]">
              Personalized AI Learning Ecosystem
            </span>
          </div>

          <h1 className="font-display text-4xl font-bold leading-[1.06] tracking-tight text-[#2F3020] sm:text-5xl lg:text-[3.85rem]">
            Learn Smarter.{' '}
            <span className="animated-ai-gradient">Adapt Faster.</span>{' '}
            Achieve More.
          </h1>

          <p className="max-w-xl text-base leading-relaxed text-[#636553] sm:text-lg">
            Upload your study PDFs, ask citation-grounded questions to your AI Tutor, generate
            structured notes, reinforce memory with SM-2 flashcards, test with adaptive quizzes,
            and improve continuously through closed-loop analytics.
          </p>

          <div className="pt-1">
            <NeonButton size="lg" onClick={onStartLearning}>
              <span>{isAuthenticated ? 'Continue to Dashboard' : 'Start Learning'}</span>
              <ArrowRight className="h-4 w-4" />
            </NeonButton>
          </div>

          {/* Connected 6-Stage Preview Strip (hover/click syncs Hero 3D Core) */}
          <div className="mt-3 grid w-full grid-cols-2 gap-2.5 sm:grid-cols-3">
            {STAGE_CARDS.map((card) => {
              const Icon = card.icon;
              const active = activeStage === card.stage;
              return (
                <button
                  key={card.step}
                  type="button"
                  onMouseEnter={() => onSelectStage(card.stage)}
                  onClick={() => onSelectStage(card.stage)}
                  className={`flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-all cursor-pointer ${
                    active
                      ? 'border-[#D96846]/50 bg-[#FFFFFF]/95 shadow-[0_0_20px_-8px_rgba(217,104,70,0.45)]'
                      : 'border-[#E5E0D8] bg-[#FFFFFF]/65 hover:border-[#D96846]/45'
                  }`}
                >
                  <div
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[#E5E0D8] bg-[#F7F5F1]/80"
                    style={{ color: card.color }}
                  >
                    <Icon className="h-3.5 w-3.5" />
                  </div>
                  <div className="min-w-0">
                    <span className="block font-mono text-[9px] font-semibold text-[#636553]">
                      STAGE {card.step}
                    </span>
                    <span className="block truncate font-display text-xs font-semibold text-[#2F3020]">
                      {card.label}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </motion.div>

        {/* RIGHT SIDE: Interactive 3D Neural Sphere */}
        <motion.div
          initial={reducedMotion ? undefined : { opacity: 0, scale: 0.97 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.6, delay: 0.1 }}
          className="relative flex items-center justify-center lg:col-span-6"
        >
          <div className="glass-panel-elevated relative h-[430px] w-full overflow-hidden rounded-3xl sm:h-[490px] lg:h-[540px]">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-8 rounded-full opacity-55 blur-3xl"
              style={{
                background:
                  'radial-gradient(circle, rgba(217,104,70,0.34) 0%, rgba(89,98,53,0.22) 45%, rgba(217,104,70,0.08) 70%, transparent 100%)',
              }}
            />

            <NeuralCoreCanvas
              activeStage={activeStage}
              onSelectStage={onSelectStage}
              reducedMotion={reducedMotion}
            />

            <div className="glass-hud-pill pointer-events-none absolute inset-x-5 bottom-5 flex flex-wrap items-center justify-between gap-2 rounded-2xl px-4 py-3">
              <div>
                <p className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#D96846]">
                  Interactive Neural Loop
                </p>
                <p className="text-xs font-medium text-[#2F3020]">
                  Learn → Practice → Evaluate → Identify → Adapt → Improve
                </p>
              </div>
              <span className="rounded-full border border-[#D96846]/45 bg-[#D96846]/15 px-2.5 py-1 font-mono text-[10px] font-semibold text-[#C6B3FF]">
                Gemini + Firestore
              </span>
            </div>
          </div>
        </motion.div>
      </div>
    </section>
  );
}
