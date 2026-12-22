# LoopLearn AI

**Learn Smarter. Adapt Faster. Achieve More.**  
*A Personalized Learning System Using Generative AI and Closed-Loop Feedback.*

## Architecture

- `packages/shared` — Shared domain contracts and TypeScript interfaces.
- `apps/api` — Express + TypeScript backend, Firebase Admin/Firestore integration, Gemini AI service, and RAG vector retrieval engine.
- `apps/web` — React + TypeScript + Vite frontend with Tailwind CSS, Framer Motion, React Three Fiber / Three.js, GSAP, Recharts, and PDF.js.

## Quick Start

1. Install dependencies:
   ```bash
   npm install
   ```
2. Configure environment variables:
   - Copy `apps/api/.env.example` to `apps/api/.env` and set `GEMINI_API_KEY` (and optional Firebase Admin credentials).
   - Copy `apps/web/.env.example` to `apps/web/.env` and set your Firebase Web SDK keys if enabling client auth.
3. Run development servers:
   ```bash
   npm run dev
   ```
   - Web: http://localhost:5173
   - API: http://localhost:4000/api/health
