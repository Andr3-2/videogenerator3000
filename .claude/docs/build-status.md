# Build status

The MVP build order is in [01 Overview](01-overview.md#decisions-and-mvp-build-order). Each step gives something usable.

| Step | What | Status |
|------|------|--------|
| 1 | Song analysis: upload, paste or auto-transcribe lyrics, emphasis words, vocals + word timings + beats | Done |
| 2 | Caption designer: Font / Emphasis / Motion panels, live preview, platform overlays and safe zones | Done |
| 3 | Single video: cut the part on the waveform, auto and step by step, render on the Node worker | Done |
| 4 | Clip library: watched folder, mood tags, Pexels/Pixabay/YouTube stock browser | Done |
| 5 | Batches: recipes, batch generator, results wall | Done |
| 6 | Posting through Buffer, posting rhythm per platform, scheduler, calendar, Settings | Next |
| 7 | Dashboard from Buffer metrics | |

## Notes from building

### Step 1: song analysis
- The analyzer (`analyzer/`) is a Python BullMQ worker on the `analysis` queue with two jobs, `transcribe` and `analyze`. Heavy work runs in a thread (`asyncio.to_thread`) so the job lock keeps renewing.
- Pasted lyrics are timed by transcribing the isolated vocals with WhisperX, matching the pasted words to the transcript (difflib), then re-aligning each pasted line on its own window. Unmatched words get interpolated times.
- No NVIDIA GPU (e.g. an AMD laptop): run with `docker-compose.cpu.yml`. It uses Whisper `base`, the `Kim_Vocal_2` vocal model and at most 8 CPU threads, so it's slower and rougher but fine for testing.
- Progress: the analyzer writes `analysis_progress` (0–1) and `analysis_stage` as it goes (`analyzer/progress.py`). Each step owns a slice of the bar, and the tqdm bars the libraries already draw (vocal separation, model downloads) move it within that slice. The Generate list and the song page poll every 2 s while a song is busy and show a spinner badge plus the bar.
- Analyzer image: needs `build-essential` + `python3.11-dev` (diffq compiles a C extension), PyTorch 2.8 / torchvision 0.23 from the CUDA 12.8 index installed before the requirements (WhisperX 3.8 needs them), and only `onnxruntime-gpu` (faster-whisper pulls in the CPU build, which hides the GPU one).
- Song pages get their id from the server component, not `useParams`, to avoid a request with `undefined` during prerender.

### Step 2: caption designer
- The composition is `src/remotion/caption-video.tsx`; its timing and placement logic is pure and shared in `src/remotion/timeline.ts`, so the preview, the render and the overlap check agree.
- Caption styles are JSON (`CaptionSettings`, `src/lib/caption-settings.ts`); `withDefaults()` fills settings added later into older saved styles.
- Preset fonts are bundled in `public/fonts` from Fontsource (OFL, licences in `public/fonts/licences`); `scripts/copy-fonts.mjs` refreshes them. Uploaded fonts are served from `/api/fonts/[id]/file`.
- Captions wrap within the middle 66% of the frame (`MAX_TEXT_WIDTH`): centred, that keeps them clear of every app's right-hand buttons. Moving lines stay at or left of centre.
- The overlap warning measures each line with a canvas in the designer and checks it against the zones in `src/lib/platforms.ts`. In one-word mode it measures the biggest word, not the whole line.
- The designer preview autoplays in a loop with no player controls: it's a demo, not an editor.
- Later additions: **Letter case** (`textCase`: asWritten / upper / lower / title; older styles' `uppercase` is read through `withDefaults`), **Bold / Italic / Underline** for all words and, on top, for emphasis words, a **Box behind words** (colour, opacity, corners), and **Use emphasis** (off: emphasis words look like the rest). The bundled fonts have one weight each, so bold is a stroke in the text's own colour and italic is the browser's slant; each word is two stacked copies (outline and shadow behind, fill, bold and underline in front). `wordLook`, `applyCase`, `boldStroke` and `boxPadding` in `src/lib/caption-settings.ts` are shared by the composition and the overlap measure.

### Step 3: single video
- Flow: song page → **Make a video** (`/songs/[id]/make`): cut the part → mode and look → (step by step only) preview → render. The video page (`/videos/[id]`) polls progress and plays the MP4 with the platform overlays.
- The cutter is wavesurfer.js with its regions plugin. Handles snap within 400 ms to lyric line edges first (with 120 ms padding), then downbeats. Named parts are saved in `song_parts`.
- `POST /api/builds` creates one build and one video, stores the overlap warnings the browser measured, updates the song's `lastBuild`, and queues a `render` job.
- The worker (`worker/render.ts`) bundles `src/remotion/index.ts` once, then renders with `renderMedia` (H.264, CRF 20, AAC) to `renders/<videoId>.mp4`. It fetches the song audio and fonts from the web app at `APP_URL`, so the font routes send CORS headers.
- Renders use half the CPU cores by default (`RENDER_CONCURRENCY`). An 8-second test video took about 30 s on a laptop CPU.
- Audio fades in and out over 0.25 s so cuts don't click. "Building up" lays out the whole line and reveals words in place, so nothing jumps.
- With no footage moods picked (or no ready clips for them), the background is an animated gradient and `VideoSpec.cuts` is empty.

### Songs: archive and delete
- The song page's ⋯ menu has **Archive song** (hidden from Generate, restorable from the Archived tab) and **Delete song…**.
- Delete shows how many videos and posts depend on the song (`GET /api/songs/[id]/attachments`) and asks: keep the videos (MP4s outlive the song, since the audio is baked in) or delete them too. `DELETE /api/songs/[id]?videos=keep|delete`. Refused while the song is analysing or any of its videos is rendering.
- Deleting removes the song's audio and vocals from disk, and the MP4s when the videos go too.

### Step 4: clip library
- **Library** page (`/library`) has two tabs: **Your clips** and **Find stock footage** (`?tab=stock&q=` opens a search).
- Every clip is converted by the Node worker on the `clips` queue (`worker/clips.ts`, concurrency 1) to 1080 × 1920, 30 fps, H.264 CRF 21, no audio, at most 60 s. Framing is **crop** (cover, with a horizontal crop position) or **blur** (fitted over a blurred, darkened copy of itself); the filters are in `src/lib/clip-framing.ts`. Changing framing converts again from the kept original (`clips/originals/`).
- Sources: upload (multipart `POST /api/clips`), the **watched folder** (`WATCH_DIR` on the PC, mounted read-only at `/watch`; scanned every 30 s, two folders deep, files untouched for 10 s; each file is imported once, keyed by path + size + modified time), and **stock**.
- Stock: Pexels and Pixabay keys are saved in Settings (tested before saving, stored only in the local `settings` table, shown masked as ••••last4). Searches are cached in Redis for 24 h. "Keep in library" needs at least one mood, downloads the smallest file whose short side is ≥ 1080 (only from Pexels/Pixabay/Vimeo hosts), and records author and link for attribution.
- Moods: picked in the library with a chip picker (type to filter, Enter creates). Settings can rename, merge (rename to an existing name) and delete moods.
- Videos: the Look step picks footage moods. `POST /api/builds/plan` plans the cuts (`src/lib/cut-plan.ts`): cuts land on downbeats, grouping bars so shots last about 3.2 s (at least 1.2 s; fixed 3 s shots when the song has no beats). Each shot gets a random ready clip, never the same one twice in a row, preferring clips long enough for the shot. **Shuffle clips** re-plans. When there are fewer clips than shots, a warning links to the stock search for those moods.
- The composition plays each shot as a muted `OffthreadVideo` in its own `Sequence`, with an 18 % black shade so captions stay readable. The worker passes clip URLs from `APP_URL/api/clips/[id]/file`.
- **YouTube** (added after step 4, at the artist's request): a YouTube Data API v3 key in Settings (tested with a 1-unit `videos` call) adds YouTube to the stock search, and any YouTube link can be pasted with or without a key (`GET /api/stock/youtube?url=`; without a key oEmbed gives title and channel, and the licence shows as unknown). Code: `src/lib/youtube.ts`.
  - Search costs 100 of the 10,000 daily units (about 100 searches a day), so results are cached 24 h like the others. YouTube pages by token: page n reads page n-1's cached token. Vertical searches ask for short videos (`videoDuration=short`), where Shorts are. The real shape comes from `videos.list` `player.embedWidth/Height`. Live streams (no duration) are dropped.
  - Each result shows its licence: **CC BY** (free to reuse with credit) or **Copyrighted** (standard YouTube licence). Copyrighted or unknown clips get a warning in the dialog that posting them can get the video claimed, muted or taken down. The artist chose to allow all of YouTube anyway.
  - The dialog previews in YouTube's embedded player (muted, looping the chosen part) and picks **Start at** and **Length** (1-60 s). Only that part is downloaded. One video can give several clips: `source_id` is `<videoId>@<startMs>`, and "In library" shows when any part of the video is kept.
  - The worker downloads with yt-dlp (`--download-sections` with `--force-keyframes-at-cuts`, video only, `-S res:1080,vcodec:h264`). yt-dlp needs a JS runtime for YouTube; the image's Node 22 is used (`--js-runtimes node`), and the official `yt-dlp_linux` build includes the solver scripts. The worker runs `yt-dlp -U` on start, since YouTube breaks old versions. Errors are turned into plain messages (unavailable, age-restricted, bot check, no connection).
  - Downloading from YouTube is against YouTube's terms, so it may stop working without notice; nothing else in the app depends on it.
- **Sources** (cutting a clip into pieces): from a clip's dialog, **Cut into clips…** picks a start and end on the original and cuts it into 5, 10 or 15 s clips (a leftover under 3 s is dropped). The clip becomes a **source**: `is_source`, with its clips pointing at it by `parent_id` and sharing its original file (`cut_start_ms` / `cut_end_ms`). Code: `src/lib/clip-cut.ts`, `POST /api/clips/[id]/cut`.
  - The Library shows a source as a stacked card with its clip count in the top-right corner; it opens `/library/[id]`: rename (EditableTitle), an overview (clips, ready, footage in clips, original length), the original video, moods for all its clips at once, every clip with its time range, **Cut more clips**, and ⋯ → **Delete source…** (keep the clips, recommended, or delete them too).
  - Sources are never used in videos (`clipsWithMoods` and the mood counts skip them); their clips are. A clip cut from a source can't be cut again: cut the source.
  - YouTube: the dialog takes any start and end (or **Whole video**, up to 15 minutes) and **Make** one clip (up to 60 s) or 5/10/15 s clips. Cutting saves a source with `pending_cut`; the worker downloads the part (without re-encoding at the cut points, to save time), gives it a thumbnail, then cuts it. The browser goes straight to the source page, which shows the download's progress.
  - A shared original is only deleted with the last clip that uses it. `GET /api/clips/[id]/original` streams it for the cutter and the source page.
- The clip dialog's preview is `self-start`: as a flex item it used to stretch to the settings column's height, so wide clips (which show the framing controls) previewed taller than 9:16.
- Stock search could not be tried against the live APIs while building (no network there); the parsing was tested against the documented response shapes, and the yt-dlp download path against a local video.

### Step 5: batches
- **Make a video → Mode and look**: choose **Single video** or **Batch of videos** (5, 10, 15 or 20). A batch takes several caption styles (tick them) and shares them out evenly. **Cut pace** (both modes): Slow (about 6 s), Medium (about 3 s), Fast (every bar); stored as the build's `pacing` (steady / smart / energy) and used by `cutPoints`.
- **Batch generator** (`src/lib/batch.ts`): one seeded random generator per batch; every video gets its own shuffle of clips on the same beat grid, opens on a different clip while the pool lasts, and gets a style from a shuffled even share-out. `POST /api/builds` with `mode: "batch"` makes one build and N videos and queues N renders; the render worker (concurrency 1) does them in order. Overlay warnings are measured in the browser per style (each font loaded first) and sent as style id → warnings.
- **Results wall** (`/batches/[id]`, `GET /api/builds/[id]`): one progress bar for the batch ("Rendering video 3 of 10"), a card per video with its place in line or progress, overlay preview (TikTok / Instagram / YouTube, safe zones) over every card, hover to play, star (`PATCH /api/videos/[id]` `isFavourite`), delete one, ⋯ → **Delete the ones not starred…** / **Delete batch…** (`DELETE /api/builds/[id]?videos=rest|all`; rendering videos are skipped and the worker skips queued ones that were deleted), **Download starred** or **Download all** as a ZIP (`GET /api/builds/[id]/download`, streamed by `src/lib/zip.ts`, stored not compressed).
- **Several saved parts**: in step 1 the saved parts are a multi-select (ticking one also shows it on the waveform; moving its edges unticks it). With parts ticked, the videos use them instead of the yellow area; with two or more, the build is a batch whose videos take the parts in turn, and Single is disabled. Each video's part is in its spec (`startMs`, `endMs`, `partId`, `partName`), which the renderer, the wall, the video page and the song page read before the build's own range. Overlay warnings are measured per part and style ("<part index>:<style id>"). `lastBuild.partIds` remembers the selection.
- **Saved parts** show their start and end on the chip, and the pencil opens an editor to rename a part or **Set to the yellow area** (`PATCH /api/parts/[id]`). Two parts of one song can't cover exactly the same stretch (checked on save and edit), and the Mode and look step warns if ticked parts do. This came from a batch over "two" parts that were saved with the same times.
- Waveform cutter: Next keeps pages mounted and re-runs their effects when you come back, which rebuilds WaveSurfer. `ready` is now reset for each new instance (zooming an instance whose audio hasn't loaded threw "No audio loaded"), and the region is drawn from the latest range instead of the one the page first opened with.
- **Cancel batch** (on the wall's progress card while it renders): `POST /api/builds/[id]/cancel` deletes the videos not finished yet (and the finished ones with `deleteFinished`) and takes their jobs off the render queue. The render in progress stops within about 2 s: `renderVideo` checks every 2 s that its video still exists and cancels `renderMedia` through `makeCancelSignal`, deleting the half-written file; the worker logs it as cancelled rather than failed.
- The song page lists a batch as one row (size, part, stars, ready count) that opens its wall; a batch video's page links back to the wall and can be starred there too.
- **Recipes** (`/api/recipes`): **Save as recipe** on the Mode and look step stores mode, batch size, moods, caption styles and pace (saving under an existing name updates it); the Recipe menu applies one. Settings lists them to rename or delete.
- Varying the framing between videos isn't done: a clip's framing is baked in when it's converted, so it would mean converting clips again per video.
- Renders: about 45 s for a 12 s video on the build machine's CPU, so a batch of 10 takes several minutes.
