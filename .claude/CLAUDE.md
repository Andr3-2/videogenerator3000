# VIDEO GENERATOR 3000

Self-hosted app that turns the artist's songs into captioned vertical music videos (1080 × 1920) and posts them to Instagram Reels, YouTube Shorts and TikTok through Buffer's free API. A clone of 0db.studio for one artist, running in Docker on their PC.

- Spec, decisions and diagrams: `.claude/docs/` (start with `.claude/docs/README.md`).
- What's built and what's next: `.claude/docs/build-status.md`.
- Stack: Next.js 16 (App Router, `cacheComponents`) + TypeScript + shadcn/ui, Remotion for preview and render, Postgres + Drizzle, Redis + BullMQ, a Python analyzer (audio-separator, WhisperX, Beat This!).
- Next.js 16 differs from older versions: read `node_modules/next/dist/docs` before using an unfamiliar API (see `AGENTS.md`).
- Keep `.claude/docs/04-data-model.md` in step with `src/db/schema.ts`, and update the docs when a decision changes.
- Bands (`.claude/docs/06-bands.md`): songs, builds, posts, Buffer settings and numbers belong to a band; the library, moods and caption styles are shared. Lists use `currentBand()` (`src/lib/current-band.ts`); work on one song, video or post uses that item's own band. New per-band settings go under `bandKey()`.
- Checks before handing work over: `npx tsc --noEmit`, `npx eslint src`, `npx next build`, `npm test`, and `python -m pytest analyzer/tests` when the analyzer changed. New logic gets a test next to it (`*.test.ts`, or `analyzer/tests`).
- Never commit `.env` or API keys; they stay on the user's PC.

## UI conventions (follow these on every screen)
- **Renaming:** use `EditableTitle` (`src/components/editable-title.tsx`): the title with a small pencil button; clicking turns it into a text box; Enter or clicking away saves straight away, Escape cancels. Renaming saves on its own and never saves other unsaved edits on the page.
- **Page header:** back link above; title (with its status line under it) on the left, actions on the right, `justify-between`. The main action is the solid button on the far right; secondary actions are outline buttons to its left; rare or destructive actions go in a `⋯` menu.
- **Long jobs:** a spinner badge with the state, plus a `Progress` bar with the current step and a percentage; poll every 2 s while busy. Add any new kind of background job to `src/lib/activity.ts` so it shows in the activity trace at the bottom of the menu.
- **Media:** anything that plays (audio, video, previews) pauses when its page is hidden (`usePauseWhenHidden`), because Next keeps left pages mounted.
- **Players:** wrap every video preview in `PlayerSurface` (`src/components/player-surface.tsx`): click or Space plays/pauses, scrolling inside it changes the volume, and ← / → move to the previous/next item when there is one, otherwise skip 5 s. Other Space shortcuts use `onSpaceKey` so they don't fire while typing.
- **Layout:** the sidebar stays put while the page scrolls. Long settings panels next to a preview scroll on their own so the preview stays in view. The sidebar is full on wide windows (it can be folded to icons), icons only on medium ones, and a ☰ drawer on small ones (`src/components/app-shell.tsx`, items in `src/components/shell/nav.ts`).
- **Pages:** wrap each `page.tsx` in `<Page>` (`src/components/shell/page.tsx`) so moving between pages crossfades; use `PageSkeleton` / `Skeleton` (`src/components/ui/skeleton.tsx`) as the loading state, never "Loading…" text.
- **Colours and dark mode:** use the theme tokens (`bg-card`, `text-muted-foreground`, `border`, `bg-primary`…). Soft notices may use the amber/red/emerald/sky/yellow 50–300 and 700–950 shades: dark mode remaps those in `globals.css`. Don't add other fixed colours, except on video (players, overlays) which stays dark. Platform colours come from `PLATFORM_COLOR` (CSS variables). Canvases read colours with `cssVar()` and follow `subscribeTheme` (`src/lib/theme.ts`).
- **Messages:** confirm finished actions with `toast()` (`src/components/ui/toast.tsx`): "Saved", "3 posts scheduled", with a link when there's somewhere to go. Errors about a field stay next to it. Call `refreshStatus()` (`src/components/shell/status.ts`) after anything that changes renders, posts or setup, so the sidebar counts and tab title update.
- **Motion:** short and purposeful: `animate-rise-in` for content appearing, `animate-pop-in` for something becoming ready, `grow-bar` for bars. Everything is turned off for `prefers-reduced-motion` in `globals.css`, except `animate-spin` spinners, which turn slower.
- **Keyboard:** global shortcuts are Ctrl/⌘+K (quick search, `shell/command-palette.tsx`) and ? (`shell/shortcuts.tsx`); add new shortcuts to that list.
- **Destructive actions:** confirm in a dialog that says what depends on the thing, and offers the safer option (e.g. Archive instead).
