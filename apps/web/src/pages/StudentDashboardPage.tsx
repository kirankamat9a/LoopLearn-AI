import type { DashboardSectionId, DashboardTelemetry } from '@looplearn/shared';
import { motion } from 'framer-motion';
import { Component, useCallback, useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { DashboardSidebar } from '../components/dashboard/DashboardSidebar';
import { DashboardTopNav } from '../components/dashboard/DashboardTopNav';
import { OverviewView } from '../components/dashboard/OverviewView';
import { WorkspaceModules } from '../components/dashboard/WorkspaceModules';
import { AmbientBackdrop } from '../components/layout/AmbientBackdrop';
import { SystemDrawer } from '../components/sections/SystemDrawer';
import { useAuth } from '../context/AuthContext';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { useSystemHealth } from '../hooks/useSystemHealth';
import { apiClient } from '../lib/apiClient';
import {
  buildInitialTelemetry,
  loadDashboardTelemetry,
  persistDashboardTelemetry,
} from '../lib/dashboardDataService';

class WorkspaceErrorBoundary extends Component<
  { sectionKey: string; children: ReactNode },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidUpdate(prevProps: { sectionKey: string }) {
    if (prevProps.sectionKey !== this.props.sectionKey && this.state.error) {
      this.setState({ error: null });
    }
  }

  render() {
    if (this.state.error) {
      return (
        <div className="rounded-2xl border border-[#D96846]/45 bg-[#FFFFFF] p-6 text-sm text-[#2F3020] shadow-xs">
          <p className="font-display text-base font-bold text-[#B91C1C]">
            Unable to render this workspace
          </p>
          <p className="mt-1.5 text-xs text-[#636553]">{this.state.error.message}</p>
          <button
            type="button"
            onClick={() => this.setState({ error: null })}
            className="mt-4 rounded-xl bg-[#D96846] px-4 py-2 text-xs font-medium text-white hover:bg-[#C75938] cursor-pointer"
          >
            Retry Workspace
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export function StudentDashboardPage() {
  const navigate = useNavigate();
  const reducedMotion = useReducedMotion();
  const { user, profile, loading: authLoading, logout } = useAuth();
  const { data: health, loading: healthLoading, error: healthError, refresh } = useSystemHealth();

  const [activeSection, setActiveSection] = useState<DashboardSectionId>('overview');
  const [focusTopic, setFocusTopic] = useState<string | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);

  const [telemetry, setTelemetry] = useState<DashboardTelemetry>(() =>
    buildInitialTelemetry(profile),
  );
  const [telemetryLoading, setTelemetryLoading] = useState<boolean>(true);

  const refreshTelemetry = useCallback(() => {
    if (authLoading) return;
    setTelemetryLoading(true);
    void loadDashboardTelemetry(user?.uid, profile)
      .then((loaded) => {
        setTelemetry(loaded);
      })
      .finally(() => {
        setTelemetryLoading(false);
      });
  }, [authLoading, profile, user?.uid]);

  useEffect(() => {
    if (authLoading) return;
    let active = true;
    setTelemetryLoading(true);
    void loadDashboardTelemetry(user?.uid, profile)
      .then((loaded) => {
        if (active) {
          setTelemetry(loaded);
        }
      })
      .finally(() => {
        if (active) {
          setTelemetryLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [authLoading, profile, user?.uid]);

  const handleUpdateTelemetry = useCallback(
    (updater: (prev: DashboardTelemetry) => DashboardTelemetry) => {
      setTelemetry((prev) => {
        const next = updater(prev);
        void persistDashboardTelemetry(user?.uid, next);
        return next;
      });
    },
    [user?.uid],
  );

  const handleNavigateSection = useCallback(
    (section: DashboardSectionId, topic?: string) => {
      if (topic !== undefined) {
        setFocusTopic(topic || null);
      }
      setActiveSection(section);
      if (section === 'overview') {
        refreshTelemetry();
      }
      window.scrollTo({ top: 0, behavior: reducedMotion ? 'auto' : 'smooth' });
    },
    [reducedMotion, refreshTelemetry],
  );

  const handleCompleteRevision = useCallback(
    (revisionId: string) => {
      const target = telemetry.upcomingRevision.find((r) => r.id === revisionId);
      if (!target) return;

      void apiClient
        .saveRevisionTask({
          id: target.id,
          subject: target.subject,
          topic: target.topic,
          scheduledDay: 'Mon',
          durationMinutes: 20,
          priorityScore: 60,
          intervalDays: 3,
          repetitionCount: 1,
          nextReviewAt: new Date(Date.now() + 3 * 86_400_000).toISOString(),
          status: 'completed',
          completedAt: new Date().toISOString(),
          sourceReason: 'Completed via Dashboard Overview',
        })
        .then(() => {
          refreshTelemetry();
        })
        .catch(() => {});
    },
    [refreshTelemetry, telemetry.upcomingRevision],
  );

  const studentName =
    profile?.name?.trim() ||
    profile?.fullName?.trim() ||
    user?.displayName?.trim() ||
    user?.email?.split('@')[0] ||
    'Student';

  const studentEmail = profile?.email?.trim() || user?.email?.trim() || '';

  return (
    <div className="relative flex min-h-screen bg-[#F7F5F1] text-[#2F3020]">
      <AmbientBackdrop />

      <DashboardSidebar
        activeSection={activeSection}
        onSelectSection={(section) => handleNavigateSection(section)}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((prev) => !prev)}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
      />

      <div className="flex min-w-0 flex-1 flex-col bg-[#F7F5F1]">
        <DashboardTopNav
          studentName={studentName}
          studentEmail={studentEmail}
          studentPhotoUrl={profile?.photoURL ?? user?.photoURL ?? undefined}
          isAuthenticated={Boolean(user)}
          telemetry={telemetry}
          onOpenMobileSidebar={() => setMobileOpen(true)}
          onNavigateSection={handleNavigateSection}
          onOpenDiagnostics={() => setDiagnosticsOpen(true)}
          onLogout={async () => {
            await logout();
            navigate('/login');
          }}
        />

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          <WorkspaceErrorBoundary sectionKey={activeSection}>
            <motion.div
              key={activeSection}
              initial={reducedMotion ? false : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.2 }}
            >
              {activeSection === 'overview' ? (
                <OverviewView
                  studentName={studentName}
                  studentEmail={studentEmail}
                  profile={profile}
                  isAuthenticated={Boolean(user)}
                  telemetry={telemetry}
                  telemetryLoading={telemetryLoading}
                  reducedMotion={reducedMotion}
                  onRefreshTelemetry={refreshTelemetry}
                  onNavigateSection={handleNavigateSection}
                  onCompleteRevision={handleCompleteRevision}
                />
              ) : (
                <WorkspaceModules
                  section={activeSection}
                  uid={user?.uid}
                  studentName={studentName}
                  focusTopic={focusTopic}
                  telemetry={telemetry}
                  profile={profile}
                  isAuthenticated={Boolean(user)}
                  onUpdateTelemetry={handleUpdateTelemetry}
                  onRefreshTelemetry={refreshTelemetry}
                  onCompleteRevision={handleCompleteRevision}
                  onOpenDiagnostics={() => setDiagnosticsOpen(true)}
                  onSelectSection={handleNavigateSection}
                />
              )}
            </motion.div>
          </WorkspaceErrorBoundary>
        </main>
      </div>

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
