# Changelog

Fixes, and how things were tested, in the order they were made. What the app does now and how it works is in [Build status](build-status.md).

## 2 Dec 2026 (v0.3.1): download progress, disk-full errors, startup database check, spinners

- **YouTube downloads showed 0% the whole time**: the worker read ffmpeg's `time=` lines, but yt-dlp runs ffmpeg with `-loglevel quiet`, so there were none. `downloadYouTube` (`worker/clips.ts`) now passes `--downloader-args "ffmpeg:-progress pipe:2 -nostats"`, which writes `out_time=` lines whatever the log level. Tested with an 8 s stretch in the worker container: progress lines came through.
- **A full disk gives a plain error**: `src/lib/disk-space.ts` spots ENOSPC, "No space left on device" and "[Errno 28]", and the clip and render jobs store "The disk is full. Free some space…" for them, or when under 1 GB is free after a failure. Tested in `disk-space.test.ts`.
- **v0.3.0's database changes hadn't been applied**: moving `hosted_key` from posts to videos made `drizzle-kit push --force` ask whether `posts.tries` was a rename of `posts.hosted_key`. With no terminal it printed an error but exited 0, so the app started against the old database (Posts pages and the posting round failed on `retry_after`). Fixed on this PC by dropping the empty `posts.hosted_key` and pushing again. `npm run db:push` now runs `src/db/push.ts`, which stops startup with instructions when the push didn't really apply (`pushFailed` in `src/db/push-result.ts`, tested in `push-result.test.ts`). Tested in the web container: a clean push passes; an unreachable database stops with the message and exit code 1.
- **Spinners froze with reduced motion**: the `prefers-reduced-motion` rule in `globals.css` cut every animation to one 0.01 ms run, `animate-spin` included (Windows sets it when Animation effects is off). Spinners are exempt now and turn at 1.5 s per turn; everything else stays still.

## 2 Dec 2026: fixes from a code review

- **Timing editor logic out of the component**: `shiftLines`, `lineDrag`, word dragging, `snapLine`, `placeLine` and tap along (`tapWord`, `tapLastEnd`, `endTap`, with the 80 ms tap lag in `tapTime`) moved from closures in `timing-editor.tsx` to pure functions in `src/lib/timing-ops.ts`, with no change in behaviour: checked by running the old closures (from git) and the new functions on 4,000 random songs with identical results, and by `src/lib/timing-ops.test.ts` (moving a line, stretching from each edge, Bring later lines along, a moved line pushing its neighbours, Ctrl-snap to either neighbour, placing at the playhead, tapping with the lag and without overlapping the previous word or the next line, minimum word length). `LineBar` takes focus through a ref (`focus()` via `useImperativeHandle`) instead of a `focusSignal` counter, and the line being fixed is kept per song in `sessionStorage` instead of a module-level `Map`.
- **Posting backs off**: a post that couldn't be uploaded, whose public link didn't answer, that waited for video hosting, or that couldn't reach Buffer was tried every 30-second round for 12 hours (about 1,400 uploads of the same file). It now waits 1, 5, 15, then every 30 minutes (`src/lib/post-retry.ts`, new columns `posts.tries` and `posts.retry_after`), and its note says when the next try is. A post missed after failed tries says what kept failing. Handing a post over moved to `src/lib/hand-over.ts`, without the database, so it's tested against the stand-in R2 with a fake Buffer.
- **One upload per video, streamed**: each platform's post uploaded the same file again (`posts.hosted_key`), and the upload read the whole MP4 into memory. The upload now belongs to the video (`videos.hosted_key`, `hosted_at`; `posts.hosted_key` dropped), is shared by its posts going out around the same time, and is deleted once none of them needs it. It's streamed from disk with its `Content-Length`. `listObjects` follows continuation tokens instead of stopping silently at 1,000 files. Tested against the stand-in R2, now refusing chunked uploads and paging its listings.
- **Bulk dates**: `POST /api/posts/bulk` refuses new times in the past or under a minute away with a 400 saying how many, and updates by `eq()` instead of `inArray(id, [id])`. Validation tested, including the route itself.
- **Mac installer**: a comment on what changing `VG_DIR` does. `docker-compose.yml` fixes the project name (`name: vg3000`), so a new folder keeps the same data volumes (it gets a fresh `.env` and `watch/`).
- **Docs**: this changelog split off from build-status.md.
- **Duplicated code merged**: in the timing editor, one `pushUndo()`, a `useBlockDrag` hook, `EdgeHandle` and `handleArrows` shared by the line bar and word blocks, and `shiftWords` in `timing-ops.ts`. In posting, `forgetUpload` in the worker and `deleteObjectQuietly` in `video-hosting.ts`, plus `errorMessage` in `src/lib/utils.ts`. The stand-in R2 gained `mockHosting` and `tempVideo` for tests. In older code, the preview's app picker and Safe zones toggle are now `OverlayControls` (`platform-overlay.tsx`) in its three places. The dashboard's response type lives in `src/lib/dashboard-data.ts`, used by the route (`satisfies`) and the page. Transcribe and analyze start through `startSongJob` (`src/lib/song-jobs.ts`). In the Library, the open clip's dialog is `OpenClipDialog`, mood choice is `useMoodChoice`, and the cards' hover-to-play is `useHover` (`src/lib/use-hover.ts`). The caption style still is `StyleThumbnail`. No behaviour change.

