import type { CaptionSettings } from "../lib/caption-settings";
// The data model of VIDEO GENERATOR 3000.
// Mirrors the "Data model" tab of the spec. Keep the two in step.
import {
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
  moodIds?: string[];
  mode?: "batch" | "single";
  singleMode?: "auto" | "step";
  batchSize?: 5 | 10 | 15 | 20;
  captionStyleIds?: string[];
  pacing?: "steady" | "smart" | "energy";
};

export const songs = pgTable("songs", {
  id: uuid("id").primaryKey().defaultRandom(),
  title: text("title").notNull(),
  audioPath: text("audio_path").notNull(),
  durationMs: integer("duration_ms"),
  language: text("language").notNull().default("en"),
  // Line breaks are caption lines; *word* marks an emphasis word.
  lyricsText: text("lyrics_text"),
  lyricsSource: lyricsSource("lyrics_source"),
  analysisStatus: analysisStatus("analysis_status").notNull().default("uploaded"),
  analysisError: text("analysis_error"),
  vocalsPath: text("vocals_path"),
  lastBuild: jsonb("last_build").$type<LastBuild>(),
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

export const clipSource = pgEnum("clip_source", ["upload", "watched", "pexels", "pixabay"]);
export const clipFit = pgEnum("clip_fit", ["crop", "blur"]);

export const clips = pgTable("clips", {
  id: uuid("id").primaryKey().defaultRandom(),
  source: clipSource("source").notNull(),
  sourceId: text("source_id"),
  sourceUrl: text("source_url"),
  author: text("author"),
  authorUrl: text("author_url"),
  originalWidth: integer("original_width"),
  originalHeight: integer("original_height"),
  fit: clipFit("fit").notNull().default("crop"),
  cropX: real("crop_x").notNull().default(0.5), // 0 = left edge, 1 = right edge
  filePath: text("file_path").notNull(), // always 1080 x 1920
  thumbnailPath: text("thumbnail_path"),
  durationMs: integer("duration_ms"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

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
});

export const buildMode = pgEnum("build_mode", ["batch", "single"]);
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
});

// ---------- Builds, videos and posting ----------

export const jobStatus = pgEnum("job_status", ["queued", "running", "done", "failed"]);

export const builds = pgTable("builds", {
  id: uuid("id").primaryKey().defaultRandom(),
  songId: uuid("song_id")
    .notNull()
    .references(() => songs.id, { onDelete: "cascade" }),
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

/** Everything the Remotion composition needs to draw one video. Filled in by the batch generator. */
export type VideoSpec = {
  durationMs: number;
  cuts: { clipId: string; fromMs: number; toMs: number; clipOffsetMs: number }[];
  captionStyleId: string;
  framing?: string;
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
  },
  (t) => [index("videos_build").on(t.buildId)],
);

export const platform = pgEnum("platform", ["instagram", "youtube", "tiktok"]);
export const postStatus = pgEnum("post_status", ["scheduled", "sending", "sent", "failed"]);

export const posts = pgTable(
  "posts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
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
