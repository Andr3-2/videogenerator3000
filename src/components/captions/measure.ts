// Measures where each caption line will sit, in video pixels, so the designer can warn about button overlap.
// Uses the same wrap width, margins and positions as the composition.
import type { CaptionFont, CaptionSettings } from "@/lib/caption-settings";
import { PLATFORMS, PLATFORM_IDS, overlaps, type Box, type PlatformId } from "@/lib/platforms";
import { FRAME, MAX_TEXT_WIDTH, groupLines, linePosition, type CaptionLine, type CaptionWord } from "@/remotion/timeline";

let canvas: HTMLCanvasElement | null = null;

function wordWidth(text: string, size: number, style: CaptionSettings, font: CaptionFont) {
  canvas ??= document.createElement("canvas");
  const ctx = canvas.getContext("2d")!;
  ctx.font = `${font.weight} ${size}px "${font.family}", sans-serif`;
  const t = style.uppercase ? text.toUpperCase() : text;
  return ctx.measureText(t).width + t.length * style.letterSpacingEm * size + style.size * 0.28 + style.outline.weight * 2;
}

function lineBox(line: CaptionLine, style: CaptionSettings, font: CaptionFont): { w: number; h: number } {
  // In one-word mode only a single word is ever on screen, so the biggest word is the worst case.
  if (style.motion.appear === "one") {
    let w = 0;
    let h = 0;
    for (const word of line.words) {
      const size = style.size * (word.isEmphasis ? style.emphasis.scale : 1);
      w = Math.max(w, Math.min(wordWidth(word.text, size, style, font), (FRAME.width * MAX_TEXT_WIDTH) / style.width) * style.width);
      h = Math.max(h, size * style.lineHeight);
    }
    return { w, h };
  }
  const maxW = (FRAME.width * MAX_TEXT_WIDTH) / style.width;
  let rowW = 0;
  let rowH = 0;
  let height = 0;
  let widest = 0;
  for (const w of line.words) {
    const size = style.size * (w.isEmphasis ? style.emphasis.scale : 1);
    const ww = wordWidth(w.text, size, style, font);
    if (rowW > 0 && rowW + ww > maxW) {
      height += rowH * style.lineHeight;
      widest = Math.max(widest, rowW);
      rowW = 0;
      rowH = 0;
    }
    rowW += ww;
    rowH = Math.max(rowH, size);
  }
  height += rowH * style.lineHeight;
  widest = Math.max(widest, rowW);
  return { w: Math.min(widest, maxW) * style.width, h: height };
}

export type LineWarning = { platform: PlatformId; zone: string; lineIndex: number; text: string };

/** Every line that would sit under an app's buttons or text, for all three platforms. */
export function findOverlaps(words: CaptionWord[], style: CaptionSettings, font: CaptionFont): LineWarning[] {
  const lines = groupLines(words);
  const boxes: { line: CaptionLine; box: Box }[] = [];
  lines.forEach((line, order) => {
    const pos = linePosition(style, order);
    const { w, h } = lineBox(line, style, font);
    const cx = pos.x * FRAME.width;
    const cy = pos.y * FRAME.height;
    boxes.push({ line, box: { x: cx - w / 2, y: cy - h / 2, w, h } });
    // A stacked previous line sits just above the current one.
    if (style.motion.lines === "stack" && order > 0) {
      const prev = lineBox(lines[order - 1], style, font);
      boxes.push({
        line: lines[order - 1],
        box: { x: cx - prev.w / 2, y: cy - h / 2 - style.size * 0.2 - prev.h, w: prev.w, h: prev.h },
      });
    }
  });

  const out: LineWarning[] = [];
  const seen = new Set<string>();
  for (const platform of PLATFORM_IDS) {
    for (const { line, box } of boxes) {
      const zone = PLATFORMS[platform].zones.find((z) => overlaps(box, z));
      const key = `${platform}-${line.index}`;
      if (zone && !seen.has(key)) {
        seen.add(key);
        out.push({ platform, zone: zone.label, lineIndex: line.index, text: line.words.map((w) => w.text).join(" ") });
      }
    }
  }
  return out;
}
