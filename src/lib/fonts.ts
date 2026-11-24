import type { CaptionFont } from "@/lib/caption-settings";

// Preset font files bundled in public/fonts (copied from @fontsource by scripts/copy-fonts.mjs).
export const PRESET_FILES: Record<string, { file: string; weight: number }> = {
  "TikTok Sans": { file: "/fonts/tiktok-sans.woff2", weight: 800 },
  Inter: { file: "/fonts/inter.woff2", weight: 700 },
  "Archivo Narrow": { file: "/fonts/archivo-narrow.woff2", weight: 700 },
  "Bebas Neue": { file: "/fonts/bebas-neue.woff2", weight: 400 },
  "Rubik Mono One": { file: "/fonts/rubik-mono-one.woff2", weight: 400 },
  "Schibsted Grotesk": { file: "/fonts/schibsted-grotesk.woff2", weight: 700 },
  "Instrument Serif": { file: "/fonts/instrument-serif.woff2", weight: 400 },
  "DM Sans": { file: "/fonts/dm-sans.woff2", weight: 700 },
};

export const FONT_TYPES: Record<string, string> = {
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

export type FontRow = { id: string; name: string; family: string; filePath: string | null; isPreset: boolean };
export type FontInfo = FontRow & CaptionFont;

/** What the composition needs to load a font row. */
export function fontInfo(row: FontRow): FontInfo {
  if (row.isPreset) {
    const preset = PRESET_FILES[row.family];
    return { ...row, url: preset?.file ?? null, weight: preset?.weight ?? 700 };
  }
  return { ...row, url: `/api/fonts/${row.id}/file`, weight: 400 };
}

export const FALLBACK_FONT: CaptionFont = { family: "TikTok Sans", url: PRESET_FILES["TikTok Sans"].file, weight: 800 };
