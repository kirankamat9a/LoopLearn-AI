import type { PreferredLearningStyle, StudentProfileDocument } from '@looplearn/shared';
import { updateProfile } from 'firebase/auth';
import {
  AlertCircle,
  BookOpen,
  Building2,
  CheckCircle2,
  GraduationCap,
  Mail,
  Plus,
  Save,
  Settings,
  SlidersHorizontal,
  Sparkles,
  User as UserIcon,
  X,
} from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { getFirebaseClientAuth } from '../../lib/firebase';
import { saveStudentProfile } from '../../lib/studentProfileService';
import { cleanSubjectList } from '../../lib/studentSubjects';
import { GlassCard } from '../ui/GlassCard';
import { NeonButton } from '../ui/NeonButton';

interface StudentSettingsWorkspaceProps {
  profile: StudentProfileDocument | null;
  isAuthenticated: boolean;
  onRefreshTelemetry?: () => void;
  onOpenDiagnostics: () => void;
}

const STYLE_OPTIONS: Array<{ id: PreferredLearningStyle; label: string; hint: string }> = [
  { id: 'visual', label: 'Visual & Conceptual', hint: 'Diagrams, mental models & intuition' },
  { id: 'socratic', label: 'Socratic Guided', hint: 'Step-by-step discovery prompts' },
  { id: 'hands-on', label: 'Applied Builder', hint: 'Code, examples & real problems' },
  { id: 'analytical', label: 'First Principles', hint: 'Formal definitions & proofs' },
];

