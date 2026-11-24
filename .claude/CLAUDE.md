# VIDEO GENERATOR 3000

Self-hosted app that turns the artist's songs into captioned vertical music videos (1080 × 1920) and posts them to Instagram Reels, YouTube Shorts and TikTok through Buffer's free API. A clone of 0db.studio for one artist, running in Docker on their PC.

- Spec, decisions and diagrams: `.claude/docs/` (start with `.claude/docs/README.md`).
- What's built and what's next: `.claude/docs/build-status.md`.
- Stack: Next.js 16 (App Router, `cacheComponents`) + TypeScript + shadcn/ui, Remotion for preview and render, Postgres + Drizzle, Redis + BullMQ, a Python analyzer (audio-separator, WhisperX, Beat This!).
- Next.js 16 differs from older versions: read `node_modules/next/dist/docs` before using an unfamiliar API (see `AGENTS.md`).
- Keep `.claude/docs/04-data-model.md` in step with `src/db/schema.ts`, and update the docs when a decision changes.
- Checks before handing work over: `npx tsc --noEmit`, `npx eslint src`, `npx next build`.
- Never commit `.env` or API keys; they stay on the user's PC.
