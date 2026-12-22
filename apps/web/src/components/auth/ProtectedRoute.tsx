import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';

interface ProtectedRouteProps {
  children: ReactNode;
}

/**
 * Protects authenticated routes (`/dashboard`, `/onboarding`).
 * Waits for Firebase `onAuthStateChanged` session restoration before redirecting
 * so page refreshes never flash `/login` prematurely.
 */
export function ProtectedRoute({ children }: ProtectedRouteProps) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F7F5F1]/75 text-[#2F3020]">
        <div className="flex flex-col items-center gap-3">
          <div className="h-10 w-10 animate-spin rounded-full border-2 border-[#D96846]/30 border-t-[#D96846]" />
          <span className="font-mono text-xs uppercase tracking-[0.2em] text-[#636553]">
            Restoring Authenticated Session...
          </span>
        </div>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  }

  return <>{children}</>;
}
