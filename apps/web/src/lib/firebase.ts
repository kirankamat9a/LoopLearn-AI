import { getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  browserLocalPersistence,
  browserSessionPersistence,
  createUserWithEmailAndPassword,
  getAuth,
  GoogleAuthProvider,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type Auth,
  type UserCredential,
} from 'firebase/auth';
import { getFirestore, type Firestore } from 'firebase/firestore';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY as string | undefined,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET as string | undefined,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID as string | undefined,
  appId: import.meta.env.VITE_FIREBASE_APP_ID as string | undefined,
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID as string | undefined,
};

export class FirebaseNotConfiguredError extends Error {
  constructor() {
    super(
      'Firebase Authentication is not configured yet. Add your VITE_FIREBASE_* keys to apps/web/.env to enable live sign-in and Firestore persistence.',
    );
    this.name = 'FirebaseNotConfiguredError';
  }
}

export function isFirebaseClientConfigured(): boolean {
  return Boolean(firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.appId);
}

let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;
let cachedDb: Firestore | null = null;

export function getFirebaseClientApp(): FirebaseApp | null {
  if (!isFirebaseClientConfigured()) {
    return null;
  }
  if (!cachedApp) {
    cachedApp = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
  }
  return cachedApp;
}

export function getFirebaseClientAuth(): Auth | null {
  if (cachedAuth) {
    return cachedAuth;
  }
  const app = getFirebaseClientApp();
  if (!app) {
    return null;
  }
  cachedAuth = getAuth(app);
  return cachedAuth;
}

export function getFirebaseClientDb(): Firestore | null {
  if (cachedDb) {
    return cachedDb;
  }
  const app = getFirebaseClientApp();
  if (!app) {
    return null;
  }
  cachedDb = getFirestore(app);
  return cachedDb;
}

function requireAuthInstance(): Auth {
  const auth = getFirebaseClientAuth();
  if (!auth) {
    throw new FirebaseNotConfiguredError();
  }
  return auth;
}

export async function getCurrentIdToken(): Promise<string | null> {
  const auth = getFirebaseClientAuth();
  const user = auth?.currentUser;
  if (!user) {
    return null;
  }
  return user.getIdToken();
}

export async function signInWithEmail(
  email: string,
  password: string,
  rememberMe: boolean,
): Promise<UserCredential> {
  const auth = requireAuthInstance();
  await setPersistence(auth, rememberMe ? browserLocalPersistence : browserSessionPersistence);
  return signInWithEmailAndPassword(auth, email, password);
}

export async function registerWithEmail(
  email: string,
  password: string,
  fullName: string,
): Promise<UserCredential> {
  const auth = requireAuthInstance();
  await setPersistence(auth, browserLocalPersistence);
  const credential = await createUserWithEmailAndPassword(auth, email, password);
  await updateProfile(credential.user, { displayName: fullName });
  return credential;
}

export async function signInWithGoogle(rememberMe = true): Promise<UserCredential> {
  const auth = requireAuthInstance();
  await setPersistence(auth, rememberMe ? browserLocalPersistence : browserSessionPersistence);
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  return signInWithPopup(auth, provider);
}

export async function sendPasswordReset(email: string): Promise<void> {
  const auth = requireAuthInstance();
  await sendPasswordResetEmail(auth, email);
}

export async function signOutUser(): Promise<void> {
  const auth = getFirebaseClientAuth();
  if (auth) {
    await signOut(auth);
  }
}

export function formatFirebaseAuthError(error: unknown): string {
  if (error instanceof FirebaseNotConfiguredError) {
    return error.message;
  }
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = String((error as { code: string }).code);
    switch (code) {
      case 'auth/invalid-credential':
      case 'auth/wrong-password':
      case 'auth/user-not-found':
        return 'Incorrect email or password. Please verify your credentials.';
      case 'auth/email-already-in-use':
        return 'An account with this email already exists. Try signing in instead.';
      case 'auth/weak-password':
        return 'Password must be at least 6 characters long.';
      case 'auth/invalid-email':
        return 'Please enter a valid email address.';
      case 'auth/popup-closed-by-user':
        return 'Google sign-in popup was closed before completing authentication.';
      case 'auth/popup-blocked':
        return 'Sign-in popup was blocked by your browser. Please allow popups for this site and try again.';
      case 'auth/account-exists-with-different-credential':
        return 'An account already exists with this email using a different sign-in method.';
      case 'auth/operation-not-allowed':
        return 'This sign-in provider is not enabled in your Firebase Console Authentication settings.';
      case 'auth/network-request-failed':
        return 'Network error while contacting Firebase Authentication. Please check your connection.';
      case 'auth/too-many-requests':
        return 'Too many attempts. Please wait a moment before trying again.';
      default:
        break;
    }
  }
  return error instanceof Error ? error.message : 'Authentication request failed.';
}
