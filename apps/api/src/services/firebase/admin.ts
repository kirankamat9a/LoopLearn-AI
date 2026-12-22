import type { ServiceReadiness } from '@looplearn/shared';
import admin from 'firebase-admin';
import { env, isFirebaseConfigured } from '../../config/env.js';
import { AppError, ServiceNotConfiguredError } from '../../errors/AppError.js';

let initialized = false;
let initializationError: string | null = null;

function formatPrivateKey(rawKey: string): string {
  return rawKey
    .trim()
    .replace(/^"|"$/g, '')
    .replace(/\\n/g, '\n');
}

/**
 * Lazily initializes Firebase Admin SDK once when credentials are provided.
 * Properly formats multi-line private keys and captures initialization errors.
 */
function ensureFirebaseApp(): admin.app.App | null {
  if (!isFirebaseConfigured()) {
    return null;
  }

  if (admin.apps.length > 0) {
    initialized = true;
    initializationError = null;
    return admin.apps[0] ?? null;
  }

  if (!initialized) {
    try {
      const app = admin.initializeApp({
        credential: admin.credential.cert({
          projectId: env.FIREBASE_PROJECT_ID.trim(),
          clientEmail: env.FIREBASE_CLIENT_EMAIL.trim(),
          privateKey: formatPrivateKey(env.FIREBASE_PRIVATE_KEY),
        }),
      });
      initialized = true;
      initializationError = null;
      return app;
    } catch (error) {
      initializationError =
        error instanceof Error ? error.message : 'Unknown Firebase Admin initialization error.';
      return null;
    }
  }

  return admin.apps[0] ?? null;
}

export function getFirebaseInitError(): string | null {
  return initializationError;
}

export function getFirestoreClient(): admin.firestore.Firestore | null {
  const app = ensureFirebaseApp();
  if (!app) {
    return null;
  }
  return admin.firestore(app);
}

/**
 * Returns an initialized Firestore instance or throws a structured backend error.
 */
export function requireFirestoreClient(): admin.firestore.Firestore {
  if (!isFirebaseConfigured()) {
    throw new ServiceNotConfiguredError(
      'Firebase Firestore',
      'FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY',
    );
  }
  const db = getFirestoreClient();
  if (!db) {
    throw new AppError(
      503,
      'FIREBASE_INIT_ERROR',
      initializationError ?? 'Failed to initialize Firebase Admin / Firestore.',
    );
  }
  return db;
}

export async function verifyFirebaseIdToken(
  idToken: string,
): Promise<admin.auth.DecodedIdToken | null> {
  const app = ensureFirebaseApp();
  if (!app) {
    return null;
  }
  return admin.auth(app).verifyIdToken(idToken);
}

export interface FirebaseSystemDiagnostics {
  firebase: ServiceReadiness;
  firestore: ServiceReadiness;
  auth: ServiceReadiness;
}

/**
 * Verifies live Firebase Admin initialization, Cloud Firestore read/write access,
 * and Firebase Authentication ID token verification readiness.
 */
export async function verifyFirebaseAdminHealth(): Promise<FirebaseSystemDiagnostics> {
  const checkedAt = new Date().toISOString();

  if (!isFirebaseConfigured()) {
    return {
      firebase: {
        configured: false,
        status: 'unconfigured',
        detail: 'Missing FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, or FIREBASE_PRIVATE_KEY in apps/api/.env.',
        checkedAt,
      },
      firestore: {
        configured: false,
        status: 'unconfigured',
        detail: 'Firestore requires Firebase Admin SDK initialization.',
        checkedAt,
      },
      auth: {
        configured: false,
        status: 'unconfigured',
        detail: 'ID token verification requires Firebase Admin SDK initialization.',
        checkedAt,
      },
    };
  }

  const app = ensureFirebaseApp();
  if (!app) {
    const errMsg = initializationError ?? 'Firebase Admin initialization failed.';
    return {
      firebase: {
        configured: false,
        status: 'degraded',
        detail: `Firebase Admin Error: ${errMsg}`,
        checkedAt,
      },
      firestore: {
        configured: false,
        status: 'degraded',
        detail: 'Firestore unavailable because Firebase Admin failed to initialize.',
        checkedAt,
      },
      auth: {
        configured: false,
        status: 'degraded',
        detail: 'Auth verifier unavailable because Firebase Admin failed to initialize.',
        checkedAt,
      },
    };
  }

  const firebaseReadiness: ServiceReadiness = {
    configured: true,
    status: 'ready',
    detail: `Connected to Firebase project ${env.FIREBASE_PROJECT_ID}`,
    checkedAt,
  };

  // Probe live Firestore read/write round-trip + clean up probe document
  let firestoreReadiness: ServiceReadiness;
  try {
    const db = admin.firestore(app);
    const probeRef = db.collection('_health_checks').doc('api_connectivity_probe');
    const probeTs = new Date().toISOString();
    await probeRef.set({
      service: 'LoopLearn AI API',
      probedAt: probeTs,
    });
    const snap = await probeRef.get();
    const readBack = snap.exists && snap.data()?.probedAt === probeTs;
    await probeRef.delete();

    firestoreReadiness = readBack
      ? {
          configured: true,
          status: 'ready',
          detail: 'Firestore read/write verified (live round-trip OK).',
          checkedAt,
        }
      : {
          configured: false,
          status: 'degraded',
          detail: 'Firestore write succeeded but read-back verification failed.',
          checkedAt,
        };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    firestoreReadiness = {
      configured: false,
      status: 'degraded',
      detail: `Firestore Error: ${message.slice(0, 180)}`,
      checkedAt,
    };
  }

  // Verify Firebase Admin Auth verifier pipeline
  let authReadiness: ServiceReadiness;
  try {
    await admin.auth(app).verifyIdToken('looplearn-health-probe-malformed-jwt');
    authReadiness = {
      configured: true,
      status: 'ready',
      detail: 'Firebase ID token verifier active.',
      checkedAt,
    };
  } catch (error) {
    const code = (error as { code?: string })?.code ?? '';
    if (code === 'auth/argument-error' || code === 'auth/invalid-argument') {
      authReadiness = {
        configured: true,
        status: 'ready',
        detail: 'Firebase ID token verification ready.',
        checkedAt,
      };
    } else {
      const message = error instanceof Error ? error.message : String(error);
      authReadiness = {
        configured: false,
        status: 'degraded',
        detail: `Auth Verifier Error: ${message.slice(0, 180)}`,
        checkedAt,
      };
    }
  }

  return {
    firebase: firebaseReadiness,
    firestore: firestoreReadiness,
    auth: authReadiness,
  };
}
