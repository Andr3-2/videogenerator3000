import type { CaptionSettings } from "../lib/caption-settings";
// The data model of VIDEO GENERATOR 3000.
// Mirrors the "Data model" tab of the spec. Keep the two in step.
import {
  type AnyPgColumn,
  boolean,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

// ---------- Songs and lyrics ----------

export const analysisStatus = pgEnum("analysis_status", [
  "uploaded", // file stored, nothing done yet
  "transcribing", // auto-transcribe running (only when there are no pasted lyrics)
  "awaiting_review", // lyrics text is there and waits for the artist to check it
  "analysing", // vocals, word timings and beats running
  "ready", // words and beats saved
  "failed",
]);

export const lyricsSource = pgEnum("lyrics_source", ["pasted", "transcribed"]);

/** The choices of a song's last build, used to pre-fill the next one. */
export type LastBuild = {
  partId?: string;
  partIds?: string[]; // a batch over several saved parts
  moodIds?: string[];
  mode?: "batch" | "single";
  singleMode?: "auto" | "step";
  batchSize?: 5 | 10 | 15 | 20;
  captionStyleIds?: string[];
  pacing?: "steady" | "smart" | "energy";
};

// A band (workspace): its songs, posts, Buffer connection and numbers are its own; the clip library, moods and caption
// styles are shared (.claude/docs/06-bands.md). Bands are archived, never deleted.
export const bands = pgTable("bands", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  color: text("color").notNull().default("#7c3aed"), // #rrggbb
  logoPath: text("logo_path"), // under DATA_DIR/bands
  // Added under the song title in every new post's text (e.g. hashtags).
  postText: text("post_text"),
  setupDone: boolean("setup_done").notNull().default(false),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const songs = pgTable("songs", {
  id: uuid("id").primaryKey().defaultRandom(),
  // Empty only on data from before bands; filled on start (src/lib/bands.ts).
  bandId: uuid("band_id").references(() => bands.id),
  title: text("title").notNull(),
  // A "re-align this line" job from the timing editor: which line, and how it went.
  realign: jsonb("realign").$type<{ lineIndex: number; status: "queued" | "running" | "done" | "failed"; error?: string }>(),
  audioPath: text("audio_path").notNull(),
  durationMs: integer("duration_ms"),
  language: text("language").notNull().default("en"),
  // Line breaks are caption lines; *word* marks an emphasis word.
  lyricsText: text("lyrics_text"),
  lyricsSource: lyricsSource("lyrics_source"),
  analysisStatus: analysisStatus("analysis_status").notNull().default("uploaded"),
  analysisError: text("analysis_error"),
  // Set by the analyzer while it works: 0..1 and the step it's on ("Separating vocals").
  analysisProgress: real("analysis_progress").notNull().default(0),
  analysisStage: text("analysis_stage"),
  // The running transcribe/analyze job's token: Stop clears it, which tells the analyzer to stop (analyzer/progress.py).
  analysisJob: text("analysis_job"),
  vocalsPath: text("vocals_path"),
  lastBuild: jsonb("last_build").$type<LastBuild>(),
  // The song's sections as corrected on its page (intro, verse, chorus…), end to end. Empty: the detected ones are
  // used (src/lib/song-sections.ts), worked out again from the timing whenever they're needed.
  sections: jsonb("sections").$type<{ label: string; startMs: number; endMs: number }[]>(),
  // Archived songs are hidden from the Songs list; nothing is deleted.
  archivedAt: timestamp("archived_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const songWords = pgTable(
  "song_words",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    songId: uuid("song_id")
      .notNull()
      .references(() => songs.id, { onDelete: "cascade" }),
    lineIndex: integer("line_index").notNull(),
    wordIndex: integer("word_index").notNull(),
    text: text("text").notNull(),
    startMs: integer("start_ms").notNull(),
    endMs: integer("end_ms").notNull(),
    isEmphasis: boolean("is_emphasis").notNull().default(false),
    // The analyzer couldn't hear this word, so it spread it evenly over a gap: worth checking in the timing editor.
    // Cleared when the word is edited or its line is marked as checked.
    guessed: boolean("guessed").notNull().default(false),
  },
  (t) => [uniqueIndex("song_words_position").on(t.songId, t.lineIndex, t.wordIndex)],
);

export const songBeats = pgTable("song_beats", {
  songId: uuid("song_id")
    .primaryKey()
    .references(() => songs.id, { onDelete: "cascade" }),
  bpm: real("bpm"),
  beatsMs: jsonb("beats_ms").$type<number[]>().notNull(),
  downbeatsMs: jsonb("downbeats_ms").$type<number[]>().notNull(),
});

export const songParts = pgTable("song_parts", {
  id: uuid("id").primaryKey().defaultRandom(),
  songId: uuid("song_id")
    .notNull()
    .references(() => songs.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  startMs: integer("start_ms").notNull(),
  endMs: integer("end_ms").notNull(),
});

// ---------- Library and looks ----------

export const moods = pgTable("moods", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull().unique(),
  isDefault: boolean("is_default").notNull().default(false),
});

// "paused": only library downloads use it (paused from a source's page; src/lib/download-control.ts).
export const jobStatus = pgEnum("job_status", ["queued", "running", "done", "failed", "paused"]);
export const clipSource = pgEnum("clip_source", ["upload", "watched", "pexels", "pixabay", "youtube"]);
export const clipFit = pgEnum("clip_fit", ["crop", "blur"]);

export const clips = pgTable(
  "clips",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name"), // file name, or the stock clip's tags
    source: clipSource("source").notNull(),
    sourceId: text("source_id"), // stock id (YouTube: video id @ start ms), or the watched file's path + size + date
    sourceUrl: text("source_url"), // page on Pexels / Pixabay / YouTube
    downloadUrl: text("download_url"), // stock file to fetch (stock clips only)
    author: text("author"),
    authorUrl: text("author_url"),
    originalWidth: integer("original_width"),
    originalHeight: integer("original_height"),
    // YouTube: the stretch of the video to download (at most 60 s) and its licence ("creativeCommon" / "youtube").
    sourceStartMs: integer("source_start_ms"),
    sourceEndMs: integer("source_end_ms"),
    licence: text("licence"),
    // A clip cut into pieces becomes a source: a page in the library holding its clips. Sources aren't used in videos.
    isSource: boolean("is_source").notNull().default(false),
    parentId: uuid("parent_id").references((): AnyPgColumn => clips.id, { onDelete: "cascade" }),
    // A YouTube source still downloading: the cut to make once its original is here.
    pendingCut: jsonb("pending_cut").$type<{ startMs: number; endMs: number; pieceMs: number }>(),
    originalPath: text("original_path"), // may be shared: clips cut from one original all point at it
    originalDurationMs: integer("original_duration_ms"),
    // The part of the original this clip uses (clips cut into pieces); empty means from the start.
    cutStartMs: integer("cut_start_ms"),
    cutEndMs: integer("cut_end_ms"), // kept so the framing can change without downloading again
    fit: clipFit("fit").notNull().default("crop"),
    cropX: real("crop_x").notNull().default(0.5), // 0 = left edge, 1 = right edge
    cropY: real("crop_y").notNull().default(0.5), // 0 = top edge, 1 = bottom edge
    zoom: real("zoom").notNull().default(1), // 1 = just fills the frame; up to 3 = a third of that, closer in
    filePath: text("file_path"), // the processed clip, always 1080 x 1920; empty until processed
    thumbnailPath: text("thumbnail_path"),
    durationMs: integer("duration_ms"),
    // Downloading and converting run on the worker; the library shows their progress.
    status: jobStatus("status").notNull().default("queued"),
    progress: real("progress").notNull().default(0),
    error: text("error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("clips_source_uniq").on(t.source, t.sourceId), index("clips_parent_idx").on(t.parentId)],
);

export const clipMoods = pgTable(
  "clip_moods",
  {
    clipId: uuid("clip_id")
      .notNull()
      .references(() => clips.id, { onDelete: "cascade" }),
    moodId: uuid("mood_id")
      .notNull()
      .references(() => moods.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.clipId, t.moodId] })],
);

export const fonts = pgTable("fonts", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull().unique(), // what the picker shows, e.g. "Bebas"
  family: text("family").notNull(), // CSS family, e.g. "Bebas Neue"
  filePath: text("file_path"), // uploaded fonts only
  isPreset: boolean("is_preset").notNull().default(false),
});

export type { CaptionSettings };

export const captionStyles = pgTable("caption_styles", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  fontId: uuid("font_id").references(() => fonts.id, { onDelete: "set null" }),
  settings: jsonb("settings").$type<CaptionSettings>().notNull(),
  /** One of the starter styles, never saved or renamed: doesn't count as the setup guide's caption style step. */
  starter: boolean("starter").notNull().default(false),
});

