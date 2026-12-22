import type { SystemHealthResponse } from '@looplearn/shared';
import { Activity, Sparkles } from 'lucide-react';
import { Link } from 'react-router-dom';

interface FinalCtaFooterProps {
  health: SystemHealthResponse | null;
  onOpenDiagnostics: () => void;
}

export function FinalCtaFooter({ health, onOpenDiagnostics }: FinalCtaFooterProps) {
  const geminiReady = health?.capabilities.gemini.configured ?? false;

  return (
    <footer className="border-t border-[#E5E0D8] bg-[#F7F5F1]/90 py-6 backdrop-blur-2xl">
      <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-4 px-4 sm:flex-row sm:px-6 lg:px-8">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#D96846]/50 bg-gradient-to-br from-[#D96846]/35 to-[#D96846]/35 text-[#D96846]">
            <Sparkles className="h-4 w-4" />
          </div>
          <div>
            <span className="font-display text-sm font-bold text-[#2F3020]">
              LoopLearn <span className="text-[#D96846]">AI</span>
            </span>
            <span className="mx-2 text-[#636553]/40">·</span>
            <span className="text-xs text-[#636553]">
              Personalized Learning System Using Generative AI & Closed-Loop Feedback
            </span>
          </div>
        </div>

        <div className="flex items-center gap-4 text-xs text-[#636553]">
          <Link to="/login" className="transition-colors hover:text-[#D96846]">
            Student Sign In
          </Link>
          <button
            type="button"
            onClick={onOpenDiagnostics}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E0D8] bg-[#FFFFFF]/90 px-2.5 py-1 text-xs font-medium text-[#2F3020] transition-colors hover:border-[#D96846]/50 cursor-pointer"
          >
            <span
              className={`h-2 w-2 rounded-full ${
                geminiReady ? 'bg-[#D96846] shadow-[0_0_6px_#D96846]' : 'bg-amber-400'
              }`}
            />
            <Activity className="h-3.5 w-3.5 text-[#636553]" />
            <span>System Readiness</span>
          </button>
        </div>
      </div>
    </footer>
  );
}
