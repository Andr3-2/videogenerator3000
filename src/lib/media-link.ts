// Public links to finished MP4s, for Buffer to download from. The worker serves them on MEDIA_PORT and a Cloudflare
// quick tunnel makes that port reachable at https://<random>.trycloudflare.com. Only signed links to rendered videos
// work there; nothing else of the app is exposed.
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { getSetting, setSetting } from "@/lib/settings";

/** Links stay valid this long: Buffer fetches when it publishes, and may retry. */
const VALID_MS = 14 * 24 * 3600_000;

async function secret() {
  let s = await getSetting("media.secret");
  if (!s) {
    s = randomBytes(32).toString("base64url");
    await setSetting("media.secret", s);
  }
  return s;
}

const sign = (s: string, videoId: string, exp: number) => createHmac("sha256", s).update(`${videoId}.${exp}`).digest("base64url").slice(0, 32);

/** The path part of a video's public link: /v/<id>-<expiry>-<signature>.mp4 */
export async function signedVideoPath(videoId: string, now = Date.now()) {
  const exp = Math.floor((now + VALID_MS) / 1000);
  return `/v/${videoId}-${exp}-${sign(await secret(), videoId, exp)}.mp4`;
}

/** The video id a public path is for, or null if the link is forged or expired. */
export async function verifyVideoPath(path: string, now = Date.now()): Promise<string | null> {
  const m = path.match(/^\/v\/([0-9a-f-]{36})-(\d{9,12})-([\w-]{32})\.mp4$/);
  if (!m) return null;
  const [, videoId, expS, sig] = m;
  const exp = Number(expS);
  if (exp * 1000 < now) return null;
  const want = Buffer.from(sign(await secret(), videoId, exp));
  const got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got) ? videoId : null;
}

/**
 * The public base URL: PUBLIC_MEDIA_URL when set (your own tunnel or domain), otherwise the quick tunnel's address,
 * read from cloudflared's metrics endpoint. Null when there's no tunnel running.
 */
export async function publicBaseUrl(): Promise<string | null> {
  if (process.env.PUBLIC_MEDIA_URL) return process.env.PUBLIC_MEDIA_URL.replace(/\/$/, "");
  // Inside Docker the tunnel is "cloudflared"; an app running in a terminal reaches it on localhost (dev setup).
  const candidates = process.env.TUNNEL_METRICS_URL ? [process.env.TUNNEL_METRICS_URL] : ["http://cloudflared:2000", "http://localhost:2000"];
  for (const metrics of candidates) {
    try {
      const res = await fetch(`${metrics}/quicktunnel`, { signal: AbortSignal.timeout(2000) });
      if (!res.ok) continue;
      const { hostname } = (await res.json()) as { hostname?: string };
      if (hostname) return `https://${hostname}`;
    } catch {
      /* try the next */
    }
  }
  return null;
}

/** Check the public address reaches the media server from outside (through Cloudflare and back). */
export async function checkPublicLink(): Promise<{ ok: true; url: string } | { ok: false; url: string | null; reason: string }> {
  const url = await publicBaseUrl();
  if (!url) return { ok: false, url: null, reason: "The tunnel isn't running. Start it with docker compose up -d (the cloudflared service)." };
  try {
    const res = await fetch(`${url}/health`, { signal: AbortSignal.timeout(10_000) });
    const text = await res.text();
    if (res.ok && text.trim() === "vg3000-media") return { ok: true, url };
    return { ok: false, url, reason: `The address answered ${res.status}, not the video server.` };
  } catch {
    return { ok: false, url, reason: "The address didn't answer yet. A new tunnel can take up to a minute to come online." };
  }
}
