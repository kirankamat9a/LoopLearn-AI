import type { LoopStageId } from '@looplearn/shared';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AmbientBackdrop } from '../components/layout/AmbientBackdrop';
import { Navbar } from '../components/layout/Navbar';
import { FinalCtaFooter } from '../components/sections/FinalCtaFooter';
import { HeroSection } from '../components/sections/HeroSection';
import { SystemDrawer } from '../components/sections/SystemDrawer';
import { useAuth } from '../context/AuthContext';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { useSystemHealth } from '../hooks/useSystemHealth';

export function FoundationLanding() {
  const navigate = useNavigate();
  const { user, profile } = useAuth();
  const reducedMotion = useReducedMotion();
  const { data: health, loading: healthLoading, error: healthError, refresh } = useSystemHealth();

  const [activeStage, setActiveStage] = useState<LoopStageId>('ingest');
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);

  const handleStartLearning = () => {
    if (user) {
      navigate(profile?.onboardingCompleted ? '/dashboard' : '/onboarding');
      return;
    }
    navigate('/login');
  };

  return (
    <div className="relative flex min-h-screen flex-col text-[#2F3020]">
      <AmbientBackdrop />

      <Navbar
        health={health}
        healthLoading={healthLoading}
        onOpenDiagnostics={() => setDiagnosticsOpen(true)}
        onStartLearning={handleStartLearning}
      />

      <main className="flex-1">
        <HeroSection
          activeStage={activeStage}
          onSelectStage={setActiveStage}
          reducedMotion={reducedMotion}
          isAuthenticated={Boolean(user)}
          onStartLearning={handleStartLearning}
        />
      </main>

      <FinalCtaFooter
        health={health}
        onOpenDiagnostics={() => setDiagnosticsOpen(true)}
      />

      <SystemDrawer
        open={diagnosticsOpen}
        onClose={() => setDiagnosticsOpen(false)}
        health={health}
        loading={healthLoading}
        error={healthError}
        onRefresh={() => void refresh()}
      />
    </div>
  );
}
