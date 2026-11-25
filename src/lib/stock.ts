// Search Pexels, Pixabay and YouTube for videos and turn their answers into one shape.
import { getSetting } from "@/lib/settings";
import { redis } from "@/lib/queue";
import { testYouTubeKey, youtubeSearch, YouTubeKeyError } from "@/lib/youtube";

export type StockSource = "pexels" | "pixabay" | "youtube";
export type Shape = "any" | "vertical" | "square" | "horizontal";

export type StockVideo = {
  source: StockSource;
  id: string;
  pageUrl: string;
  author: string;
  authorUrl: string;
  width: number;
  height: number;
  durationMs: number;
  thumbnail: string;
  previewUrl: string; // small file for hover playback ("" for YouTube, which previews in its player)
  downloadUrl: string; // the file "tag to keep" downloads (YouTube: the watch page, fetched with yt-dlp)
  tags: string; // YouTube: the title
  /** Pexels and Pixabay clips are free to use; YouTube videos are "cc" (Creative Commons BY) or "standard" (all rights reserved). */
  licence?: "cc" | "standard" | "unknown";
};

const CACHE_SECONDS = 24 * 60 * 60; // Pixabay asks for results to be cached for 24 hours

export class StockKeyError extends Error {}
export { YouTubeKeyError };

function shapeOf(w: number, h: number): Exclude<Shape, "any"> {
  const r = w / h;
  return r < 0.9 ? "vertical" : r > 1.1 ? "horizontal" : "square";
}

/** The file to keep: the smallest one that is at least 1080 on its short side, else the largest. */
function pickDownload<T extends { width: number; height: number }>(files: T[]) {
  const sorted = [...files].filter((f) => f.width && f.height).sort((a, b) => a.width * a.height - b.width * b.height);
  return sorted.find((f) => Math.min(f.width, f.height) >= 1080) ?? sorted[sorted.length - 1];
}

/** A light file for previews: around 360-720 px on the short side. */
function pickPreview<T extends { width: number; height: number }>(files: T[]) {
  const sorted = [...files].filter((f) => f.width && f.height).sort((a, b) => a.width * a.height - b.width * b.height);
  return sorted.find((f) => Math.min(f.width, f.height) >= 360) ?? sorted[sorted.length - 1];
}

type PexelsFile = { link: string; width: number; height: number; file_type: string };
type PexelsVideo = {
  id: number;
  url: string;
  width: number;
  height: number;
  duration: number;
  image: string;
  user: { name: string; url: string };
  video_files: PexelsFile[];
};

async function pexels(key: string, q: string, shape: Shape, page: number): Promise<StockVideo[]> {
  const params = new URLSearchParams({ query: q, per_page: "24", page: String(page), size: "medium" });
  if (shape !== "any") params.set("orientation", shape === "vertical" ? "portrait" : shape === "horizontal" ? "landscape" : "square");
  const res = await fetch(`https://api.pexels.com/videos/search?${params}`, { headers: { Authorization: key } });
  if (res.status === 401 || res.status === 403) throw new StockKeyError("The Pexels API key was refused.");
  if (!res.ok) throw new Error(`Pexels answered ${res.status}.`);
  const data = (await res.json()) as { videos: PexelsVideo[] };
  return data.videos.flatMap((v) => {
    const mp4 = v.video_files.filter((f) => f.file_type === "video/mp4");
    const dl = pickDownload(mp4);
    const pv = pickPreview(mp4);
    if (!dl || !pv) return [];
    return [
      {
        source: "pexels" as const,
        id: String(v.id),
        pageUrl: v.url,
        author: v.user.name,
        authorUrl: v.user.url,
        width: v.width,
        height: v.height,
        durationMs: v.duration * 1000,
        thumbnail: v.image,
        previewUrl: pv.link,
        downloadUrl: dl.link,
        tags: v.url.split("/").filter(Boolean).pop()?.replace(/-\d+$/, "").replace(/-/g, " ") ?? "",
      },
    ];
  });
}

type PixabayFile = { url: string; width: number; height: number; thumbnail?: string };
type PixabayHit = {
  id: number;
  pageURL: string;
  tags: string;
  duration: number;
  user: string;
  user_id: number;
  videos: Record<"large" | "medium" | "small" | "tiny", PixabayFile>;
};

