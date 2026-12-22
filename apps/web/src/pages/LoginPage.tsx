import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Mail,
} from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { AuthSplitLayout } from '../components/layout/AuthSplitLayout';
import { GlassCard } from '../components/ui/GlassCard';
import { GoogleButton } from '../components/ui/GoogleButton';
import { NeonButton } from '../components/ui/NeonButton';
import { useAuth } from '../context/AuthContext';
import {
  formatFirebaseAuthError,
  sendPasswordReset,
  signInWithEmail,
  signInWithGoogle,
} from '../lib/firebase';
import { fetchStudentProfile, saveStudentProfile } from '../lib/studentProfileService';

export function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, profile, loading: authLoading, firebaseConfigured, refreshProfile, setProfileLocal } =
    useAuth();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [resetMode, setResetMode] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  const [resetSent, setResetSent] = useState<string | null>(null);
  const [resetLoading, setResetLoading] = useState(false);

  const redirectTarget =
    (location.state as { from?: string } | null)?.from || '/dashboard';

  useEffect(() => {
    if (authLoading || submitting || !user) return;
    if (profile?.onboardingCompleted) {
      navigate(redirectTarget, { replace: true });
    } else if (profile) {
      navigate('/onboarding', { replace: true });
    } else {
      navigate(redirectTarget, { replace: true });
    }
  }, [authLoading, navigate, profile, redirectTarget, submitting, user]);

  async function routeAfterSignIn(
    uid: string,
    fallbackUser?: { email: string | null; displayName: string | null },
  ) {
    const existing = await fetchStudentProfile(uid);
    if (existing) {
      await refreshProfile();
      navigate(existing.onboardingCompleted ? redirectTarget : '/onboarding', {
        replace: true,
      });
      return;
    }

    // Create Firestore profile on first-time Google Sign-In (or missing profile) without overwriting existing data
    if (fallbackUser) {
      const now = new Date().toISOString();
      const displayName = fallbackUser.displayName ?? fallbackUser.email?.split('@')[0] ?? 'LoopLearn Student';
      const created = await saveStudentProfile({
        uid,
        name: displayName,
        email: fallbackUser.email ?? '',
        fullName: displayName,
        institution: '',
        college: '',
        department: '',
        academicYear: 'Self-Directed',
        preferredLearningStyle: 'visual',
        learningGoals: ['Master Core Concepts'],
        learningPreferences: {
          preferredStyle: 'visual',
          goals: ['Master Core Concepts'],
        },
        onboardingCompleted: false,
        createdAt: now,
        updatedAt: now,
      });
      setProfileLocal(created);
      navigate('/onboarding', { replace: true });
      return;
    }

    await refreshProfile();
    navigate(redirectTarget, { replace: true });
  }

  async function handleLogin(event: FormEvent) {
    event.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const credential = await signInWithEmail(email.trim(), password, rememberMe);
      await routeAfterSignIn(credential.user.uid, {
        email: credential.user.email,
        displayName: credential.user.displayName,
      });
    } catch (err) {
      setError(formatFirebaseAuthError(err));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleGoogleLogin() {
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const credential = await signInWithGoogle(rememberMe);
      await routeAfterSignIn(credential.user.uid, {
        email: credential.user.email,
        displayName: credential.user.displayName,
      });
    } catch (err) {
      setError(formatFirebaseAuthError(err));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleForgotPassword(event: FormEvent) {
    event.preventDefault();
    setResetLoading(true);
    setError(null);
    setResetSent(null);
    try {
      await sendPasswordReset((resetEmail || email).trim());
      setResetSent(`Password reset link sent to ${(resetEmail || email).trim()}.`);
    } catch (err) {
      setError(formatFirebaseAuthError(err));
    } finally {
      setResetLoading(false);
    }
  }

  return (
    <AuthSplitLayout
      badge="Closed-Loop Neural Workspace"
      headline="Return to Your Adaptive Mind Map."
      quote="True mastery isn’t measured by hours spent reading—it is built in the exact moment an intelligent system diagnoses a gap and helps you bridge it."
      quoteAttribution="LoopLearn AI · Cognitive Architecture"
      accent="#D96846"
    >
      <motion.div
        initial={{ opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45 }}
      >
        <GlassCard elevated className="p-7 sm:p-10">
          <div className="mb-7">
            <span className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#D96846]">
              Student Authentication
            </span>
            <h1 className="mt-2 font-display text-3xl font-bold text-[#2F3020]">
              {resetMode ? 'Reset Your Password' : 'Welcome Back'}
            </h1>
            <p className="mt-1.5 text-sm text-[#636553]">
              {resetMode
                ? 'Enter your registered email and Firebase will send a secure reset link.'
                : 'Sign in with your LoopLearn AI credentials to resume your closed-loop sessions.'}
            </p>
          </div>

          {!firebaseConfigured && (
            <div className="mb-6 rounded-xl border border-[#D96846]/45 bg-[#D96846]/12 p-4 text-xs text-[#B94A2A]">
              <p className="font-semibold">Firebase Client Config Required</p>
              <p className="mt-1 text-[#B94A2A]">
                Set <code className="font-semibold text-[#2F3020]">VITE_FIREBASE_API_KEY</code>,{' '}
                <code className="font-semibold text-[#2F3020]">VITE_FIREBASE_AUTH_DOMAIN</code>,{' '}
                <code className="font-semibold text-[#2F3020]">VITE_FIREBASE_PROJECT_ID</code>, and{' '}
                <code className="font-semibold text-[#2F3020]">VITE_FIREBASE_APP_ID</code> in{' '}
                <code className="font-semibold text-[#2F3020]">apps/web/.env</code> to enable live sign-in.
              </p>
            </div>
          )}

          {error && (
            <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3.5 text-xs text-[#B91C1C]">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#B91C1C]" />
              <span>{error}</span>
            </div>
          )}

          {resetSent && (
            <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-[#D96846]/40 bg-[#D96846]/10 p-3.5 text-xs text-[#2F3020]">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#D96846]" />
              <span>{resetSent}</span>
            </div>
          )}

          <AnimatePresence mode="wait">
            {resetMode ? (
              <motion.form
                key="reset-form"
                initial={{ opacity: 0, x: 12 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -12 }}
                onSubmit={handleForgotPassword}
                className="space-y-4"
              >
                <div>
                  <label
                    htmlFor="reset-email"
                    className="block font-mono text-[11px] uppercase tracking-wider text-[#636553]"
                  >
                    Registered Email
                  </label>
                  <div className="relative mt-1.5">
                    <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#636553]" />
                    <input
                      id="reset-email"
                      type="email"
                      required
                      value={resetEmail || email}
                      onChange={(e) => setResetEmail(e.target.value)}
                      placeholder="you@university.edu"
                      className="w-full rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 py-3 pl-10 pr-4 text-sm text-[#2F3020] placeholder:text-[#636553]/55 focus:border-[#D96846] focus:outline-none"
                    />
                  </div>
                </div>

                <NeonButton type="submit" size="lg" className="w-full" disabled={resetLoading}>
                  <KeyRound className="h-4 w-4" />
                  <span>{resetLoading ? 'Sending Reset Link...' : 'Send Reset Email'}</span>
                </NeonButton>

                <button
                  type="button"
                  onClick={() => {
                    setResetMode(false);
                    setError(null);
                    setResetSent(null);
                  }}
                  className="w-full text-center text-xs font-medium text-[#636553] transition-colors hover:text-[#2F3020] cursor-pointer"
                >
                  Back to Sign In
                </button>
              </motion.form>
            ) : (
              <motion.div
                key="login-form"
                initial={{ opacity: 0, x: -12 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 12 }}
                className="space-y-5"
              >
                <GoogleButton
                  label="Continue with Google"
                  disabled={submitting}
                  onClick={handleGoogleLogin}
                />

                <div className="relative flex items-center py-1">
                  <div className="flex-grow border-t border-[#E5E0D8]" />
                  <span className="mx-3 font-mono text-[10px] uppercase tracking-widest text-[#636553]">
                    Or with email
                  </span>
                  <div className="flex-grow border-t border-[#E5E0D8]" />
                </div>

                <form onSubmit={handleLogin} className="space-y-4">
                  <div>
                    <label
                      htmlFor="login-email"
                      className="block font-mono text-[11px] uppercase tracking-wider text-[#636553]"
                    >
                      Email Address
                    </label>
                    <div className="relative mt-1.5">
                      <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#636553]" />
                      <input
                        id="login-email"
                        type="email"
                        autoComplete="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="alex.chen@mit.edu"
                        className="w-full rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 py-3 pl-10 pr-4 text-sm text-[#2F3020] placeholder:text-[#636553]/55 focus:border-[#D96846] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="login-password"
                      className="block font-mono text-[11px] uppercase tracking-wider text-[#636553]"
                    >
                      Password
                    </label>
                    <div className="relative mt-1.5">
                      <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#636553]" />
                      <input
                        id="login-password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="current-password"
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="••••••••••••"
                        className="w-full rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 py-3 pl-10 pr-11 text-sm text-[#2F3020] placeholder:text-[#636553]/55 focus:border-[#D96846] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-[#636553] hover:text-[#2F3020] cursor-pointer"
                      >
                        {showPassword ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-xs">
                    <label className="inline-flex items-center gap-2 text-[#636553] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={rememberMe}
                        onChange={(e) => setRememberMe(e.target.checked)}
                        className="h-4 w-4 rounded border-[#E5E0D8] bg-[#F7F5F1]/75 accent-[#D96846]"
                      />
                      <span>Remember me</span>
                    </label>

                    <button
                      type="button"
                      onClick={() => {
                        setResetMode(true);
                        setError(null);
                      }}
                      className="font-medium text-[#D96846] transition-colors hover:text-[#2F3020] cursor-pointer"
                    >
                      Forgot password?
                    </button>
                  </div>

                  <NeonButton type="submit" size="lg" className="w-full" disabled={submitting || authLoading}>
                    {submitting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>Authenticating...</span>
                      </>
                    ) : (
                      <>
                        <span>Sign In to LoopLearn</span>
                        <ArrowRight className="h-4 w-4" />
                      </>
                    )}
                  </NeonButton>
                </form>

                <p className="pt-2 text-center text-sm text-[#636553]">
                  New to LoopLearn AI?{' '}
                  <Link
                    to="/register"
                    className="font-semibold text-[#D96846] transition-colors hover:text-[#2F3020]"
                  >
                    Create account
                  </Link>
                </p>
              </motion.div>
            )}
          </AnimatePresence>
        </GlassCard>
      </motion.div>
    </AuthSplitLayout>
  );
}
