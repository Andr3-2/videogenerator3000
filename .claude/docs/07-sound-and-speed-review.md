# Review: aligning by sound, the analyzer, and front-end speed (10 Dec 2026)

Three reviews asked for together. What was changed is marked **Done**; the rest are proposals, roughly in the order
they'd pay off.

## 1. Align by sound (Generate video → Line up)

### How it works now

`src/lib/audio-align.ts` (maths, tested) and `src/app/api/lyric-video/align/route.ts` (decoding):

1. **Decode** both sounds with ffmpeg to mono 8 kHz: the song's audio and the video's original file.
2. **Onset envelope** for each: every 10 ms, how much *new* sound starts, across 6 frequency bands (60 Hz to 4 kHz),
   added up. Then the slow loudness trend is removed (1 s moving average) and it's scaled to unit spread. This keeps
   the rhythm and drops the loudness, EQ and room colour, which differ between the song file and a camera.
3. **Find where the song plays in the video** (`findSegments`):
   - Stretches of 6 s, one every second, are each slid along the whole song (an FFT cross-correlation, normalised so
     loud passages don't win). Each stretch gets an offset and a score.
   - Consecutive stretches agreeing on the offset (within 40 ms) form a run; up to 2 misses (a shout, a cough) don't
     break it. A run of at least 3 is where the song plays; a run much weaker than the best is chance and dropped.
   - **Start and end**: a stretch only says the song is somewhere in its 6 s, so each run's edges are found again at
     the run's offset: second by second, how well the video matches the song; the edge is the change point where that
     goes from above half its level inside the song to below (a sum over the area, so one quiet beat or one loud
     shout can't move it). Talking before the music, or filming after it stopped, is left out.
   - **Several takes / a cut**: several runs make several pieces, each at its place in the song. Overlaps (the same
     chorus filmed twice) keep the better one.
   - **A live band drifting**: a run whose offset drifts more than 30 ms is split into pieces that each keep time.
4. **Refine** each piece's offset on the raw sound with GCC-PHAT (`refineOffset`): 4 s of the video against the song
   within ±40 ms of the rough offset, every frequency weighted equally so a room's echo and a phone's tinny sound don't
   blur the peak. Falls back to the envelope's answer when the peak isn't clear.
5. The pieces go on the timeline (Undo puts the old ones back).

**Measured** (synthetic "filmed" tests: the song with a 120 ms room echo, at 40% volume, with hiss, talking before and
after), 12 different songs/recordings:

| | Before | Now |
|---|---|---|
| Offset error | ~10 ms (one envelope frame) | < 0.01 ms in all 12 |
| Song's start in the video | not found: the whole overlap was used, talking included | 0.15–0.5 s inside the real start (one case 0.8 s early) |
| Song's end | same | 0.15–0.5 s inside the real end |
| Two takes in one file | one offset for everything | two pieces |
| Live band 0.3% slow (180 ms off after 60 s) | pieces drift out of time | split into pieces each within 40 ms |
| 10-min video, 4-min song | ~0.5 s | ~1.7 s (+ decoding) |

The edges are deliberately a little inside the song: losing a few frames is better than putting talking on the music.

### Ideas not done yet

- **Drop the video with sound on the line-up step** and see the match: draw the per-second match score under the
  footage track, so it's visible where the song was found and how well. Useful when it's wrong.
- **Use the separated stems**: the analyzer keeps the song's vocal stem. A camera at a show hears the band and the
  crowd singing; matching the video against the instrumental (song minus vocals) would ignore the crowd. Needs the
  instrumental kept (the separator writes it; we delete it now).
- **Tempo-stretched footage**: for a live band far out of time, split pieces jump by a few frames at each join. The
  alternative is changing the footage's speed slightly per piece (ffmpeg `setpts`), which keeps it continuous.
- **Cache the song's envelope** after analysis (it's the same every time): saves decoding the song on each click.

**To test with your camera video**: drop it in the Library, Generate video → pick it and the song → Line up → Align by
sound. The toast says where the song starts in the video and in the song, and how much of the video matched. If it's
wrong, the debug numbers (per-second scores) can be added to the answer.

## 2. The analyzer

### What it does now (`analyzer/pipeline.py`, `_analyze`)

1. **Separate the vocals** (audio-separator), reused if done before.
2. **Whisper large-v3** transcribes the whole vocal stem (with its voice detector tuned down for singing).
3. **Match** what Whisper heard to the pasted lyrics (difflib over the whole song), giving rough times per word.
4. **Forced alignment** (whisperX's wav2vec2) of each lyric line inside the window the rough times give it; lines
   mostly not heard are aligned between their heard neighbours, or spread evenly.
5. **Beats** (Beat This!) on the full mix.
6. Back in the app, **sections** (intro, verse, chorus…) are worked out in TypeScript from the lyrics' stanzas, repeated
   lines and the beats (`src/lib/song-sections.ts`).

**Done**: every analysis now prints how long each stage took (`Timings: Separating vocals 41.2 s, …` in
`docker compose logs analyzer`), so the next proposals can be measured instead of guessed.

### Knowing the parts first

The song's structure is mostly known *before* listening: the pasted lyrics have stanzas (blank lines), and repeated
stanzas are choruses. Today that's only used after the analysis, for the sections. Used during it:

- **Match stanza by stanza, in order.** Step 3 matches heard words to lyrics over the whole song at once; a chorus
  sung four times can be matched to the wrong repeat, which puts a whole line in the wrong place (the "spread" and
  "lyrics" guesses in the debug files). Matching stanza by stanza, in order (a dynamic-programming alignment over
  stanzas, then words inside each), can't cross repeats. **Likely the biggest accuracy gain.**
- **Choruses help each other.** When one chorus is timed well (heard clearly), its word rhythm relative to its first
  word is the same in the others (same melody). A chorus Whisper mostly missed can take that pattern, placed at its
  first heard word, instead of being spread evenly.
- **Forced alignment per stanza instead of per line**: fewer, longer windows are more robust for wav2vec2 than many
  short ones (short windows are where words get squeezed).

### Making it faster

- **Whisper only finds rough positions when lyrics are pasted**, and forced alignment does the precise timing. A
  smaller model (`large-v3-turbo`, several times faster, similar accuracy for this) is probably enough here; it's one
  setting (`WHISPER_MODEL`) to try on a few songs, comparing with the debug files (`analyzer/replay.py`).
- **Skip Whisper for well-structured songs**: with stanzas known, the vocal stem's loudness shows where singing is;
  stanza windows from that plus forced alignment could time most songs without Whisper, keeping Whisper for the
  stanzas that fail. Bigger change; worth it only if the timings show Whisper dominates.
- **Beats in parallel**: Beat This! is small; it could run on the CPU while Whisper uses the GPU instead of after it.
  Saves its few seconds.

Suggested order: look at the new timings on a couple of analyses → try `large-v3-turbo` → stanza-by-stanza matching →
chorus patterns.

## 3. Front-end speed

Measured in Edge (production build, Chrome DevTools counters over each scenario), before → after:

| Scenario | Script | Style recalcs | Layouts |
|---|---|---|---|
| Song page, Follow along, playing 6 s | 421 → 85 ms | 993 → 990 | 1087 → 1083 |
| Song page, Timing editor, playing 6 s | 122 → 76 ms | 998 → 997 | 1108 → 1106 |
| Generate clips, playing 6 s | 183 → 85 ms (style 160 → 78 ms, layout 174 → 78 ms) | 1983 → 987 | 1984 → 987 |
| Videos page idle 12 s (polling) | 18 → 4 ms | 0 | 0 |
| Typing in a search, hovering cards | ~same (already cheap: 20–30 ms) | | |

(One style recalc and layout per frame while playing is the moving playhead itself: expected and cheap.)

**Done**:

- **Follow along redrew every line of the song 60 times a second** while playing (it set the time on every frame). It
  now redraws only when the lit word, the line, or the words already sung change (`lyrics-check.tsx`).
- **WaveSurfer followed the playhead with `scrollIntoView` on every frame**, forcing a layout each time: a third of the
  Generate clips page's work while playing. Turned off; the cutter scrolls once when the playhead leaves the view
  (`waveform-cutter.tsx`).
- **The Library re-downloaded every thumbnail every 2 s** while any clip was downloading or converting (a cache-busting
  stamp bumped on each poll). A clip's thumbnail address already changes with its status and framing, so the stamp
  bump is gone (`clip-library.tsx`, `source-view.tsx`).
- **Polling redrew whole lists when nothing changed**: Videos, Library, a source, a batch, a video, Posts, Songs and a
  song replace their data every 2–15 s while something's busy. `keepIfSame` (`src/lib/same-json.ts`) keeps the old
  state when the data is the same, so React skips the redraw. The app status (sidebar counts, activity) only notifies
  when its answer changed.
- **Thumbnails load lazily** (`loading="lazy" decoding="async"`): the Library has 452 clips; opening it downloaded and
  decoded all their pictures at once.
- **React Compiler on** (`reactCompiler: true`): memoises components automatically. Measured a further ~20% less script
  while playing; the build takes ~19 s instead of ~14 s. All pages and the main flows were checked after turning it on.

**Not worth changing** (measured cheap): typing in searches, hovering cards, idle pages, the player bar's 20 updates a
second, the timing editor's frame loop (already state-free).
