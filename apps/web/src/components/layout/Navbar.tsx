import type { SystemHealthResponse } from '@looplearn/shared';
import { Activity, ArrowRight, Sparkles } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { NeonButton } from '../ui/NeonButton';

interface NavbarProps {
  health: SystemHealthResponse | null;
  healthLoading: boolean;
  onOpenDiagnostics: () => void;
  onStartLearning: () => void;
}

export function Navbar({
  health,
  healthLoading,
  onOpenDiagnostics,
  onStartLearning,
}: NavbarProps) {
  const { user } = useAuth();
  const geminiReady = health?.capabilities.gemini.configured ?? false;

  return (
    <header className="sticky top-0 z-40 border-b border-[#E5E0D8] bg-[#F7F5F1]/80 backdrop-blur-2xl">
      <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3.5 sm:px-6 lg:px-8">
        {/* Brand Identity */}
        <Link to="/" className="group flex items-center gap-3 focus-visible:outline-none">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#D96846]/50 bg-gradient-to-br from-[#D96846]/35 via-[#596235]/25 to-[#D96846]/35 shadow-[0_0_24px_-4px_rgba(217,104,70,0.65)] transition-transform duration-200 group-hover:scale-105">
            <Sparkles className="h-5 w-5 text-[#D96846]" />
          </div>
          <div>
            <span className="font-display text-lg font-bold tracking-tight text-[#2F3020]">
              LoopLearn <span className="text-[#D96846]">AI</span>
            </span>
            <p className="hidden text-[11px] text-[#636553] sm:block">
              Personalized Generative AI Learning
            </p>
          </div>
        </Link>

        {/* Actions */}
        <div className="flex items-center gap-2.5 sm:gap-3">
          <button
            type="button"
            onClick={onOpenDiagnostics}
            className="inline-flex items-center gap-2 rounded-xl border border-[#E5E0D8] bg-[#FFFFFF]/90 px-3 py-2 text-xs font-medium text-[#2F3020] transition-colors hover:border-[#D96846]/50 hover:bg-[#EFECE6] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D96846]"
          >
            <span
              className={`h-2 w-2 rounded-full ${
                healthLoading
                  ? 'bg-[#636553]'
                  : geminiReady
                    ? 'bg-[#D96846] shadow-[0_0_8px_#D96846]'
                    : health
                      ? 'bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.85)]'
                      : 'bg-rose-400'
              }`}
            />
            <Activity className="h-3.5 w-3.5 text-[#636553]" />
            <span className="hidden md:inline">System Status</span>
          </button>

          {!user && (
            <Link
              to="/login"
              className="hidden rounded-xl border border-[#E5E0D8] bg-[#FFFFFF]/85 px-3.5 py-2 text-xs font-medium text-[#2F3020] transition-colors hover:border-[#D96846]/55 hover:bg-[#EFECE6] sm:inline-flex"
            >
              Sign In
            </Link>
          )}

          <NeonButton size="sm" onClick={onStartLearning}>
            <span>{user ? 'Continue to Dashboard' : 'Start Learning'}</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </NeonButton>
        </div>
      </div>
    </header>
  );
}
