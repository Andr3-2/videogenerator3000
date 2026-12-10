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