## Before 2 Dec 2026

Moved from build-status.md as it was.

### Step 4: clip library
- The clip dialog's preview is `self-start`: as a flex item it used to stretch to the settings column's height, so wide clips (which show the framing controls) previewed taller than 9:16.

### Step 5: batches
- **Saved parts**: two parts of one song covering exactly the same stretch are now refused; this came from a batch over "two" parts that were saved with the same times.
- Waveform cutter: Next keeps pages mounted and re-runs their effects when you come back, which rebuilds WaveSurfer. `ready` is now reset for each new instance (zooming an instance whose audio hasn't loaded threw "No audio loaded"), and the region is drawn from the latest range instead of the one the page first opened with.

### Step 6: posting through Buffer
- **Public video links**: The first version served signed links from the worker through a Cloudflare quick tunnel; that was removed after the quick tunnel was dropped by Cloudflare mid-use ("Tunnel not found") and because it made this PC reachable from outside. `PUBLIC_MEDIA_URL`, the `cloudflared` service, `worker/media-server.ts`, `src/lib/media-link.ts` and `/api/settings/public-link` are gone.
- **Video hosting** tested against a stand-in S3 server and public address: nothing set, partly set, wrong key (403), wrong bucket (404), wrong public address, a full post (upload, link check, Buffer's download, delete once live), the sweep (old files of the app removed; new files and other folders kept) and storage being down; then a 5 MB streamed upload arriving byte for byte (the stand-in, like R2, refuses uploads without `Content-Length`), listings two files a page, a video's three posts sharing one upload, an upload removed from the bucket being replaced, and an upload kept for the next try when Buffer can't be reached.
- Tested against a stand-in Buffer server (same queries; it downloads each video from its link): channels, bad key, post now on three platforms (accepted and live with a link; rejected by `createPost`; failed later in Buffer), scheduling with per-platform rhythm, move, retry, platform filter, missed posts, deleting a video.

### Step 7: dashboard
- Tested against the stand-in Buffer server with 37 sent posts over 5 weeks (paging past 50 per channel, posts without numbers yet, a video posted twice to a platform); the real numbers can only be checked on the PC once Buffer has them.

### Polish after the MVP
- **Song page lyrics** follow the song again: the scroll position subtracted the list's own offset from a row position that was already measured from the list, so every line looked out of view and the list jumped back to the top.
- **Trim and crop a clip** tested end to end: a 10 s piece trimmed to 7 s and cropped at 2× converted to 1080 × 1920 matching the preview.
- **Bands** tested: upgrade from a single-band database, a second band with its own Buffer account (mock), its post sent on its own TikTok channel, separate lists, archive and restore.
- **Trim flicker fixed**: the trim editor's and the live preview's video had the start in their address (`#t=`), so moving the start handle reloaded the video on every move. The address is fixed now; the video jumps to the part once loaded.

### Timing editor
- Tested with a song whose second line was spread like the analyzer does: detection, tap along, nudge and undo, save, a re-align request (queued job checked) with its result and failure shown through the analyzer's own `save_realign` / `set_realign`. The WhisperX re-align itself runs only on the PC's analyzer.
- **Fix: timing editor playhead.** It only started following on the audio's `play` event, so a song already playing when the Timing view opened (started in Follow along, or the editor re-created mid-song) showed no moving playhead. It now starts its frame loop on mount and also on `playing` and `timeupdate`. Tested: playing before opening Timing, play inside Timing, switching views back and forth while playing, paused, and Play line stopping by itself.
- **Timing editor: zoomed out and keys.** The line bar's and word blocks' stretch edges (8 px / 6 px each) covered the whole bar when zoomed out, so every drag stretched. They now show only when the bar is at least 3rem wide (word blocks 2rem), using a container query (`@container` on the bar, `@min-[3rem]:block` on the edges); narrower, the whole bar moves. Picking a line in the list now moves keyboard focus to its bar (`focusSignal`), so ←/→, Shift and Ctrl+←/→ work without clicking the timeline first. Tested: a 30 px bar dragged from its edge moves (start and end both change), edges back when zoomed in, and Ctrl+← / → straight after picking a line in the list.

### Change many posts at once
- Tested with 16 scheduled and 4 failed posts: range select, move 2 days later (every post exactly 48 h), spread every 2 days at 19:30 per platform, the past-time block, bulk remove, bulk retry, no tick boxes on Posted, and the API skipping a sent post.

### Mac install
- Tested on Linux pretending to be a Mac (stub `uname`/`docker`/`open`, BSD `sed -i ''`, a local tarball for the download): first install, update keeping `.env` and `watch/` and removing stale files, and `docker compose config` reading `ANALYZER_CPUS`.

### Analyzer
- **Fewer skipped parts, no overlapping words** (`analyzer/pipeline.py`): needed an analyzer rebuild; existing songs improve when re-analysed. See build-status.md, "Analyzer: lyric timing", for how it works.
- Tested with a stand-in aligner that finds words only inside their window and is thrown off by other singing in it, on a song whose middle two lines Whisper missed after a long instrumental: before, 13 of 22 words were guesses and line 2 sat at 3.9 s instead of 20 s; after, all 22 at their real times, none guessed, no overlaps. WhisperX itself can't run in the build sandbox, so the first real songs are the real test.

### Tests
- **Tests added to the repo** (`npm test`, `python -m pytest analyzer/tests`). Before this, every check in the build notes ran from throwaway scripts.
  - First app tests: `src/lib/posting.test.ts` (`scheduleTimes` and `changeTimes`, including clock changes) and `src/lib/video-hosting.test.ts` (`signS3` against AWS's GET and PUT examples, `hostingFromEnv`, `publicLink`, and test/upload/list/check/delete against `src/test/mock-s3.ts`, wrong key, bucket and public address included).
  - Found by them: "Move them all" added days as 24-hour blocks, so a post moved across a clock change shifted by an hour (19:00 → 18:00). Days are now calendar days.
  - Analyzer: `analyzer/tests/test_timing.py` with a stand-in aligner (finds words only inside their window, thrown off by other singing in it): missed lines timed from the lyrics, the old behaviour guessing them, no overlaps, `_no_overlaps`, `_fill_gaps`, debug files, record-and-replay, and every file in `analyzer/tests/fixtures/` replaying to its recorded result.