async function pixabay(key: string, q: string, page: number): Promise<StockVideo[]> {
  const params = new URLSearchParams({ key, q, per_page: "24", page: String(page), safesearch: "true" });
  const res = await fetch(`https://pixabay.com/api/videos/?${params}`);
  if (res.status === 400 && (await res.text()).toLowerCase().includes("key")) throw new StockKeyError("The Pixabay API key was refused.");
  if (res.status === 401 || res.status === 403) throw new StockKeyError("The Pixabay API key was refused.");
  if (!res.ok) throw new Error(`Pixabay answered ${res.status}.`);
  const data = (await res.json()) as { hits: PixabayHit[] };
  return data.hits.flatMap((h) => {
    const files = Object.values(h.videos).filter((f) => f.url);
    const dl = pickDownload(files);
    const pv = pickPreview(files);
    if (!dl || !pv) return [];
    const largest = files.sort((a, b) => b.width * b.height - a.width * a.height)[0];
    return [
      {
        source: "pixabay" as const,
        id: String(h.id),
        pageUrl: h.pageURL,
        author: h.user,
        authorUrl: `https://pixabay.com/users/${encodeURIComponent(h.user)}-${h.user_id}/`,
        width: largest.width,
        height: largest.height,
        durationMs: h.duration * 1000,
        thumbnail: h.videos.medium?.thumbnail || h.videos.small?.thumbnail || h.videos.tiny?.thumbnail || "",
        previewUrl: pv.url,
        downloadUrl: dl.url,
        tags: h.tags,
      },
    ];
  });
}

async function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
  try {
    const hit = await redis().get(key);
    if (hit) return JSON.parse(hit) as T;
  } catch {
    /* no cache: still search */
  }
  const value = await load();
  redis().set(key, JSON.stringify(value), "EX", CACHE_SECONDS).catch(() => undefined);
  return value;
}

/** YouTube pages by token: page n needs page n-1's token, which the cache keeps. */
async function youtubePage(key: string, term: string, shape: Shape, page: number): Promise<{ videos: StockVideo[]; nextPageToken: string | null }> {
  return cached(`stock:youtube:${term}:${shape}:${page}`, async () => {
    const token = page > 1 ? (await youtubePage(key, term, shape, page - 1)).nextPageToken : undefined;
    if (page > 1 && !token) return { videos: [], nextPageToken: null };
    return youtubeSearch(key, term, shape, token ?? undefined);
  });
}

/** Search every site that has a key, mixed together, filtered to the shape asked for. */
export async function searchStock(q: string, shape: Shape, page: number) {
  const [pexelsKey, pixabayKey, youtubeKey] = await Promise.all([getSetting("stock.pexelsKey"), getSetting("stock.pixabayKey"), getSetting("stock.youtubeKey")]);
  const term = q.trim().toLowerCase();
  const jobs: Promise<StockVideo[]>[] = [];
  const errors: string[] = [];
  if (pexelsKey) jobs.push(cached(`stock:pexels:${term}:${shape}:${page}`, () => pexels(pexelsKey, term, shape, page)).catch((e) => (errors.push(e.message), [])));
  if (pixabayKey) jobs.push(cached(`stock:pixabay:${term}:${page}`, () => pixabay(pixabayKey, term, page)).catch((e) => (errors.push(e.message), [])));
  if (youtubeKey) jobs.push(youtubePage(youtubeKey, term, shape, page).then((r) => r.videos).catch((e) => (errors.push(e.message), [])));
  const lists = await Promise.all(jobs);
  // Interleave so every site shows near the top.
  const mixed: StockVideo[] = [];
  for (let i = 0; i < Math.max(0, ...lists.map((l) => l.length)); i++) for (const l of lists) if (l[i]) mixed.push(l[i]);
  const results = shape === "any" ? mixed : mixed.filter((v) => shapeOf(v.width, v.height) === shape);
  return { results, sources: { pexels: Boolean(pexelsKey), pixabay: Boolean(pixabayKey), youtube: Boolean(youtubeKey) }, errors };
}

/** Quick check that a key works. */
export async function testKey(source: StockSource, key: string) {
  try {
    if (source === "pexels") await pexels(key, "nature", "any", 1);
    else if (source === "pixabay") await pixabay(key, "nature", 1);
    else await testYouTubeKey(key);
    return { ok: true as const };
  } catch (e) {
    return { ok: false as const, error: e instanceof Error ? e.message : "The key didn't work." };
  }
}

/** Only download Pexels and Pixabay files from their own file servers (YouTube clips are fetched by video id). */
export function isAllowedDownload(url: string) {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && /(^|\.)(pexels\.com|pixabay\.com|vimeo\.com|vimeocdn\.com)$/.test(u.hostname);
  } catch {
    return false;
  }
}
