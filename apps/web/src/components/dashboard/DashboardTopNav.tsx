import type { DashboardSectionId, DashboardTelemetry } from '@looplearn/shared';
import {
  Activity,
  Bell,
  Flame,
  LogIn,
  LogOut,
  Menu,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { SIDEBAR_ITEMS } from './DashboardSidebar';

interface NotificationItem {
  id: string;
  title: string;
  detail: string;
  time: string;
  unread: boolean;
}

interface DashboardTopNavProps {
  studentName: string;
  studentEmail: string;
  studentPhotoUrl?: string;
  isAuthenticated: boolean;
  telemetry: DashboardTelemetry;
  onOpenMobileSidebar: () => void;
  onNavigateSection: (section: DashboardSectionId, focusTopic?: string) => void;
  onOpenDiagnostics: () => void;
  onLogout: () => void;
}

export function DashboardTopNav({
  studentName,
  studentEmail,
  studentPhotoUrl,
  isAuthenticated,
  telemetry,
  onOpenMobileSidebar,
  onNavigateSection,
  onOpenDiagnostics,
  onLogout,
}: DashboardTopNavProps) {
  const navigate = useNavigate();

  const [query, setQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);

  const [dismissedIds, setDismissedIds] = useState<string[]>([]);
  const [avatarFailed, setAvatarFailed] = useState(false);

  const notifications = useMemo<NotificationItem[]>(() => {
    const list: NotificationItem[] = [];
    if (telemetry.hasMasteryData && telemetry.aiRecommendation.headline && telemetry.aiRecommendation.focusTopic) {
      list.push({
        id: 'n-rec',
        title: 'Closed-Loop Recommendation',
        detail: telemetry.aiRecommendation.headline,
        time: 'Live',
        unread: !dismissedIds.includes('n-rec'),
      });
    }
    if (telemetry.upcomingRevision.length > 0) {
      list.push({
        id: 'n-rev',
        title: 'Spaced Revision Window',
        detail: `${telemetry.upcomingRevision[0].topic} scheduled for ${telemetry.upcomingRevision[0].dueLabel}.`,
        time: 'Upcoming',
        unread: !dismissedIds.includes('n-rev'),
      });
    }
    if (telemetry.currentStreakDays > 0) {
      list.push({
        id: 'n-streak',
        title: `${telemetry.currentStreakDays}-Day Study Streak`,
        detail: `Verified across ${telemetry.quizzesCompleted} quiz(zes) and recorded sessions.`,
        time: 'Active',
        unread: !dismissedIds.includes('n-streak'),
      });
    }
    return list;
  }, [
    dismissedIds,
    telemetry.aiRecommendation.focusTopic,
    telemetry.aiRecommendation.headline,
    telemetry.currentStreakDays,
    telemetry.hasMasteryData,
    telemetry.quizzesCompleted,
    telemetry.upcomingRevision,
  ]);

  const unreadCount = notifications.filter((n) => n.unread).length;

  const searchResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];

    const navMatches = SIDEBAR_ITEMS.filter((item) =>
      item.label.toLowerCase().includes(q),
    ).map((item) => ({
      id: `nav-${item.id}`,
      label: item.label,
      category: 'Workspace View',
      section: item.id,
      topic: undefined as string | undefined,
    }));

    const topicMatches = telemetry.weakConcepts
      .filter(
        (c) =>
          c.topic.toLowerCase().includes(q) || c.subject.toLowerCase().includes(q),
      )
      .map((c) => ({
        id: `topic-${c.id}`,
        label: c.topic,
        category: `Weak Concept · ${c.subject}`,
        section: 'ai-tutor' as DashboardSectionId,
        topic: c.topic,
      }));

    const subjectMatches = telemetry.subjectPerformance
      .filter((s) => s.subject.toLowerCase().includes(q))
      .map((s) => ({
        id: `subj-${s.subject}`,
        label: s.subject,
        category: `Subject · ${s.mastery}% mastery`,
        section: 'analytics' as DashboardSectionId,
        topic: s.subject,
      }));

    return [...navMatches, ...topicMatches, ...subjectMatches].slice(0, 6);
  }, [query, telemetry.subjectPerformance, telemetry.weakConcepts]);

  const initials = studentName
    .split(/\s+/)
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <header className="sticky top-0 z-30 border-b border-[#E5E0D8] bg-[#FFFFFF]">
      <div className="flex items-center justify-between gap-4 px-4 py-3.5 sm:px-6 lg:px-8">
        {/* Left: Mobile Trigger + Live Search */}
        <div className="flex flex-1 items-center gap-3">
          <button
            type="button"
            onClick={onOpenMobileSidebar}
            aria-label="Open navigation menu"
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[#E5E0D8] bg-[#FFFFFF]/85 text-[#2F3020] lg:hidden cursor-pointer"
          >
            <Menu className="h-5 w-5" />
          </button>

          <div className="relative w-full max-w-md">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#636553]" />
            <input
              type="search"
              value={query}
              onFocus={() => setSearchFocused(true)}
              onBlur={() => setTimeout(() => setSearchFocused(false), 160)}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search subjects, weak concepts, quizzes, tools..."
              className="w-full rounded-xl border border-[#E5E0D8] bg-[#FFFFFF]/85 py-2.5 pl-10 pr-4 text-xs sm:text-sm text-[#2F3020] placeholder:text-[#636553]/65 focus:border-[#D96846] focus:outline-none"
            />

            {searchFocused && searchResults.length > 0 && (
              <div className="glass-panel-elevated absolute left-0 right-0 top-12 z-40 rounded-xl p-2">
                {searchResults.map((res) => (
                  <button
                    key={res.id}
                    type="button"
                    onMouseDown={() => {
                      onNavigateSection(res.section, res.topic);
                      setQuery('');
                    }}
                    className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs transition-colors hover:bg-[#FFFFFF]/85 cursor-pointer"
                  >
                    <span className="font-medium text-[#2F3020]">{res.label}</span>
                    <span className="font-mono text-[10px] text-[#D96846]">
                      {res.category}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right: Streak, Notifications, System, Avatar */}
        <div className="flex items-center gap-2.5 sm:gap-3">
          {/* Learning Streak */}
          <button
            type="button"
            onClick={() => onNavigateSection('achievements')}
            className="hidden items-center gap-2 rounded-xl border border-[#D96846]/35 bg-[#D96846]/10 px-3 py-2 text-xs font-semibold text-[#2F3020] transition-colors hover:border-[#D96846]/70 sm:inline-flex cursor-pointer"
          >
            <Flame className="h-4 w-4 text-[#D96846]" />
            <span>{telemetry.currentStreakDays}-Day Streak</span>
          </button>

          {/* Notifications */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setNotifOpen((prev) => !prev);
                setProfileOpen(false);
              }}
              aria-label="Notifications"
              className="relative flex h-10 w-10 items-center justify-center rounded-xl border border-[#E5E0D8] bg-[#FFFFFF]/85 text-[#636553] transition-colors hover:border-[#D96846]/50 hover:text-[#2F3020] cursor-pointer"
            >
              <Bell className="h-4 w-4" />
              {unreadCount > 0 && (
                <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-[#D96846] shadow-[0_0_8px_#D96846]" />
              )}
            </button>

            {notifOpen && (
              <div className="glass-panel-elevated absolute right-0 top-12 z-40 w-80 rounded-2xl p-4">
                <div className="flex items-center justify-between border-b border-[#E5E0D8] pb-2.5">
                  <span className="font-display text-sm font-semibold text-[#2F3020]">
                    Notifications
                  </span>
                  <button
                    type="button"
                    onClick={() => setDismissedIds(notifications.map((n) => n.id))}
                    className="font-mono text-[10px] text-[#D96846] hover:underline cursor-pointer"
                  >
                    Mark all read
                  </button>
                </div>
                <div className="mt-3 space-y-2.5">
                  {notifications.length === 0 ? (
                    <p className="rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-3 text-center text-xs text-[#636553]">
                      No learning activity notifications yet.
                    </p>
                  ) : (
                    notifications.map((n) => (
                      <div
                        key={n.id}
                        className={`rounded-xl border p-3 text-xs ${
                          n.unread
                            ? 'border-[#D96846]/35 bg-[#D96846]/8'
                            : 'border-[#E5E0D8] bg-[#F7F5F1]/75'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-[#2F3020]">{n.title}</span>
                          <span className="font-mono text-[10px] text-[#636553]">{n.time}</span>
                        </div>
                        <p className="mt-1 text-[#636553]">{n.detail}</p>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Profile Avatar Menu */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setProfileOpen((prev) => !prev);
                setNotifOpen(false);
              }}
              className="flex items-center gap-2.5 rounded-xl border border-[#E5E0D8] bg-[#FFFFFF]/85 py-1.5 pl-1.5 pr-3 transition-colors hover:border-[#D96846]/60 cursor-pointer"
            >
              {studentPhotoUrl && /^https?:\/\//i.test(studentPhotoUrl) && !avatarFailed ? (
                <img
                  src={studentPhotoUrl}
                  alt={studentName}
                  onError={() => setAvatarFailed(true)}
                  className="h-7 w-7 rounded-lg object-cover"
                />
              ) : (
                <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-[#D96846] via-[#596235] to-[#D96846] font-display text-xs font-bold text-white">
                  {initials || 'LL'}
                </div>
              )}
              <span className="hidden max-w-[110px] truncate text-xs font-medium text-[#2F3020] md:inline">
                {studentName}
              </span>
            </button>

            {profileOpen && (
              <div className="glass-panel-elevated absolute right-0 top-12 z-40 w-60 rounded-2xl p-2 text-xs">
                <div className="border-b border-[#E5E0D8] px-3 py-2.5">
                  <p className="truncate font-display font-semibold text-[#2F3020]">
                    {studentName}
                  </p>
                  {studentEmail && (
                    <p className="mt-0.5 truncate font-mono text-[10px] text-[#D96846]">
                      {studentEmail}
                    </p>
                  )}
                  <p className="mt-0.5 font-mono text-[10px] text-[#636553]">
                    {isAuthenticated ? 'Firestore Sync Active' : 'Demo Telemetry Preview'}
                  </p>
                </div>

                <div className="mt-1 space-y-1">
                  <button
                    type="button"
                    onClick={() => {
                      setProfileOpen(false);
                      onNavigateSection('settings');
                    }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[#636553] hover:bg-[#FFFFFF]/85 hover:text-[#2F3020] cursor-pointer"
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5 text-[#D96846]" />
                    <span>Profile & Settings</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setProfileOpen(false);
                      onOpenDiagnostics();
                    }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[#636553] hover:bg-[#FFFFFF]/85 hover:text-[#2F3020] cursor-pointer"
                  >
                    <Activity className="h-3.5 w-3.5 text-[#D96846]" />
                    <span>System Readiness</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setProfileOpen(false);
                      navigate('/onboarding');
                    }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[#636553] hover:bg-[#FFFFFF]/85 hover:text-[#2F3020] cursor-pointer"
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5 text-[#D96846]" />
                    <span>Onboarding Calibration</span>
                  </button>

                  {isAuthenticated ? (
                    <button
                      type="button"
                      onClick={() => {
                        setProfileOpen(false);
                        onLogout();
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[#B91C1C] hover:bg-rose-500/10 cursor-pointer"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      <span>Sign Out</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setProfileOpen(false);
                        navigate('/login');
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[#D96846] hover:bg-[#D96846]/10 cursor-pointer"
                    >
                      <LogIn className="h-3.5 w-3.5" />
                      <span>Sign In / Sync Account</span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
