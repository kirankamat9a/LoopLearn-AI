import { motion } from 'framer-motion';
import { Brain, Clock, Compass, EyeOff, Layers, Sparkles, Waypoints } from 'lucide-react';
import { GlassCard } from '../ui/GlassCard';
import { SectionHeader } from '../ui/SectionHeader';

const PROBLEM_CARDS = [
  {
    icon: Compass,
    title: 'One-Size-Fits-All Pacing',
    description:
      'Traditional courses force every learner through the exact same sequence—too slow on familiar concepts, too fast where foundational gaps exist.',
    tag: 'Rigid Sequence',
  },
  {
    icon: EyeOff,
    title: 'Zero Misconception Diagnosis',
    description:
      'Static quizzes only tell you if an answer is right or wrong. They never uncover why your mental model broke down.',
    tag: 'Surface Grading',
  },
  {
    icon: Clock,
    title: 'Silent Retention Decay',
    description:
      'Without adaptive spaced reinforcement, up to 70% of newly studied material fades before exams or real-world application.',
    tag: 'Forgetting Curve',
  },
];

const ECOSYSTEM_PILLARS = [
  {
    icon: Brain,
    title: 'Cognitive Understanding',
    detail: 'Evaluates your reasoning step by step, detecting subtle conceptual gaps in seconds.',
    accent: '#D96846',
  },
  {
    icon: Layers,
    title: 'Grounded in Your Sources',
    detail: 'Vector RAG indexes your own PDFs, textbooks, and notes—never generic textbook drift.',
    accent: '#D96846',
  },
  {
    icon: Waypoints,
    title: 'Self-Calibrating Difficulty',
    detail: 'Every interaction dynamically shifts scaffolding, practice rigor, and revision timing.',
    accent: '#D96846',
  },
];

export function LearningProblemSection() {
  return (
    <>
      {/* 1. The Learning Problem */}
      <section id="learning-problem" className="relative py-24 lg:py-32">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.25 }}
            transition={{ duration: 0.6 }}
          >
            <SectionHeader
              eyebrow="The Learning Problem"
              title="One-Size-Fits-All Education Was Built for Scale, Not Mastery."
              description="Modern learners are drowning in static slides, passive video lectures, and generic chatbots that answer questions without ever modeling what you actually understand."
            />
          </motion.div>

          <div className="mt-14 grid grid-cols-1 gap-6 md:grid-cols-3">
            {PROBLEM_CARDS.map((card, index) => {
              const Icon = card.icon;
              return (
                <motion.div
                  key={card.title}
                  initial={{ opacity: 0, y: 24 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.25 }}
                  transition={{ duration: 0.55, delay: index * 0.08 }}
                >
                  <GlassCard interactive className="h-full p-7">
                    <div className="flex items-center justify-between">
                      <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 text-[#636553]">
                        <Icon className="h-5 w-5" />
                      </div>
                      <span className="rounded-full border border-[#E5E0D8] bg-[#FFFFFF]/85 px-3 py-1 font-mono text-[10px] uppercase tracking-wider text-[#636553]">
                        {card.tag}
                      </span>
                    </div>
                    <h3 className="mt-6 font-display text-xl font-semibold text-[#2F3020]">
                      {card.title}
                    </h3>
                    <p className="mt-3 text-sm leading-relaxed text-[#636553]">
                      {card.description}
                    </p>
                  </GlassCard>
                </motion.div>
              );
            })}
          </div>
        </div>
      </section>

      {/* 2. Meet LoopLearn AI */}
      <section id="meet-looplearn" className="relative py-20 lg:py-28">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <GlassCard elevated className="p-8 sm:p-12 lg:p-16">
            <div className="grid items-center gap-12 lg:grid-cols-12">
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.25 }}
                transition={{ duration: 0.6 }}
                className="lg:col-span-6"
              >
                <div className="inline-flex items-center gap-2 rounded-full border border-[#D96846]/35 bg-[#D96846]/10 px-3.5 py-1 font-mono text-[11px] uppercase tracking-[0.2em] text-[#D96846]">
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>Meet LoopLearn AI</span>
                </div>

                <h2 className="mt-5 font-display text-3xl font-bold leading-tight text-[#2F3020] sm:text-4xl lg:text-[2.75rem]">
                  A Living Intelligence Ecosystem Built Around Your Mind.
                </h2>

                <p className="mt-5 text-base leading-relaxed text-[#636553] sm:text-lg">
                  LoopLearn AI unifies Generative AI, Retrieval-Augmented Generation, and continuous
                  performance telemetry into a single closed-loop system. Instead of giving you
                  static answers, it builds a live map of your comprehension and adapts every next
                  step in real time.
                </p>
              </motion.div>

              <div className="space-y-4 lg:col-span-6">
                {ECOSYSTEM_PILLARS.map((pillar, idx) => {
                  const Icon = pillar.icon;
                  return (
                    <motion.div
                      key={pillar.title}
                      initial={{ opacity: 0, x: 20 }}
                      whileInView={{ opacity: 1, x: 0 }}
                      viewport={{ once: true, amount: 0.25 }}
                      transition={{ duration: 0.5, delay: idx * 0.1 }}
                      className="flex items-start gap-4 rounded-2xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-5 transition-colors hover:border-[#D96846]/45"
                    >
                      <div
                        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#E5E0D8] bg-[#FFFFFF]/85"
                        style={{ boxShadow: `0 0 24px -8px ${pillar.accent}` }}
                      >
                        <Icon className="h-5 w-5" style={{ color: pillar.accent }} />
                      </div>
                      <div>
                        <h3 className="font-display text-base font-semibold text-[#2F3020]">
                          {pillar.title}
                        </h3>
                        <p className="mt-1 text-sm leading-relaxed text-[#636553]">
                          {pillar.detail}
                        </p>
                      </div>
                    </motion.div>
                  );
                })}
              </div>
            </div>
          </GlassCard>
        </div>
      </section>
    </>
  );
}
