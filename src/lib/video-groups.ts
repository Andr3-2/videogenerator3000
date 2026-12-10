import { formatMs } from "./utils";
/** One made video, as the video lists get it (GET /api/videos, GET /api/songs/[id]/videos). */
export type VideoRow = {
  id: string;
  status: string;
  progress: number;
  createdAt: string;
  startMs: number;
  endMs: number;
  styleName: string | null;
  partName: string | null;
  buildId: string;
  mode: "single" | "batch" | "lyric";
  batchSize: number | null;
  isFavourite: boolean;
  songId: string | null;
  /** The song's title, or the one it had when it was deleted. */
  songTitle: string | null;
};

/** What a list shows: a batch is one entry (it opens its results wall); a single video or lyric video is one each. */
export type VideoItem = { kind: "video"; row: VideoRow } | { kind: "batch"; buildId: string; rows: VideoRow[] };

/** The kinds of content you can filter by: batches of clips, or lyric videos (a single clip counts as clips). */
export type VideoKind = "clips" | "lyric";

export const kindOf = (item: VideoItem): VideoKind => (item.kind === "video" && item.row.mode === "lyric" ? "lyric" : "clips");

/** Rows (newest first) into list entries, keeping the order of each batch's newest video. */
export function groupVideos(rows: VideoRow[]): VideoItem[] {
  const items: VideoItem[] = [];
  const batches = new Map<string, Extract<VideoItem, { kind: "batch" }>>();
  for (const r of rows) {
    if (r.mode !== "batch") {
      items.push({ kind: "video", row: r });
      continue;
    }
    const found = batches.get(r.buildId);
    if (found) found.rows.push(r);
    else {
      const batch = { kind: "batch" as const, buildId: r.buildId, rows: [r] };
      batches.set(r.buildId, batch);
      items.push(batch);
    }
  }
  return items;
}

/** The entries for one song, one kind and/or a search (song, part or caption style; null: any). */
export function filterVideos(
  items: VideoItem[],
  { songId = null, kind = null, query = null }: { songId?: string | null; kind?: VideoKind | null; query?: string | null },
) {
  const q = query?.trim().toLowerCase() ?? "";
  return items.filter((item) => {
    const rows = item.kind === "batch" ? item.rows : [item.row];
    const row = rows[0];
    const text = rows.flatMap((r) => [r.songTitle, r.partName, r.styleName]).filter(Boolean).join(" ").toLowerCase();
    return (songId === null || row.songId === songId) && (kind === null || kindOf(item) === kind) && (!q || text.includes(q));
  });
}

/** The songs that have videos, for the song filter: id and title, in title order. Deleted songs aren't listed. */
export function songsIn(rows: VideoRow[]) {
  const songs = new Map<string, string>();
  for (const r of rows) if (r.songId && !songs.has(r.songId)) songs.set(r.songId, r.songTitle ?? "Untitled song");
  return [...songs].map(([id, title]) => ({ id, title })).sort((a, b) => a.title.localeCompare(b.title));
}

const STATUS: Record<string, string> = { queued: "Waiting", running: "Rendering", done: "Ready", failed: "Failed", paused: "Paused" };

/** What a card or table row shows for an entry, and what it can do. */
export type VideoSummary = {
  key: string;
  href: string;
  songTitle: string;
  kindLabel: string;
  /** The part, or "3 parts: verse, chorus". */
  part: string;
  style: string | null;
  count: number;
  ready: number;
  working: number;
  starred: number;
  /** "18 of 20 ready", "Ready", "Rendering 40%". */
  status: string;
  createdAt: string;
  /** The video whose picture the entry shows: a starred one first, else the first ready one. */
  thumbId: string | null;
  /** Ready videos that would be posted from a selection: a single video, or a batch's starred ones. */
  postable: VideoRow[];
  /** Still rendering: can't be deleted yet. */
  rendering: boolean;
};

export function summarize(item: VideoItem): VideoSummary {
  const rows = item.kind === "batch" ? item.rows : [item.row];
  const r = rows[0];
  const ready = rows.filter((x) => x.status === "done");
  const working = rows.filter((x) => x.status === "queued" || x.status === "running").length;
  const starred = rows.filter((x) => x.isFavourite);
  const thumb = starred.find((x) => x.status === "done") ?? ready[0] ?? null;
  const base = {
    songTitle: r.songTitle ?? "Deleted song",
    style: item.kind === "batch" ? ([...new Set(rows.map((x) => x.styleName).filter(Boolean))].join(", ") || null) : r.styleName,
    count: rows.length,
    ready: ready.length,
    working,
    starred: starred.length,
    createdAt: rows.reduce((max, x) => (x.createdAt > max ? x.createdAt : max), r.createdAt),
    thumbId: thumb?.id ?? null,
    rendering: rows.some((x) => x.status === "running"),
  };
  if (item.kind === "batch") {
    const parts = new Set(rows.map((x) => `${x.startMs}-${x.endMs}`)).size;
    const names = [...new Set(rows.map((x) => x.partName).filter(Boolean))];
    return {
      ...base,
      key: item.buildId,
      href: `/batches/${item.buildId}`,
      kindLabel: `Batch of ${rows.length}`,
      part: parts > 1 ? `${parts} parts${names.length ? `: ${names.join(", ")}` : ""}` : `${r.partName ? `${r.partName}, ` : ""}${formatMs(r.startMs)} – ${formatMs(r.endMs)}`,
      status: working ? `${ready.length} of ${rows.length} ready` : `${ready.length} ready`,
      postable: starred.filter((x) => x.status === "done"),
    };
  }
  return {
    ...base,
    key: r.id,
    href: `/videos/${r.id}`,
    kindLabel: r.mode === "lyric" ? "Lyric video" : "Video",
    part: `${r.partName ? `${r.partName}, ` : ""}${formatMs(r.startMs)} – ${formatMs(r.endMs)}`,
    status: `${STATUS[r.status] ?? r.status}${r.status === "running" ? ` ${Math.round(r.progress * 100)}%` : ""}`,
    postable: r.status === "done" ? [r] : [],
  };
}
