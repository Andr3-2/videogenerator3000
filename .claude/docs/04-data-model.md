# Data model

Fifteen Postgres tables hold everything the app knows. The same model is written as code in `src/db/schema.ts` (Drizzle ORM), so this page and the code should stay in step. Files (songs, clips, fonts, MP4s) live on disk; the tables store their paths.

## Songs and lyrics

| Table        | Holds                                  | Key fields |
|--------------|----------------------------------------|------------|
| `songs`      | One uploaded song                      | title, audio file, duration, language (default `en`), lyrics text (line breaks = caption lines), lyrics source (pasted / transcribed), analysis status, vocals file, last build choices |
| `song_words` | One sung word with its timing          | song, line and word number, text, start and end (ms), emphasis yes/no |
| `song_beats` | The beat grid of a song                | song, tempo (BPM), beat times, downbeat times |
| `song_parts` | A saved part of a song, e.g. "Chorus 1" | song, name, start and end (ms) |

Analysis status runs: `uploaded` → `transcribing` (only without pasted lyrics) → `awaiting_review` → `analysing` → `ready` (or `failed` with the error).

## Library and looks

| Table            | Holds                          | Key fields |
|------------------|--------------------------------|------------|
| `moods`          | A mood tag                     | name (unique), default yes/no (Dark, Energetic, Dreamy, Calm) |
| `clips`          | One clip, stored at 1080 × 1920 | source (upload / watched folder / Pexels / Pixabay), source id and link, author, original size, fit (crop / blur), crop position, file, thumbnail, duration |
| `clip_moods`     | Which moods a clip has         | clip, mood |
| `fonts`          | A caption font                 | name, CSS family, file (for uploads), preset yes/no |
| `caption_styles` | A named caption style          | name, font, settings JSON (`CaptionSettings` in `src/lib/caption-settings.ts`): Font settings, emphasis (size ×, colour, pop), motion (appear, placement, lines, highlight colour, height) |
| `recipes`        | Saved build choices            | name, moods, caption styles, pacing, mode, batch size |

## Builds, videos and posting

| Table              | Holds                        | Key fields |
|--------------------|------------------------------|------------|
| `builds`           | One press of "Build"         | song, part (and its start/end at the time), mode (batch / single), single mode (auto / step), batch size, moods, caption styles, pacing, status |
| `videos`           | One rendered video           | build, number in the batch, video spec (everything Remotion needs: clips with in/out points, style, words), render status, MP4 file, overlay warnings, favourite yes/no |
| `posts`            | One video on one platform    | video, platform, post text, YouTube title, scheduled time, status (scheduled / sending / sent / failed), Buffer post id, public link (if Buffer gives one), error |
| `metric_snapshots` | A post's numbers on one day  | post, date, reach, impressions, views, likes, comments, shares, saves, follows (empty where the platform doesn't report it) |
| `settings`         | App settings                 | Buffer key and channel ids, Pexels and Pixabay keys, folders, default platforms, and each platform's posting rhythm (days between posts and time) |

## How they link

- A **song** has many words, one beat grid, many parts and many builds.
- A **build** has many videos; a **video** has one post per platform it goes to; a **post** has one snapshot per day.
- **Clips** and **moods** are many-to-many through `clip_moods`. Builds and recipes store the mood and style ids they use.
- Deleting a song deletes its words, beats, parts, builds and videos; posts already sent stay (their numbers are kept).

Schedules are not a table of their own: choosing "every 2 days at 20:00" creates the `posts` rows with their dates straight away, and the scheduler sends each one when its time comes. That way the calendar is simply a view of `posts`.
