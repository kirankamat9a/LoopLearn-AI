import type { NextFunction, Request, Response } from 'express';
import { AppError, ServiceNotConfiguredError } from '../errors/AppError.js';
import { verifyFirebaseIdToken } from '../services/firebase/admin.js';

export interface AuthenticatedRequest extends Request {
  user?: {
    uid: string;
    email?: string;
  };
}

/**
 * Verifies a Bearer Firebase ID token when present.
 * Allows unauthenticated requests on public diagnostic/foundation endpoints unless `requireAuth` is used.
 */
export async function attachOptionalUser(
  req: AuthenticatedRequest,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader?.startsWith('Bearer ')) {
      return next();
    }
    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) {
      return next();
    }

    const decoded = await verifyFirebaseIdToken(token);
    if (decoded) {
      req.user = {
        uid: decoded.uid,
        email: decoded.email,
      };
    }
    next();
  } catch {
    next(new AppError(401, 'INVALID_AUTH_TOKEN', 'Invalid or expired Firebase ID token.'));
  }
}

/**
 * Strictly requires a valid Firebase ID token verified by Firebase Admin SDK.
 */
export async function requireAuth(
  req: AuthenticatedRequest,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader?.startsWith('Bearer ')) {
      throw new AppError(401, 'AUTH_REQUIRED', 'Missing Bearer Firebase ID token.');
    }
    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) {
      throw new AppError(401, 'AUTH_REQUIRED', 'Missing Bearer Firebase ID token.');
    }

    const decoded = await verifyFirebaseIdToken(token);
    if (!decoded) {
      throw new ServiceNotConfiguredError(
        'Firebase Admin',
        'FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY',
      );
    }

    req.user = {
      uid: decoded.uid,
      email: decoded.email,
    };
    next();
  } catch (error) {
    if (error instanceof AppError) {
      next(error);
      return;
    }
    next(new AppError(401, 'INVALID_AUTH_TOKEN', 'Invalid or expired Firebase ID token.'));
  }
}

/**
 * Explicitly enforces user-level ownership on backend resources because
 * Firebase Admin SDK bypasses Firestore security rules.
 */
export function assertOwnership(
  resourceOwnerUid: string | undefined,
  authenticatedUid: string,
  resourceLabel = 'resource',
): void {
  if (!resourceOwnerUid || resourceOwnerUid !== authenticatedUid) {
    throw new AppError(
      403,
      'FORBIDDEN_RESOURCE_ACCESS',
      `Access denied: authenticated student does not own this ${resourceLabel}.`,
    );
  }
}
