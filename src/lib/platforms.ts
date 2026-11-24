// Where each app's buttons and text sit on a 1080 × 1920 video. Edit these by hand when an app changes its layout.
// Measured roughly from current screenshots; they err on the side of a bigger zone.
export type Zone = { label: string; x: number; y: number; w: number; h: number };
export type PlatformId = "tiktok" | "instagram" | "youtube";

export const PLATFORMS: Record<PlatformId, { name: string; zones: Zone[] }> = {
  tiktok: {
    name: "TikTok",
    zones: [
      { label: "top tabs", x: 0, y: 0, w: 1080, h: 190 },
      { label: "buttons", x: 900, y: 700, w: 180, h: 900 },
      { label: "username and caption", x: 0, y: 1500, w: 900, h: 420 },
    ],
  },
  instagram: {
    name: "Instagram",
    zones: [
      { label: "top bar", x: 0, y: 0, w: 1080, h: 170 },
      { label: "buttons", x: 920, y: 940, w: 160, h: 760 },
      { label: "username and caption", x: 0, y: 1560, w: 920, h: 360 },
    ],
  },
  youtube: {
    name: "YouTube",
    zones: [
      { label: "top bar", x: 0, y: 0, w: 1080, h: 160 },
      { label: "buttons", x: 900, y: 820, w: 180, h: 860 },
      { label: "title and channel", x: 0, y: 1480, w: 900, h: 440 },
    ],
  },
};

export const PLATFORM_IDS = Object.keys(PLATFORMS) as PlatformId[];

export type Box = { x: number; y: number; w: number; h: number };

export function overlaps(a: Box, b: Box) {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}
