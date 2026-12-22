import { createApp } from './app.js';
import { env, isFirebaseConfigured, isGeminiConfigured } from './config/env.js';

const app = createApp();

const server = app.listen(env.PORT, '0.0.0.0', () => {
  console.log(`\n[LoopLearn AI API] listening on port ${env.PORT}`);

  console.log(
    `  • Gemini AI: ${isGeminiConfigured()
      ? `Configured (${env.GEMINI_MODEL})`
      : 'Not configured (set GEMINI_API_KEY)'
    }`
  );

  console.log(
    `  • Firebase: ${isFirebaseConfigured()
      ? `Configured (${env.FIREBASE_PROJECT_ID})`
      : 'Not configured (optional for phase 1)'
    }\n`
  );
});

function shutdown(signal: string) {
  console.log(
    `\n[LoopLearn AI API] ${signal} received, shutting down gracefully...`
  );

  server.close(() => {
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));