export function StudentSettingsWorkspace({
  profile,
  isAuthenticated,
  onRefreshTelemetry,
  onOpenDiagnostics,
}: StudentSettingsWorkspaceProps) {
  const navigate = useNavigate();
  const { user, setProfileLocal, refreshProfile } = useAuth();

  const [fullName, setFullName] = useState(
    profile?.name ?? profile?.fullName ?? user?.displayName ?? '',
  );
  const [photoURL, setPhotoURL] = useState(profile?.photoURL ?? user?.photoURL ?? '');
  const [college, setCollege] = useState(profile?.college ?? profile?.institution ?? '');
  const [department, setDepartment] = useState(profile?.department ?? '');
  const [semester, setSemester] = useState(profile?.semester ?? profile?.academicYear ?? '');
  const [preferredStyle, setPreferredStyle] = useState<PreferredLearningStyle>(
    profile?.preferredLearningStyle ?? 'visual',
  );
  const [subjects, setSubjects] = useState<string[]>(() =>
    cleanSubjectList([
      ...(profile?.subjects ?? []),
      ...(profile?.learningPreferences?.subjects ?? []),
      ...(profile?.onboarding?.subjects ?? []),
    ]),
  );
  const [newSubject, setNewSubject] = useState('');
  const [dailyStudyMinutes, setDailyStudyMinutes] = useState<number>(
    profile?.onboarding?.dailyStudyMinutes ?? 45,
  );

  const [saving, setSaving] = useState(false);
  const [avatarLoadError, setAvatarLoadError] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    setFullName(profile?.name ?? profile?.fullName ?? user?.displayName ?? '');
    setPhotoURL(profile?.photoURL ?? user?.photoURL ?? '');
    setAvatarLoadError(false);
    setCollege(profile?.college ?? profile?.institution ?? '');
    setDepartment(profile?.department ?? '');
    setSemester(profile?.semester ?? profile?.academicYear ?? '');
    setPreferredStyle(profile?.preferredLearningStyle ?? 'visual');
    setSubjects(
      cleanSubjectList([
        ...(profile?.subjects ?? []),
        ...(profile?.learningPreferences?.subjects ?? []),
        ...(profile?.onboarding?.subjects ?? []),
      ]),
    );
    setDailyStudyMinutes(profile?.onboarding?.dailyStudyMinutes ?? 45);
  }, [profile, user]);

  const syncedEmail = user?.email ?? profile?.email ?? '';
  const displayTitle = fullName.trim() || 'Student';
  const initials = displayTitle
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  function handleAddSubject() {
    const trimmed = newSubject.trim();
    if (!trimmed) return;
    setSubjects((prev) => cleanSubjectList([...prev, trimmed]));
    setNewSubject('');
  }

  function handleRemoveSubject(subj: string) {
    setSubjects((prev) => prev.filter((item) => item.toLowerCase() !== subj.toLowerCase()));
  }

  async function handleSaveChanges(event: FormEvent) {
    event.preventDefault();
    setStatusMessage(null);

    const trimmedName = fullName.trim();
    if (trimmedName.length < 2) {
      setStatusMessage({
        type: 'error',
        text: 'Please enter a valid display name (at least 2 characters).',
      });
      return;
    }

    const trimmedPhoto = photoURL.trim();
    if (trimmedPhoto && !/^https?:\/\//i.test(trimmedPhoto)) {
      setStatusMessage({
        type: 'error',
        text: 'Profile photo URL must start with http:// or https://, or leave it blank to use your initials.',
      });
      return;
    }

    if (!user) {
      setStatusMessage({
        type: 'error',
        text: 'Sign in with Firebase Authentication to save your profile.',
      });
      return;
    }

    setSaving(true);
    try {
      const auth = getFirebaseClientAuth();
      if (auth?.currentUser) {
        await updateProfile(auth.currentUser, {
          displayName: trimmedName,
          ...(trimmedPhoto ? { photoURL: trimmedPhoto } : {}),
        });
      }

      const now = new Date().toISOString();
      const cleanedSubjects = cleanSubjectList(subjects);
      const updatedProfile: StudentProfileDocument = {
        uid: user.uid,
        name: trimmedName,
        fullName: trimmedName,
        email: syncedEmail,
        ...(trimmedPhoto ? { photoURL: trimmedPhoto } : {}),
        institution: college.trim(),
        college: college.trim(),
        department: department.trim(),
        academicYear: semester.trim(),
        semester: semester.trim(),
        subjects: cleanedSubjects,
        preferredLearningStyle: preferredStyle,
        learningGoals: profile?.learningGoals ?? [],
        learningPreferences: {
          preferredStyle,
          goals: profile?.learningGoals ?? [],
          subjects: cleanedSubjects,
        },
        onboardingCompleted: profile?.onboardingCompleted ?? true,
        ...(profile?.onboarding
          ? {
              onboarding: {
                ...profile.onboarding,
                subjects: cleanedSubjects,
                dailyStudyMinutes,
              },
            }
          : {}),
        ...(profile?.personalizedProfile ? { personalizedProfile: profile.personalizedProfile } : {}),
        createdAt: profile?.createdAt ?? now,
        updatedAt: now,
      };

      const saved = await saveStudentProfile(updatedProfile);
      setProfileLocal(saved);
      await refreshProfile();
      onRefreshTelemetry?.();

      setStatusMessage({
        type: 'success',
        text: 'Profile and learning preferences saved to Firebase Authentication & Firestore.',
      });
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save profile changes.',
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <GlassCard elevated className="p-6 sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E5E0D8] pb-5">
          <div className="flex items-center gap-3.5">
            {photoURL.trim() && /^https?:\/\//i.test(photoURL.trim()) && !avatarLoadError ? (
              <img
                src={photoURL.trim()}
                alt={displayTitle}
                onError={() => setAvatarLoadError(true)}
                className="h-14 w-14 rounded-2xl border border-[#D96846]/35 object-cover"
              />
            ) : (
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-[#D96846] via-[#596235] to-[#D96846] font-display text-lg font-bold text-white shadow-[0_0_24px_-6px_rgba(217,104,70,0.65)]">
                {initials || 'ST'}
              </div>
            )}
            <div>
              <div className="flex items-center gap-2">
                <Settings className="h-4 w-4 text-[#D96846]" />
                <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#D96846]">
                  Student Profile & Settings
                </span>
              </div>
              <h1 className="mt-0.5 font-display text-2xl font-bold text-[#2F3020]">
                {displayTitle}
              </h1>
              <p className="text-xs text-[#636553]">
                {syncedEmail || 'Authenticated student account'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2.5">
            <NeonButton variant="secondary" size="sm" onClick={() => navigate('/onboarding')}>
              <SlidersHorizontal className="h-3.5 w-3.5 text-[#D96846]" />
              <span>Recalibrate Onboarding</span>
            </NeonButton>
            <NeonButton variant="secondary" size="sm" onClick={onOpenDiagnostics}>
              <Sparkles className="h-3.5 w-3.5 text-[#D96846]" />
              <span>System Readiness</span>
            </NeonButton>
          </div>
        </div>

        {statusMessage && (
          <div
            className={`mt-5 flex items-start gap-2.5 rounded-xl border p-3.5 text-xs font-medium ${
              statusMessage.type === 'success'
                ? 'border-[#596235]/30 bg-[#596235]/10 text-[#596235]'
                : 'border-rose-500/40 bg-rose-500/10 text-[#B91C1C]'
            }`}
          >
            {statusMessage.type === 'success' ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            )}
            <span>{statusMessage.text}</span>
          </div>
        )}

        <form onSubmit={handleSaveChanges} className="mt-6 space-y-6">
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            <div>
              <label
                htmlFor="settings-fullname"
                className="flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-[#636553]"
              >
                <UserIcon className="h-3.5 w-3.5 text-[#D96846]" />
                <span>Display Name</span>
              </label>
              <input
                id="settings-fullname"
                type="text"
                required
                minLength={2}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Your full name"
                className="mt-1.5 w-full rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 px-3.5 py-2.5 text-sm text-[#2F3020] outline-none transition-colors focus:border-[#D96846] focus:bg-[#FFFFFF]/85"
              />
            </div>

            <div>
              <label
                htmlFor="settings-email"
                className="flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-[#636553]"
              >
                <Mail className="h-3.5 w-3.5 text-[#596235]" />
                <span>Email Address (Synced with Account)</span>
              </label>
              <input
                id="settings-email"
                type="email"
                readOnly
                value={syncedEmail}
                className="mt-1.5 w-full cursor-not-allowed rounded-xl border border-[#E5E0D8] bg-[#FFFFFF]/85 px-3.5 py-2.5 text-sm text-[#636553] outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="settings-college"
                className="flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-[#636553]"
              >
                <Building2 className="h-3.5 w-3.5 text-[#D96846]" />
                <span>College / Institution (Optional)</span>
              </label>
              <input
                id="settings-college"
                type="text"
                value={college}
                onChange={(e) => setCollege(e.target.value)}
                placeholder="e.g., VTU / MIT / State University"
                className="mt-1.5 w-full rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 px-3.5 py-2.5 text-sm text-[#2F3020] outline-none transition-colors focus:border-[#D96846] focus:bg-[#FFFFFF]/85"
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="settings-dept"
                  className="flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-[#636553]"
                >
                  <GraduationCap className="h-3.5 w-3.5 text-[#596235]" />
                  <span>Department / Branch</span>
                </label>
                <input
                  id="settings-dept"
                  type="text"
                  value={department}
                  onChange={(e) => setDepartment(e.target.value)}
                  placeholder="e.g., CSE / AI & ML"
                  className="mt-1.5 w-full rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 px-3.5 py-2.5 text-sm text-[#2F3020] outline-none transition-colors focus:border-[#D96846] focus:bg-[#FFFFFF]/85"
                />
              </div>

              <div>
                <label
                  htmlFor="settings-semester"
                  className="block font-mono text-[11px] font-semibold uppercase tracking-wider text-[#636553]"
                >
                  Current Semester
                </label>
                <input
                  id="settings-semester"
                  type="text"
                  value={semester}
                  onChange={(e) => setSemester(e.target.value)}
                  placeholder="e.g., 6th Sem / 3rd Year"
                  className="mt-1.5 w-full rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 px-3.5 py-2.5 text-sm text-[#2F3020] outline-none transition-colors focus:border-[#D96846] focus:bg-[#FFFFFF]/85"
                />
              </div>
            </div>

            <div className="md:col-span-2">
              <label
                htmlFor="settings-photo"
                className="block font-mono text-[11px] font-semibold uppercase tracking-wider text-[#636553]"
              >
                Profile Photo URL (Optional — defaults to initials)
              </label>
              <input
                id="settings-photo"
                type="url"
                value={photoURL}
                onChange={(e) => {
                  setPhotoURL(e.target.value);
                  setAvatarLoadError(false);
                }}
                placeholder="https://..."
                className="mt-1.5 w-full rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 px-3.5 py-2.5 text-sm text-[#2F3020] outline-none transition-colors focus:border-[#D96846] focus:bg-[#FFFFFF]/85"
              />
            </div>
          </div>

          {/* Synchronized Student Subjects */}
          <div className="rounded-2xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-5">
            <div className="flex items-center gap-2">
              <BookOpen className="h-4 w-4 text-[#D96846]" />
              <h2 className="font-display text-sm font-bold text-[#2F3020]">
                My Study Subjects
              </h2>
            </div>
            <p className="mt-1 text-xs text-[#636553]">
              Subjects added here synchronize across AI Tutor, Flashcards, Quiz Arena, and Notes Studio.
            </p>

            <div className="mt-3 flex flex-wrap gap-2">
              {subjects.length === 0 ? (
                <span className="text-xs italic text-[#636553]">No subjects added yet.</span>
              ) : (
                subjects.map((subj) => (
                  <span
                    key={subj}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[#D96846]/25 bg-[#FFFFFF]/85 px-3 py-1 text-xs font-medium text-[#2F3020] shadow-2xs"
                  >
                    <span>{subj}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveSubject(subj)}
                      aria-label={`Remove ${subj}`}
                      className="rounded-full p-0.5 text-[#636553] hover:bg-rose-500/10 hover:text-[#B91C1C] cursor-pointer"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))
              )}
            </div>

            <div className="mt-3 flex flex-wrap gap-2">
              <input
                type="text"
                value={newSubject}
                onChange={(e) => setNewSubject(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddSubject();
                  }
                }}
                placeholder="Add subject (e.g., Operating Systems, ATC)..."
                className="min-w-[220px] flex-1 rounded-xl border border-[#E5E0D8] bg-[#FFFFFF]/85 px-3.5 py-2 text-xs text-[#2F3020] outline-none focus:border-[#D96846]"
              />
              <button
                type="button"
                onClick={handleAddSubject}
                className="inline-flex items-center gap-1 rounded-xl border border-[#D96846]/30 bg-[#FFFFFF]/85 px-3.5 py-2 text-xs font-semibold text-[#D96846] hover:bg-[#D96846]/8 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add Subject</span>
              </button>
            </div>
          </div>

          {/* Learning Preferences */}
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            <div>
              <span className="block font-mono text-[11px] font-semibold uppercase tracking-wider text-[#636553]">
                Preferred Learning Style
              </span>
              <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {STYLE_OPTIONS.map((opt) => {
                  const selected = preferredStyle === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setPreferredStyle(opt.id)}
                      className={`rounded-xl border p-3 text-left transition-all cursor-pointer ${
                        selected
                          ? 'border-[#D96846] bg-[#D96846]/8 text-[#2F3020]'
                          : 'border-[#E5E0D8] bg-[#F7F5F1]/75 text-[#636553] hover:border-[#D96846]/40'
                      }`}
                    >
                      <p className="font-display text-xs font-bold text-[#2F3020]">{opt.label}</p>
                      <p className="mt-0.5 text-[11px] text-[#636553]">{opt.hint}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label
                htmlFor="settings-daily-mins"
                className="block font-mono text-[11px] font-semibold uppercase tracking-wider text-[#636553]"
              >
                Daily Study Target (Minutes)
              </label>
              <input
                id="settings-daily-mins"
                type="number"
                min={10}
                max={480}
                step={5}
                value={dailyStudyMinutes}
                onChange={(e) => setDailyStudyMinutes(Math.max(10, Number(e.target.value) || 30))}
                className="mt-2 w-full rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 px-3.5 py-2.5 text-sm text-[#2F3020] outline-none focus:border-[#D96846] focus:bg-[#FFFFFF]/85"
              />
              <p className="mt-1.5 text-xs text-[#636553]">
                Used by the Revision Planner to schedule spaced-repetition blocks within your daily budget.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E5E0D8] pt-5">
            <span className="text-xs text-[#636553]">
              {isAuthenticated
                ? 'Changes synchronize strictly with your own Firebase UID record.'
                : 'Sign in required to persist account changes.'}
            </span>
            <NeonButton type="submit" disabled={saving || !isAuthenticated}>
              <Save className="h-4 w-4" />
              <span>{saving ? 'Saving Changes...' : 'Save Changes'}</span>
            </NeonButton>
          </div>
        </form>
      </GlassCard>
    </div>
  );
}
