# VIDEO GENERATOR 3000

Self-hosted app that turns the artist's songs into captioned vertical music videos (1080 × 1920) and posts them to Instagram Reels, YouTube Shorts and TikTok through Buffer's free API. A clone of 0db.studio for one artist, running in Docker on their PC.

- Spec, decisions and diagrams: `.claude/docs/` (start with `.claude/docs/README.md`).
- What's built and what's next: `.claude/docs/build-status.md`.
- Stack: Next.js 16 (App Router, `cacheComponents`) + TypeScript + shadcn/ui, Remotion for preview and render, Postgres + Drizzle, Redis + BullMQ, a Python analyzer (audio-separator, WhisperX, Beat This!).
- Next.js 16 differs from older versions: read `node_modules/next/dist/docs` before using an unfamiliar API (see `AGENTS.md`).
- Keep `.claude/docs/04-data-model.md` in step with `src/db/schema.ts`, and update the docs when a decision changes.
- Checks before handing work over: `npx tsc --noEmit`, `npx eslint src`, `npx next build`.
- Never commit `.env` or API keys; they stay on the user's PC.

## UI conventions (follow these on every screen)
- **Renaming:** use `EditableTitle` (`src/components/editable-title.tsx`): the title with a small pencil button; clicking turns it into a text box; Enter or clicking away saves straight away, Escape cancels. Renaming saves on its own and never saves other unsaved edits on the page.
- **Page header:** back link above; title (with its status line under it) on the left, actions on the right, `justify-between`. The main action is the solid button on the far right; secondary actions are outline buttons to its left; rare or destructive actions go in a `⋯` menu.
- **Long jobs:** a spinner badge with the state, plus a `Progress` bar with the current step and a percentage; poll every 2 s while busy.
- **Media:** anything that plays (audio, video, previews) pauses when its page is hidden (`usePauseWhenHidden`), because Next keeps left pages mounted.
- **Players:** wrap every video preview in `PlayerSurface` (`src/components/player-surface.tsx`): click or Space plays/pauses, scrolling inside it changes the volume, and ← / → move to the previous/next item when there is one, otherwise skip 5 s. Other Space shortcuts use `onSpaceKey` so they don't fire while typing.
- **Layout:** the sidebar stays put while the page scrolls. Long settings panels next to a preview scroll on their own so the preview stays in view.
- **Destructive actions:** confirm in a dialog that says what depends on the thing, and offers the safer option (e.g. Archive instead).