// lyric: one library video as the whole background, the song from a chosen point (src/lib/lyric-video.ts).
export const buildMode = pgEnum("build_mode", ["batch", "single", "lyric"]);
export const singleMode = pgEnum("single_mode", ["auto", "step"]);
export const pacing = pgEnum("pacing", ["steady", "smart", "energy"]);

export const recipes = pgTable("recipes", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  moodIds: jsonb("mood_ids").$type<string[]>().notNull().default([]),
  captionStyleIds: jsonb("caption_style_ids").$type<string[]>().notNull().default([]),
  pacing: pacing("pacing").notNull().default("smart"),
  mode: buildMode("mode").notNull().default("batch"),
  batchSize: integer("batch_size").notNull().default(10),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// ---------- Builds, videos and posting ----------


export const builds = pgTable("builds", {
  id: uuid("id").primaryKey().defaultRandom(),
  bandId: uuid("band_id").references(() => bands.id), // kept even when the song is deleted
  // Empty when the song was deleted but its videos were kept; songTitle remembers what it was.
  songId: uuid("song_id").references(() => songs.id, { onDelete: "set null" }),
  songTitle: text("song_title"),
  partId: uuid("part_id").references(() => songParts.id, { onDelete: "set null" }),
  startMs: integer("start_ms").notNull(), // copied so later edits to the part don't change it
  endMs: integer("end_ms").notNull(),
  mode: buildMode("mode").notNull(),
  singleMode: singleMode("single_mode"),
  batchSize: integer("batch_size"),
  moodIds: jsonb("mood_ids").$type<string[]>().notNull(),
  captionStyleIds: jsonb("caption_style_ids").$type<string[]>().notNull(),
  pacing: pacing("pacing").notNull(),
  status: jobStatus("status").notNull().default("queued"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Everything the Remotion composition needs to draw one video. Filled in by the build. */
export type VideoSpec = {
  durationMs: number;
  // Empty until the clip library (step 4): the video then uses a plain animated background.
  cuts: { clipId: string; fromMs: number; toMs: number; clipOffsetMs: number }[];
  captionStyleId: string;
  framing?: string;
  // The part of the song this video uses, when it differs from the build's (batches over several saved parts).
  startMs?: number;
  endMs?: number;
  partId?: string | null;
  partName?: string | null;
  // A lyric video: this library video (a source or a clip) is the background, made vertical by the worker before
  // rendering; cuts is empty. `pieces` (video time, src/lib/lyric-video.ts) place stretches of it on the video, with the
  // plain background between them; without them (older videos) the footage plays from fromMs to the end.
  // `songPieces` keep the editor's pieces in song time, so "Make again" can open the timeline as it was.
  background?: {
    sourceId: string;
    fromMs: number;
    pieces?: { atMs: number; footageMs: number; lengthMs: number }[];
    songPieces?: { atMs: number; footageMs: number; lengthMs: number }[];
  };
};

export const videos = pgTable(
  "videos",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    buildId: uuid("build_id")
      .notNull()
      .references(() => builds.id, { onDelete: "cascade" }),
    index: integer("index").notNull(),
    spec: jsonb("spec").$type<VideoSpec>().notNull(),
    status: jobStatus("status").notNull().default("queued"),
    filePath: text("file_path"),
    overlayWarnings: jsonb("overlay_warnings").$type<string[]>().notNull().default([]),
    isFavourite: boolean("is_favourite").notNull().default(false),
    progress: real("progress").notNull().default(0), // 0..1 while rendering
    error: text("error"),
    // Its copy on video hosting for Buffer to download, shared by its posts that go out around the same time; deleted
    // once none of them is waiting on Buffer (worker/posting.ts).
    hostedKey: text("hosted_key"),
    hostedAt: timestamp("hosted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("videos_build").on(t.buildId)],
);

export const platform = pgEnum("platform", ["instagram", "youtube", "tiktok"]);
export const postStatus = pgEnum("post_status", ["scheduled", "sending", "sent", "failed"]);

export const posts = pgTable(
  "posts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    bandId: uuid("band_id").references(() => bands.id), // whose Buffer account sends it
    // Kept when a song or build is deleted, so the numbers survive.
    videoId: uuid("video_id").references(() => videos.id, { onDelete: "set null" }),
    platform: platform("platform").notNull(),
    text: text("text"),
    title: text("title"), // YouTube only
    scheduledAt: timestamp("scheduled_at", { withTimezone: true }).notNull(),
    status: postStatus("status").notNull().default("scheduled"),
    bufferPostId: text("buffer_post_id"),
    publicUrl: text("public_url"),
    error: text("error"),
    // Failed tries to hand it to Buffer since its time was last set, and when the worker tries next (backing off:
    // src/lib/post-retry.ts). Both reset when it's handed over or given a new time.
    tries: integer("tries").notNull().default(0),
    retryAfter: timestamp("retry_after", { withTimezone: true }),
    sentAt: timestamp("sent_at", { withTimezone: true }),
  },
  (t) => [index("posts_scheduled").on(t.scheduledAt)],
);

export type PostMetrics = {
  reach?: number;
  impressions?: number;
  views?: number;
  likes?: number;
  comments?: number;
  shares?: number;
  saves?: number;
  follows?: number;
};

export const metricSnapshots = pgTable(
  "metric_snapshots",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    postId: uuid("post_id")
      .notNull()
      .references(() => posts.id, { onDelete: "cascade" }),
    capturedOn: date("captured_on").notNull(),
    metrics: jsonb("metrics").$type<PostMetrics>().notNull(),
  },
  (t) => [uniqueIndex("metric_snapshots_day").on(t.postId, t.capturedOn)],
);

/** Key-value settings: Buffer key and channels, stock keys, folders, posting rhythm per platform. */
export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
});
