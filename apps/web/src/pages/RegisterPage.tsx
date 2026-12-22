import type { PreferredLearningStyle, StudentProfileDocument } from '@looplearn/shared';
import { motion } from 'framer-motion';
import {
  AlertCircle,
  ArrowRight,
  Building2,
  Eye,
  EyeOff,
  GraduationCap,
  Loader2,
  Lock,
  Mail,
  Plus,
  User,
} from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AuthSplitLayout } from '../components/layout/AuthSplitLayout';
import { GlassCard } from '../components/ui/GlassCard';
import { GoogleButton } from '../components/ui/GoogleButton';
import { NeonButton } from '../components/ui/NeonButton';
import { useAuth } from '../context/AuthContext';
import {
  formatFirebaseAuthError,
  registerWithEmail,
  signInWithGoogle,
} from '../lib/firebase';
import { fetchStudentProfile, saveStudentProfile } from '../lib/studentProfileService';

const ACADEMIC_YEARS = [
  '1st Year',
  '2nd Year',
  '3rd Year',
  '4th Year',
  'Postgraduate',
  'Self-Directed',
];

const SUGGESTED_GOALS = [
  'Master Core Concepts',
  'Ace University Exams',
  'Build Deep Intuition',
  'Close Weak Topic Gaps',
  'Exam & Technical Mastery',
  'Interview Readiness',
];

const LEARNING_STYLES: Array<{
  id: PreferredLearningStyle;
  title: string;
  subtitle: string;
}> = [
  { id: 'visual', title: 'Visual', subtitle: 'Mental models & diagrams' },
  { id: 'socratic', title: 'Socratic', subtitle: 'Guided questioning' },
  { id: 'hands-on', title: 'Hands-On', subtitle: 'Applied problem solving' },
  { id: 'analytical', title: 'Analytical', subtitle: 'First-principles proofs' },
];

