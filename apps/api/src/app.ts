import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { env } from './config/env.js';
import { errorHandler } from './middleware/errorHandler.js';
import { aiRouter } from './routes/ai.routes.js';
import { flashcardsRouter } from './routes/flashcards.routes.js';
import { healthRouter } from './routes/health.routes.js';
import { notesRouter } from './routes/notes.routes.js';
import { profileRouter } from './routes/profile.routes.js';
import { ragRouter } from './routes/rag.routes.js';
import { studentRouter } from './routes/student.routes.js';

const PRODUCTION_ALLOWED_ORIGINS = ['https://loop-learn-ai.vercel.app'];

function normalizeOrigin(origin: string): string {
  return origin.trim().replace(/\/+$/, '');
}

export function createApp() {
  const app = express();

  app.use(helmet());
  const configuredOrigins = new Set([
    ...PRODUCTION_ALLOWED_ORIGINS,
    ...env.CLIENT_ORIGIN.split(',').map(normalizeOrigin).filter(Boolean),
  ]);

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        const normalized = normalizeOrigin(origin);
        if (
          configuredOrigins.has(normalized) ||
          (env.NODE_ENV !== 'production' &&
            /^https?:\/\/(localhost|127\.0\.0\.1):\d+$/.test(normalized))
        ) {
          return callback(null, true);
        }
        return callback(new Error(`Origin ${origin} not allowed by CORS`));
      },
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '15mb' }));

  app.use('/api/health', healthRouter);
  app.use('/api/rag', ragRouter);
  app.use('/api/ai', aiRouter);
  app.use('/api/profile', profileRouter);
  app.use('/api/student', studentRouter);
  app.use('/api/notes', notesRouter);
  app.use('/api/flashcards', flashcardsRouter);

  app.use((_req, res) => {
    res.status(404).json({
      error: {
        code: 'NOT_FOUND',
        message: 'Requested API route does not exist.',
      },
    });
  });

  app.use(errorHandler);

  return app;
}
