// YouTube as a clip source: search and look up videos with the YouTube Data API (v3).
// The API can't download; the worker fetches the chosen stretch with yt-dlp.
import type { Shape, StockVideo } from "@/lib/stock";

export class YouTubeKeyError extends Error {}

const API = "https://www.googleapis.com/youtube/v3";
const ID = /^[A-Za-z0-9_-]{11}$/;

/** The video id in a YouTube link (watch, youtu.be, shorts, embed, live), or the id itself. */
export function youtubeId(input: string): string | null {
  const text = input.trim();
  if (ID.test(text)) return text;
  try {
    const u = new URL(text.startsWith("http") ? text : `https://${text}`);
    const host = u.hostname.replace(/^(www\.|m\.|music\.)/, "");
    if (host === "youtu.be") return ID.test(u.pathname.slice(1, 12)) ? u.pathname.slice(1, 12) : null;
    if (host !== "youtube.com" && host !== "youtube-nocookie.com") return null;
    const v = u.searchParams.get("v");
    if (v && ID.test(v)) return v;
    const m = u.pathname.match(/^\/(?:shorts|embed|live|v)\/([A-Za-z0-9_-]{11})/);
    return m ? m[1] : null;
  } catch {
    return null;
  }
}

export const watchUrl = (id: string) => `https://www.youtube.com/watch?v=${id}`;

/** ISO 8601 durations as YouTube gives them, e.g. PT1M3S, PT2H, P1DT4M. */
export function isoDurationMs(iso: string): number {
  const m = iso.match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/);
  if (!m) return 0;
  const [, d, h, min, s] = m.map((x) => Number(x ?? 0));
  return Math.round(((d * 24 + h) * 3600 + min * 60 + s) * 1000);
}

type ApiError = { error?: { code?: number; message?: string; errors?: { reason?: string }[] } };

async function call<T>(path: string, params: Record<string, string>): Promise<T> {
  const res = await fetch(`${API}/${path}?${new URLSearchParams(params)}`);
  if (res.ok) return (await res.json()) as T;
  const body = (await res.json().catch(() => ({}))) as ApiError;
  const reason = body.error?.errors?.[0]?.reason ?? "";
  if (reason === "keyInvalid" || (reason === "badRequest" && /key/i.test(body.error?.message ?? ""))) throw new YouTubeKeyError("The YouTube API key was refused.");
  if (reason === "accessNotConfigured" || reason === "forbidden" || /has not been used|is disabled/i.test(body.error?.message ?? ""))
    throw new YouTubeKeyError("Turn on “YouTube Data API v3” for this key's project in Google Cloud.");
  if (reason === "quotaExceeded" || reason === "dailyLimitExceeded")
    throw new Error("YouTube's free search allowance for today is used up (about 100 searches a day). It resets at midnight Pacific time.");
  throw new Error(`YouTube answered ${res.status}.`);
}

type VideoItem = {
  id: string;
  snippet: { title: string; channelId: string; channelTitle: string; thumbnails: Record<string, { url: string; width?: number; height?: number }> };
  contentDetails: { duration: string };
  status: { license: "youtube" | "creativeCommon"; embeddable?: boolean };
  player?: { embedWidth?: string; embedHeight?: string };
};

/** Full details for up to 50 videos. The player's embed size gives the real shape (Shorts come back tall). */
async function details(key: string, ids: string[]): Promise<StockVideo[]> {
  if (!ids.length) return [];
  const data = await call<{ items: VideoItem[] }>("videos", {
    key,
    id: ids.join(","),
    part: "snippet,contentDetails,status,player",
    maxWidth: "1080",
  });
  return data.items.flatMap((v) => {
    const durationMs = isoDurationMs(v.contentDetails.duration);
    if (!durationMs) return []; // live streams and premieres
    const w = Number(v.player?.embedWidth) || 1920;
    const h = Number(v.player?.embedHeight) || 1080;
    const scale = 1080 / Math.min(w, h);
    const t = v.snippet.thumbnails;
    return [
      {
        source: "youtube" as const,
        id: v.id,
        pageUrl: watchUrl(v.id),
        author: v.snippet.channelTitle,
        authorUrl: `https://www.youtube.com/channel/${v.snippet.channelId}`,
        width: Math.round(w * scale),
        height: Math.round(h * scale),
        durationMs,
        thumbnail: (t.medium ?? t.high ?? t.default)?.url ?? `https://i.ytimg.com/vi/${v.id}/mqdefault.jpg`,
        previewUrl: "",
        downloadUrl: watchUrl(v.id),
        tags: v.snippet.title,
        licence: v.status.license === "creativeCommon" ? "cc" : "standard",
      },
    ];
  });
}

/**
 * One page of search results. YouTube pages by token, so page n reads page n-1's token
 * through `tokenFor` (the cached earlier page). Vertical searches ask for short videos, where Shorts live.
 */
export async function youtubeSearch(
  key: string,
  q: string,
  shape: Shape,
  pageToken: string | undefined,
): Promise<{ videos: StockVideo[]; nextPageToken: string | null }> {
  const params: Record<string, string> = { key, q, part: "id", type: "video", maxResults: "24", safeSearch: "moderate", videoEmbeddable: "true" };
  if (shape === "vertical") params.videoDuration = "short";
  if (pageToken) params.pageToken = pageToken;
  const data = await call<{ items: { id: { videoId: string } }[]; nextPageToken?: string }>("search", params);
  const videos = await details(key, data.items.map((i) => i.id.videoId).filter(Boolean));
  return { videos, nextPageToken: data.nextPageToken ?? null };
}

/** Details for one pasted link. Without a key, oEmbed still gives the title, channel and thumbnail. */
export async function youtubeLookup(key: string | null, id: string): Promise<StockVideo | null> {
  if (key) return (await details(key, [id]))[0] ?? null;
  const res = await fetch(`https://www.youtube.com/oembed?${new URLSearchParams({ url: watchUrl(id), format: "json" })}`);
  if (!res.ok) return null;
  const o = (await res.json()) as { title: string; author_name: string; author_url: string; thumbnail_url: string; width: number; height: number };
  const tall = o.height > o.width;
  return {
    source: "youtube",
    id,
    pageUrl: watchUrl(id),
    author: o.author_name,
    authorUrl: o.author_url,
    width: tall ? 1080 : 1920,
    height: tall ? 1920 : 1080,
    durationMs: 0, // unknown without a key
    thumbnail: `https://i.ytimg.com/vi/${id}/mqdefault.jpg`,
    previewUrl: "",
    downloadUrl: watchUrl(id),
    tags: o.title,
    licence: "unknown",
  };
}

/** Costs 1 unit of the 10,000-a-day allowance (a search costs 100). */
export async function testYouTubeKey(key: string) {
  await call("videos", { key, id: "aqz-KE-bpKQ", part: "id" });
}