export function RegisterPage() {
  const navigate = useNavigate();
  const { user, profile, loading: authLoading, firebaseConfigured, setProfileLocal } = useAuth();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [institution, setInstitution] = useState('');
  const [department, setDepartment] = useState('');
  const [academicYear, setAcademicYear] = useState('2nd Year');
  const [learningGoals, setLearningGoals] = useState<string[]>(['Master Core Concepts']);
  const [customGoal, setCustomGoal] = useState('');
  const [preferredLearningStyle, setPreferredLearningStyle] =
    useState<PreferredLearningStyle>('visual');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (authLoading || submitting || !user) return;
    if (profile?.onboardingCompleted) {
      navigate('/dashboard', { replace: true });
    } else {
      navigate('/onboarding', { replace: true });
    }
  }, [authLoading, navigate, profile, submitting, user]);

  function toggleGoal(goal: string) {
    setLearningGoals((prev) =>
      prev.includes(goal) ? prev.filter((item) => item !== goal) : [...prev, goal],
    );
  }

  function addCustomGoal() {
    const trimmed = customGoal.trim();
    if (!trimmed) return;
    if (!learningGoals.includes(trimmed)) {
      setLearningGoals((prev) => [...prev, trimmed]);
    }
    setCustomGoal('');
  }

  async function handleRegister(event: FormEvent) {
    event.preventDefault();
    if (submitting) return;
    if (learningGoals.length === 0) {
      setError('Select or add at least one learning goal.');
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      const credential = await registerWithEmail(email.trim(), password, fullName.trim());
      const now = new Date().toISOString();

      const profileDoc: StudentProfileDocument = {
        uid: credential.user.uid,
        name: fullName.trim(),
        email: email.trim(),
        fullName: fullName.trim(),
        institution: institution.trim(),
        college: institution.trim(),
        department: department.trim(),
        academicYear,
        preferredLearningStyle,
        learningGoals,
        learningPreferences: {
          preferredStyle: preferredLearningStyle,
          goals: learningGoals,
        },
        onboardingCompleted: false,
        createdAt: now,
        updatedAt: now,
      };

      const saved = await saveStudentProfile(profileDoc);
      setProfileLocal(saved);
      navigate('/onboarding', { replace: true });
    } catch (err) {
      setError(formatFirebaseAuthError(err));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleGoogleSignup() {
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const credential = await signInWithGoogle(true);
      const existing = await fetchStudentProfile(credential.user.uid);
      if (existing) {
        setProfileLocal(existing);
        navigate(existing.onboardingCompleted ? '/dashboard' : '/onboarding', {
          replace: true,
        });
        return;
      }

      const now = new Date().toISOString();
      const googleName = credential.user.displayName ?? 'LoopLearn Student';
      const profileDoc: StudentProfileDocument = {
        uid: credential.user.uid,
        name: googleName,
        email: credential.user.email ?? '',
        fullName: googleName,
        institution: institution.trim(),
        college: institution.trim(),
        department: department.trim(),
        academicYear,
        preferredLearningStyle,
        learningGoals,
        learningPreferences: {
          preferredStyle: preferredLearningStyle,
          goals: learningGoals,
        },
        onboardingCompleted: false,
        createdAt: now,
        updatedAt: now,
      };

      const saved = await saveStudentProfile(profileDoc);
      setProfileLocal(saved);
      navigate('/onboarding', { replace: true });
    } catch (err) {
      setError(formatFirebaseAuthError(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthSplitLayout
      badge="Create Your Neural Profile"
      headline="Calibrate an AI Ecosystem Around Your Academic Journey."
      quote="Share your discipline, goals, and cognitive style once—LoopLearn AI continuously adapts every lesson and feedback cycle to fit you."
      quoteAttribution="LoopLearn AI · Student Onboarding"
      accent="#D96846"
    >
      <motion.div
        initial={{ opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45 }}
      >
        <GlassCard elevated className="p-6 sm:p-9">
          <div className="mb-6">
            <span className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#D96846]">
              Create Account
            </span>
            <h1 className="mt-2 font-display text-2xl font-bold text-[#2F3020] sm:text-3xl">
              Join LoopLearn AI
            </h1>
            <p className="mt-1 text-sm text-[#636553]">
              Set up your academic profile before launching your personalized onboarding calibration.
            </p>
          </div>

          {!firebaseConfigured && (
            <div className="mb-5 rounded-xl border border-[#D96846]/45 bg-[#D96846]/12 p-3.5 text-xs text-[#B94A2A]">
              <p className="font-semibold">Firebase Client Config Required</p>
              <p className="mt-1 text-[#B94A2A]">
                Configure <code className="font-semibold text-[#2F3020]">VITE_FIREBASE_*</code> in{' '}
                <code className="font-semibold text-[#2F3020]">apps/web/.env</code> to enable account creation and
                Firestore profile persistence.
              </p>
            </div>
          )}

          {error && (
            <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3.5 text-xs text-[#B91C1C]">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#B91C1C]" />
              <span>{error}</span>
            </div>
          )}

          <div className="mb-5">
            <GoogleButton
              label="Sign up with Google"
              disabled={submitting}
              onClick={handleGoogleSignup}
            />
          </div>

          <div className="relative mb-5 flex items-center">
            <div className="flex-grow border-t border-[#E5E0D8]" />
            <span className="mx-3 font-mono text-[10px] uppercase tracking-widest text-[#636553]">
              Or register with email
            </span>
            <div className="flex-grow border-t border-[#E5E0D8]" />
          </div>

          <form onSubmit={handleRegister} className="space-y-4">
            {/* Identity Row */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="reg-name"
                  className="block font-mono text-[11px] uppercase tracking-wider text-[#636553]"
                >
                  Full Name
                </label>
                <div className="relative mt-1.5">
                  <User className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#636553]" />
                  <input
                    id="reg-name"
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Maya Patel"
                    className="w-full rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 py-2.5 pl-10 pr-3 text-sm text-[#2F3020] placeholder:text-[#636553]/55 focus:border-[#D96846] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="reg-email"
                  className="block font-mono text-[11px] uppercase tracking-wider text-[#636553]"
                >
                  Email
                </label>
                <div className="relative mt-1.5">
                  <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#636553]" />
                  <input
                    id="reg-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="maya@college.edu"
                    className="w-full rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 py-2.5 pl-10 pr-3 text-sm text-[#2F3020] placeholder:text-[#636553]/55 focus:border-[#D96846] focus:outline-none"
                  />
                </div>
              </div>
            </div>

            {/* Password */}
            <div>
              <label
                htmlFor="reg-password"
                className="block font-mono text-[11px] uppercase tracking-wider text-[#636553]"
              >
                Password
              </label>
              <div className="relative mt-1.5">
                <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#636553]" />
                <input
                  id="reg-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimum 6 characters"
                  className="w-full rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 py-2.5 pl-10 pr-10 text-sm text-[#2F3020] placeholder:text-[#636553]/55 focus:border-[#D96846] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#636553] hover:text-[#2F3020] cursor-pointer"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {/* Academic Context */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="reg-institution"
                  className="block font-mono text-[11px] uppercase tracking-wider text-[#636553]"
                >
                  College / Institution
                </label>
                <div className="relative mt-1.5">
                  <Building2 className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#636553]" />
                  <input
                    id="reg-institution"
                    type="text"
                    required
                    value={institution}
                    onChange={(e) => setInstitution(e.target.value)}
                    placeholder="Stanford / IIT"
                    className="w-full rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 py-2.5 pl-9 pr-3 text-sm text-[#2F3020] placeholder:text-[#636553]/55 focus:border-[#D96846] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="reg-department"
                  className="block font-mono text-[11px] uppercase tracking-wider text-[#636553]"
                >
                  Department
                </label>
                <div className="relative mt-1.5">
                  <GraduationCap className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#636553]" />
                  <input
                    id="reg-department"
                    type="text"
                    required
                    value={department}
                    onChange={(e) => setDepartment(e.target.value)}
                    placeholder="Computer Science"
                    className="w-full rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 py-2.5 pl-9 pr-3 text-sm text-[#2F3020] placeholder:text-[#636553]/55 focus:border-[#D96846] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="reg-year"
                  className="block font-mono text-[11px] uppercase tracking-wider text-[#636553]"
                >
                  Academic Year
                </label>
                <select
                  id="reg-year"
                  value={academicYear}
                  onChange={(e) => setAcademicYear(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 px-3 py-2.5 text-sm text-[#2F3020] focus:border-[#D96846] focus:outline-none"
                >
                  {ACADEMIC_YEARS.map((year) => (
                    <option key={year} value={year}>
                      {year}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Learning Goals */}
            <div>
              <span className="block font-mono text-[11px] uppercase tracking-wider text-[#636553]">
                Learning Goals
              </span>
              <div className="mt-2 flex flex-wrap gap-2">
                {SUGGESTED_GOALS.map((goal) => {
                  const active = learningGoals.includes(goal);
                  return (
                    <button
                      key={goal}
                      type="button"
                      onClick={() => toggleGoal(goal)}
                      className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-all cursor-pointer ${
                        active
                          ? 'border-[#D96846]/60 bg-[#D96846]/15 text-[#2F3020]'
                          : 'border-[#E5E0D8] bg-[#F7F5F1]/75 text-[#636553] hover:border-[#D96846]/45'
                      }`}
                    >
                      {goal}
                    </button>
                  );
                })}
                {learningGoals
                  .filter((g) => !SUGGESTED_GOALS.includes(g))
                  .map((custom) => (
                    <button
                      key={custom}
                      type="button"
                      onClick={() => toggleGoal(custom)}
                      className="rounded-full border border-[#D96846]/60 bg-[#D96846]/15 px-3 py-1.5 text-xs font-medium text-[#2F3020] cursor-pointer"
                    >
                      {custom} ×
                    </button>
                  ))}
              </div>
              <div className="mt-2.5 flex gap-2">
                <input
                  type="text"
                  value={customGoal}
                  onChange={(e) => setCustomGoal(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addCustomGoal();
                    }
                  }}
                  placeholder="Add a custom learning goal..."
                  className="flex-1 rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 px-3 py-2 text-xs text-[#2F3020] placeholder:text-[#636553]/55 focus:border-[#D96846] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={addCustomGoal}
                  className="inline-flex items-center gap-1 rounded-xl border border-[#E5E0D8] bg-[#FFFFFF]/85 px-3 py-2 text-xs font-medium text-[#D96846] hover:border-[#D96846]/50 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add</span>
                </button>
              </div>
            </div>

            {/* Preferred Learning Style */}
            <div>
              <span className="block font-mono text-[11px] uppercase tracking-wider text-[#636553]">
                Preferred Learning Style
              </span>
              <div className="mt-2 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {LEARNING_STYLES.map((style) => {
                  const selected = preferredLearningStyle === style.id;
                  return (
                    <button
                      key={style.id}
                      type="button"
                      onClick={() => setPreferredLearningStyle(style.id)}
                      className={`rounded-xl border p-3 text-left transition-all cursor-pointer ${
                        selected
                          ? 'border-[#D96846] bg-[#D96846]/20 shadow-[0_0_20px_-6px_rgba(217,104,70,0.65)]'
                          : 'border-[#E5E0D8] bg-[#F7F5F1]/75 hover:border-[#E5E0D8]'
                      }`}
                    >
                      <p className="font-display text-xs font-semibold text-[#2F3020]">
                        {style.title}
                      </p>
                      <p className="mt-0.5 text-[10px] text-[#636553]">{style.subtitle}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            <NeonButton type="submit" size="lg" className="mt-2 w-full" disabled={submitting || authLoading}>
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Creating Profile...</span>
                </>
              ) : (
                <>
                  <span>Create Account & Start Onboarding</span>
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </NeonButton>
          </form>

          <p className="mt-5 text-center text-sm text-[#636553]">
            Already have an account?{' '}
            <Link
              to="/login"
              className="font-semibold text-[#D96846] transition-colors hover:text-[#2F3020]"
            >
              Sign in
            </Link>
          </p>
        </GlassCard>
      </motion.div>
    </AuthSplitLayout>
  );
}
