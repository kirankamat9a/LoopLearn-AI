import { motion } from 'framer-motion';
import { ArrowLeft, Sparkles } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { AmbientBackdrop } from '../layout/AmbientBackdrop';
import { AuthNeuralCanvas } from '../three/AuthNeuralCanvas';

interface AuthSplitLayoutProps {
  badge: string;
  headline: string;
  quote: string;
  quoteAttribution: string;
  accent?: string;
  children: ReactNode;
}

export function AuthSplitLayout({
  badge,
  headline,
  quote,
  quoteAttribution,
  accent = '#D96846',
  children,
}: AuthSplitLayoutProps) {
  const reducedMotion = useReducedMotion();

  return (
    <div className="relative min-h-screen overflow-hidden text-[#2F3020]">
      <AmbientBackdrop />

      <div className="mx-auto grid min-h-screen max-w-7xl grid-cols-1 lg:grid-cols-12">
        {/* LEFT PANEL: 3D Neural Network + Brand + Inspirational Message */}
        <aside className="relative flex flex-col justify-between overflow-hidden border-b border-[#E5E0D8] px-6 py-8 sm:px-10 lg:col-span-5 lg:border-b-0 lg:border-r lg:py-12">
          {/* Top Brand + Back Link */}
          <div className="relative z-10 flex items-center justify-between gap-4">
            <Link to="/" className="group inline-flex items-center gap-3 focus-visible:outline-none">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#D96846]/50 bg-gradient-to-br from-[#D96846]/35 via-[#596235]/25 to-[#D96846]/35 shadow-[0_0_24px_-4px_rgba(217,104,70,0.65)] transition-transform duration-300 group-hover:scale-105">
                <Sparkles className="h-5 w-5 text-[#D96846]" />
              </div>
              <div>
                <span className="font-display text-lg font-bold tracking-tight text-[#2F3020]">
                  LoopLearn <span className="text-[#D96846]">AI</span>
                </span>
                <p className="text-[11px] text-[#636553]">
                  Learn Smarter. Adapt Faster. Achieve More.
                </p>
              </div>
            </Link>

            <Link
              to="/"
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E0D8] bg-[#FFFFFF]/85 px-3 py-1.5 text-xs text-[#636553] transition-colors hover:border-[#D96846]/45 hover:text-[#2F3020]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Home</span>
            </Link>
          </div>

          {/* Center 3D Neural Network */}
          <div className="relative my-6 h-64 w-full sm:h-80 lg:my-0 lg:h-[380px]">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-8 rounded-full opacity-55 blur-3xl"
              style={{
                background:
                  'radial-gradient(circle, rgba(217,104,70,0.35) 0%, rgba(217,104,70,0.18) 55%, transparent 100%)',
              }}
            />
            <AuthNeuralCanvas reducedMotion={reducedMotion} accent={accent} />
          </div>

          {/* Bottom Inspirational Educational Message */}
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6 }}
            className="glass-panel relative z-10 rounded-2xl p-6"
          >
            <span className="font-mono text-[10px] uppercase tracking-[0.22em] text-[#D96846]">
              {badge}
            </span>
            <h2 className="mt-2 font-display text-xl font-bold text-[#2F3020] sm:text-2xl">
              {headline}
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-[#636553]">“{quote}”</p>
            <p className="mt-2 font-mono text-[11px] text-[#D96846]">{quoteAttribution}</p>
          </motion.div>
        </aside>

        {/* RIGHT PANEL: Form Workspace */}
        <main className="relative flex items-center justify-center px-4 py-10 sm:px-8 lg:col-span-7 lg:px-14 lg:py-12">
          <div className="w-full max-w-xl">{children}</div>
        </main>
      </div>
    </div>
  );
}
