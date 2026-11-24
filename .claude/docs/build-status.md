# Build status

The MVP build order is in [01 Overview](01-overview.md#decisions-and-mvp-build-order). Each step gives something usable.

| Step | What | Status |
|------|------|--------|
| 1 | Song analysis: upload, paste or auto-transcribe lyrics, emphasis words, vocals + word timings + beats | Done |
| 2 | Caption designer: Font / Emphasis / Motion panels, live preview, platform overlays and safe zones | Done |
| 3 | Single video: cut the part on the waveform, auto and step by step, render on the Node worker | Next |
| 4 | Clip library: watched folder, mood tags, Pexels/Pixabay stock browser | |
| 5 | Batches: recipes, batch generator, results wall | |
| 6 | Posting through Buffer, posting rhythm per platform, scheduler, calendar, Settings | |
| 7 | Dashboard from Buffer metrics | |

## Notes from building

### Step 1: song analysis
- The analyzer (`analyzer/`) is a Python BullMQ worker on the `analysis` queue with two jobs, `transcribe` and `analyze`. Heavy work runs in a thread (`asyncio.to_thread`) so the job lock keeps renewing.
- Pasted lyrics are timed by transcribing the isolated vocals with WhisperX, matching the pasted words to the transcript (difflib), then re-aligning each pasted line on its own window. Unmatched words get interpolated times.
- No NVIDIA GPU (e.g. an AMD laptop): run with `docker-compose.cpu.yml`. It uses Whisper `base`, the `Kim_Vocal_2` vocal model and at most 8 CPU threads, so it's slower and rougher but fine for testing.
- Song pages get their id from the server component, not `useParams`, to avoid a request with `undefined` during prerender.

### Step 2: caption designer
- The composition is `src/remotion/caption-video.tsx`; its timing and placement logic is pure and shared in `src/remotion/timeline.ts`, so the preview, the render and the overlap check agree.
- Caption styles are JSON (`CaptionSettings`, `src/lib/caption-settings.ts`); `withDefaults()` fills settings added later into older saved styles.
- Preset fonts are bundled in `public/fonts` from Fontsource (OFL, licences in `public/fonts/licences`); `scripts/copy-fonts.mjs` refreshes them. Uploaded fonts are served from `/api/fonts/[id]/file`.
- Captions wrap within the middle 66% of the frame (`MAX_TEXT_WIDTH`): centred, that keeps them clear of every app's right-hand buttons. Moving lines stay at or left of centre.
- The overlap warning measures each line with a canvas in the designer and checks it against the zones in `src/lib/platforms.ts`. In one-word mode it measures the biggest word, not the whole line.
- The designer preview autoplays in a loop with no player controls: it's a demo, not an editor.
