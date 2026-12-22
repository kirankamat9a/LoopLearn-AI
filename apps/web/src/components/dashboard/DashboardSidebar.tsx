import type { DashboardSectionId } from '@looplearn/shared';
import { motion } from 'framer-motion';
import {
  Award,
  BarChart3,
  Bot,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  Compass,
  Cpu,
  FileText,
  HelpCircle,
  Home,
  Layers,
  NotebookPen,
  Settings,
  Sparkles,
  Swords,
  X,
} from 'lucide-react';
import { Link } from 'react-router-dom';

export interface SidebarNavItem {
  id: DashboardSectionId;
  label: string;
  icon: typeof Home;
  badge?: string;
}

export const SIDEBAR_ITEMS: SidebarNavItem[] = [
  { id: 'overview', label: 'Overview', icon: Home },
  { id: 'ai-tutor', label: 'AI Tutor', icon: Bot, badge: 'Live' },
  { id: 'workspace', label: 'Learning Workspace', icon: Layers },
  { id: 'documents', label: 'My Documents', icon: FileText },
  { id: 'notes', label: 'Notes Studio', icon: NotebookPen },
  { id: 'flashcards', label: 'Flashcards', icon: Layers, badge: 'SM-2' },
  { id: 'quizzes', label: 'Quiz Center', icon: HelpCircle },
  { id: 'practice', label: 'Practice Arena', icon: Swords },
  { id: 'adaptive-learning', label: 'Adaptive Learning', icon: Compass, badge: 'AI' },
  { id: 'adaptive', label: 'Loop Intelligence', icon: Cpu, badge: 'Core' },
  { id: 'revision', label: 'Revision Planner', icon: CalendarClock },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
  { id: 'achievements', label: 'Achievements', icon: Award },
  { id: 'settings', label: 'Settings', icon: Settings },
];

interface DashboardSidebarProps {
  activeSection: DashboardSectionId;
  onSelectSection: (section: DashboardSectionId) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export function DashboardSidebar({
  activeSection,
  onSelectSection,
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
}: DashboardSidebarProps) {
  const renderNavContent = (isMobile: boolean) => (
    <div className="flex h-full flex-col justify-between">
      <div>
        {/* Brand Header */}
        <div className="flex items-center justify-between border-b border-[#2F3020]/12 px-4 py-4">
          <Link to="/" className="flex items-center gap-3 overflow-hidden">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#D96846] text-white shadow-xs">
              <Sparkles className="h-4 w-4" />
            </div>
            {(!collapsed || isMobile) && (
              <div className="truncate">
                <span className="font-display text-base font-bold text-[#2F3020]">
                  LoopLearn <span className="text-[#D96846]">AI</span>
                </span>
                <p className="font-mono text-[10px] uppercase tracking-wider text-[#2F3020]/70">
                  Command Center
                </p>
              </div>
            )}
          </Link>

          {isMobile ? (
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Close navigation"
              className="rounded-lg border border-[#E2E8F0] p-1.5 text-[#64748B] hover:text-[#1E293B] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className="hidden rounded-lg border border-[#2F3020]/15 bg-white/75 p-1.5 text-[#2F3020] transition-colors hover:border-[#D96846]/50 hover:bg-white lg:inline-flex cursor-pointer"
            >
              {collapsed ? (
                <ChevronRight className="h-4 w-4" />
              ) : (
                <ChevronLeft className="h-4 w-4" />
              )}
            </button>
          )}
        </div>

        {/* Navigation Links */}
        <nav aria-label="Dashboard Navigation" className="space-y-1 p-3">
          {SIDEBAR_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                title={collapsed && !isMobile ? item.label : undefined}
                onClick={() => {
                  onSelectSection(item.id);
                  if (isMobile) onCloseMobile();
                }}
                className={`group relative flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D96846] ${
                  active
                    ? 'bg-white/90 text-[#2F3020] font-semibold shadow-xs'
                    : 'text-[#2F3020]/85 hover:bg-white/50 hover:text-[#2F3020]'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId={isMobile ? 'mobile-nav-indicator' : 'desktop-nav-indicator'}
                    className="absolute left-0 top-2 bottom-2 w-1 rounded-r-full bg-[#D96846]"
                  />
                )}
                <Icon
                  className={`h-4 w-4 shrink-0 transition-colors ${
                    active ? 'text-[#D96846]' : 'text-[#2F3020]/80 group-hover:text-[#2F3020]'
                  }`}
                />
                {(!collapsed || isMobile) && (
                  <span className="flex-1 truncate text-left">{item.label}</span>
                )}
                {(!collapsed || isMobile) && item.badge && (
                  <span className="rounded-full border border-[#596235]/30 bg-[#596235]/15 px-2 py-0.5 font-mono text-[9px] uppercase text-[#2F3020]">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Bottom Quick Return */}
      {(!collapsed || isMobile) && (
        <div className="border-t border-[#2F3020]/12 p-3">
          <Link
            to="/"
            className="flex items-center justify-between rounded-xl border border-[#2F3020]/15 bg-white/65 px-3.5 py-2.5 text-xs font-medium text-[#2F3020] transition-colors hover:border-[#D96846]/50 hover:bg-white"
          >
            <span>Public Showcase</span>
            <span className="font-mono text-[10px] text-[#D96846]">↗</span>
          </Link>
        </div>
      )}
    </div>
  );

  return (
    <>
      {/* Desktop Collapsible Rail */}
      <aside
        className={`hidden shrink-0 border-r border-[#B9B6C4] bg-[#CDCBD6] transition-all duration-300 lg:block ${
          collapsed ? 'w-[74px]' : 'w-64'
        }`}
      >
        <div className="sticky top-0 h-screen overflow-y-auto">{renderNavContent(false)}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            onClick={onCloseMobile}
            className="fixed inset-0 bg-[#2F3020]/30 backdrop-blur-xs"
          />
          <aside className="relative z-10 h-full w-72 border-r border-[#B9B6C4] bg-[#CDCBD6] overflow-y-auto">
            {renderNavContent(true)}
          </aside>
        </div>
      )}
    </>
  );
}
