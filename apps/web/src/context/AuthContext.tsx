import type { StudentProfileDocument } from '@looplearn/shared';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import {
  getFirebaseClientAuth,
  isFirebaseClientConfigured,
  signOutUser,
} from '../lib/firebase';
import { fetchStudentProfile } from '../lib/studentProfileService';
import { purgeLegacyClientCaches } from '../lib/studentSubjects';

interface AuthContextValue {
  user: User | null;
  profile: StudentProfileDocument | null;
  loading: boolean;
  firebaseConfigured: boolean;
  refreshProfile: () => Promise<StudentProfileDocument | null>;
  setProfileLocal: (profile: StudentProfileDocument | null) => void;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<StudentProfileDocument | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const firebaseConfigured = isFirebaseClientConfigured();

  const loadProfileForUser = useCallback(async (firebaseUser: User | null) => {
    purgeLegacyClientCaches();
    if (!firebaseUser) {
      setProfile(null);
      return null;
    }
    try {
      const fetched = await fetchStudentProfile(firebaseUser.uid);
      setProfile(fetched);
      return fetched;
    } catch {
      setProfile(null);
      return null;
    }
  }, []);

  useEffect(() => {
    const auth = getFirebaseClientAuth();
    if (!auth) {
      setLoading(false);
      return;
    }

    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      await loadProfileForUser(nextUser);
      setLoading(false);
    });

    return () => unsubscribe();
  }, [loadProfileForUser]);

  const refreshProfile = useCallback(async () => {
    return loadProfileForUser(user);
  }, [loadProfileForUser, user]);

  const logout = useCallback(async () => {
    purgeLegacyClientCaches();
    await signOutUser();
    setUser(null);
    setProfile(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        loading,
        firebaseConfigured,
        refreshProfile,
        setProfileLocal: setProfile,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider.');
  }
  return ctx;
}
