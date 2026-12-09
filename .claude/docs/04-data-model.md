# Data model

Sixteen Postgres tables hold everything the app knows. The same model is written as code in `src/db/schema.ts` (Drizzle ORM), so this page and the code should stay in step. Files (songs, clips, fonts, MP4s) live on disk; the tables store their paths.

## Songs and lyrics

| Table        | Holds                                  | Key fields |
|--------------|----------------------------------------|------------|
| `bands`      | A band (workspace), see [06 Bands](06-bands.md) | name, colour, logo file, default post text, setup done, archived (date) |
| `songs`      | One uploaded song                      | band, title, audio file, duration, language (default `en`), lyrics text (line breaks = caption lines), lyrics source (pasted / transcribed), analysis status, progress (0–1) and current step while it runs, the running job's token (`analysis_job`: Stop clears it, which stops the analyzer and makes it drop what it would save), vocals file, last build choices, sections as corrected on the song page (`sections`: label, start, end, covering the song end to end; empty = the ones detected from the timing are used, `src/lib/song-sections.ts`), archived (date), the last "re-align this line" (line, queued / running / done / failed, error) |
| `song_words` | One sung word with its timing          | song, line and word number, text, start and end (ms), emphasis yes/no, guessed yes/no (the analyzer couldn't hear it and spread it over a gap; cleared once fixed or checked) |
| `song_beats` | The beat grid of a song                | song, tempo (BPM), beat times, downbeat times |
| `song_parts` | A saved part of a song, e.g. "Chorus 1" | song, name, start and end (ms) |

Analysis status runs: `uploaded` → `transcribing` (only without pasted lyrics) → `awaiting_review` → `analysing` → `ready` (or `failed` with the error).

## Library and looks

| Table            | Holds                          | Key fields |
|------------------|--------------------------------|------------|
| `moods`          | A mood tag                     | name (unique), default yes/no (Dark, Energetic, Dreamy, Calm) |
| `clips`          | One clip, stored at 1080 × 1920 | name, source (upload / watched / pexels / pixabay / youtube), source id (unique per source; YouTube: video id @ start), page and download links, author and link, YouTube part (start and end) and licence, original size, length and file (shared by clips cut from it), source yes/no (a clip cut into pieces; holds them and isn't used in videos), parent source and the part of its original used (also set by trimming), pending cut (a YouTube source still downloading), fit (crop / blur), crop position across and down and zoom (1 to 3), converted file, thumbnail, duration, processing status (queued / running / done / failed, or paused: a download paused from its source page; stopping one marks it failed with "You stopped the download."), progress and error, created |
| `clip_moods`     | Which moods a clip has         | clip, mood |
| `fonts`          | A caption font                 | name, CSS family, file (for uploads), preset yes/no |
| `caption_styles` | A named caption style          | name, font, starter (one of the seeded starter styles, never saved or renamed; not counted by the setup guide), settings JSON (`CaptionSettings` in `src/lib/caption-settings.ts`): Font settings (letter case: as written / ALL CAPS / all lower / Title Case; bold, italic, underline; box behind words), emphasis (on/off, size ×, colour, pop, its own bold/italic/underline), motion (appear, placement, lines, highlight colour, height) |
| `recipes`        | Saved build choices            | name, moods, caption styles, pacing (cut pace), mode, batch size, created |

## Builds, videos and posting

| Table              | Holds                        | Key fields |
|--------------------|------------------------------|------------|
| `builds`           | One press of "Build"         | band (kept when the song is deleted), song (empty once the song is deleted and its videos kept), song title kept for that case, part (and its start/end at the time), mode (batch / single / lyric: a library video behind the whole song), single mode (auto / step), batch size, moods, caption styles, pacing, status |
| `videos`           | One rendered video           | build, number in the batch, video spec (everything Remotion needs: clips with in/out points, style, its part of the song when a batch uses several parts; for a lyric video, `background`: the library video, its `pieces` on the video (video time: where each starts, which footage it plays, how long) and the same in song time as `songPieces`; older ones only have `fromMs`, where the footage starts), render status (queued / running / done / failed, or paused with its batch) and progress, error, MP4 file, overlay warnings, favourite yes/no, its copy on video hosting for Buffer to download (`hosted_key`, `hosted_at`: one upload shared by its posts that go out around the same time, cleared once deleted), created |
| `posts`            | One video on one platform    | band (whose Buffer account sends it), video, platform, post text, YouTube title, scheduled time, status (scheduled / sending / sent / failed), Buffer post id, public link (if Buffer gives one), error (also the note while it waits to be tried again), failed tries to hand it to Buffer (`tries`) and when the next try is (`retry_after`; both reset when it's handed over or given a new time) |
| `metric_snapshots` | A post's numbers on one day  | post, local date (one row per post per day; a later sync that day replaces it), numbers as JSON: reach, impressions, views, likes, comments, shares, saves, follows (left out where the platform doesn't report it) |
| `settings`         | App settings                 | Shared: Pexels, Pixabay and YouTube keys, the secret that signs public video links, video hosting (`video.hosting`: S3 address, bucket, region, access key and secret, public address; saved from Settings after a test, else `MEDIA_S3_*` in `.env`). Per band, under `<key>@<band id>`: whether it posts (`posting.enabled`, stored only as `false` when the band only makes videos), Buffer key and channels, the last metrics sync (`metrics.lastSync`: when, how many posts had numbers, metric types seen per platform, error), and per platform: channel, on by default, posting rhythm (days between posts and time) and last caption |

## How they link

- A **song** has many words, one beat grid, many parts and many builds.
- A **build** has many videos; a **video** has one post per platform it goes to; a **post** has one snapshot per day.
- **Clips** and **moods** are many-to-many through `clip_moods`. Builds and recipes store the mood and style ids they use.
- **Archiving** a song only sets `archived_at`: it leaves the Songs list and can't be used for new builds; everything else stays.
- **Deleting** a song always deletes its words, beats, parts and audio files, and asks what to do with its videos:
  - *keep*: the builds stay with `song_id` empty and `song_title` set, so the MP4s remain playable, downloadable and postable (but can't be re-rendered);
  - *delete*: builds, videos and MP4 files go too, and posts not sent yet are cancelled.
  Posts already sent stay either way (their numbers are kept).

Schedules are not a table of their own: choosing "every 2 days at 20:00" creates the `posts` rows with their dates straight away, and the scheduler sends each one when its time comes. That way the calendar is simply a view of `posts`.
