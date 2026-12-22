import { motion } from 'framer-motion';
import {
  ArrowUpRight,
  BarChart3,
  Bot,
  FileText,
  Layers,
  Repeat,
  Sparkles,
} from 'lucide-react';
import { SectionHeader } from '../ui/SectionHeader';

interface FeaturesSectionProps {
  onActionSelect: (target: 'probe' | 'pdf' | 'analytics') => void;
}

const FEATURES = [
  {
    icon: Bot,
    title: 'AI Tutor',
    subtitle: 'Socratic Concept Mentor',
    description:
      'Converses with awareness of your current mastery score, guiding you to breakthroughs instead of spoiling answers.',
    accent: '#D96846',
    actionLabel: 'Launch AI Probe',
    target: 'probe' as const,
  },
  {
    icon: FileText,
    title: 'Smart PDF Learning',
    subtitle: 'PDF.js + Vector Embeddings',
    description:
      'Drop dense textbooks or lecture slides to instantly extract, chunk, and index grounded knowledge in your private vault.',
    accent: '#D96846',
    actionLabel: 'Index a PDF',
    target: 'pdf' as const,
  },
  {
    icon: Sparkles,
    title: 'AI Quiz Generator',
    subtitle: 'Diagnostic Micro-Checks',
    description:
      'Synthesizes targeted conceptual questions calibrated to test mental models rather than rote memorization.',
    accent: '#D96846',
    actionLabel: 'Test Generator',
    target: 'probe' as const,
  },
  {
    icon: Layers,
    title: 'Adaptive Practice',
    subtitle: '4-Mode Difficulty Shift',
    description:
      'Continuously switches between scaffolding, remediation, reinforcement, and challenge based on your live delta.',
    accent: '#596235',
    actionLabel: 'Explore Loop',
    target: 'probe' as const,
  },
  {
    icon: Repeat,
    title: 'Smart Revision',
    subtitle: 'Retention-Aware Scheduling',
    description:
      'Identifies fragile concepts before memory decay sets in and surfaces high-leverage micro-reviews.',
    accent: '#D96846',
    actionLabel: 'Inspect Curve',
    target: 'analytics' as const,
  },
  {
    icon: BarChart3,
    title: 'Learning Analytics',
    subtitle: 'Real-Time Mastery Telemetry',
    description:
      'Visualizes concept velocity, misconception patterns, and closed-loop growth trajectories with Recharts.',
    accent: '#D96846',
    actionLabel: 'View Telemetry',
    target: 'analytics' as const,
  },
];

export function FeaturesSection({ onActionSelect }: FeaturesSectionProps) {
  return (
    <section id="features" className="relative py-24 lg:py-32">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.25 }}
          transition={{ duration: 0.6 }}
        >
          <SectionHeader
            eyebrow="Powerful Features"
            title="Six Precision Instruments for Accelerated Mastery."
            description="Crafted as modular AI capabilities that share one unified learner graph—from PDF ingestion to closed-loop mastery analytics."
          />
        </motion.div>

        <div className="mt-14 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((feature, idx) => {
            const Icon = feature.icon;
            return (
              <motion.div
                key={feature.title}
                initial={{ opacity: 0, y: 24 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.2 }}
                transition={{ duration: 0.5, delay: idx * 0.06 }}
                whileHover={{ y: -6, transition: { duration: 0.22 } }}
                className="group glass-panel relative flex flex-col justify-between rounded-2xl p-7 transition-all duration-300 hover:border-[#D96846]/50 hover:shadow-[0_28px_72px_-16px_rgba(217,104,70,0.22)]"
              >
                {/* Top specular glow */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-8 top-0 h-px opacity-60 transition-opacity group-hover:opacity-100"
                  style={{
                    background: `linear-gradient(90deg, transparent, ${feature.accent}, transparent)`,
                  }}
                />

                <div>
                  <div className="flex items-center justify-between">
                    <div
                      className="flex h-12 w-12 items-center justify-center rounded-2xl border border-[#E5E0D8] bg-[#F7F5F1]/75 transition-transform duration-300 group-hover:scale-105"
                      style={{ boxShadow: `0 0 28px -8px ${feature.accent}` }}
                    >
                      <Icon className="h-5 w-5" style={{ color: feature.accent }} />
                    </div>
                    <span className="font-mono text-[10px] uppercase tracking-widest text-[#636553]">
                      {feature.subtitle}
                    </span>
                  </div>

                  <h3 className="mt-6 font-display text-xl font-bold text-[#2F3020]">
                    {feature.title}
                  </h3>
                  <p className="mt-3 text-sm leading-relaxed text-[#636553]">
                    {feature.description}
                  </p>
                </div>

                <div className="mt-6 pt-4 border-t border-[#E5E0D8]">
                  <button
                    type="button"
                    onClick={() => onActionSelect(feature.target)}
                    className="inline-flex items-center gap-1.5 font-mono text-xs font-medium text-[#D96846] transition-colors hover:text-[#2F3020] cursor-pointer focus-visible:outline-none"
                  >
                    <span>{feature.actionLabel}</span>
                    <ArrowUpRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                  </button>
                </div>
              </motion.div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
