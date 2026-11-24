// A caption style's look, saved as JSON on caption_styles.settings and passed straight to the composition.
export type AppearMode = "one" | "building" | "whole";
export type PlacementMode = "stays" | "moves";
export type LinesMode = "one" | "stack";

export type CaptionSettings = {
  size: number; // px on the 1080-wide frame
  width: number; // horizontal stretch, 1 = normal
  letterSpacingEm: number;
  lineHeight: number;
  uppercase: boolean;
  fill: string;
  outline: { weight: number; color: string }; // weight in px, 0 = off
  shadow: { distance: number; softness: number; color: string };
  glow: number; // 0 = off, 1 = strong
  emphasis: { scale: number; color: string; pop: boolean };
  motion: {
    appear: AppearMode;
    placement: PlacementMode;
    lines: LinesMode;
    activeColor: string; // highlight for the word being sung in "whole line" mode
    positionY: number; // 0 = top, 1 = bottom; where the caption sits when it stays put
  };
};

export const DEFAULT_CAPTION_SETTINGS: CaptionSettings = {
  size: 84,
  width: 1,
  letterSpacingEm: 0,
  lineHeight: 1.1,
  uppercase: true,
  fill: "#ffffff",
  outline: { weight: 0, color: "#000000" },
  shadow: { distance: 4, softness: 12, color: "rgba(0,0,0,0.6)" },
  glow: 0,
  emphasis: { scale: 1.4, color: "#ffd23f", pop: true },
  motion: { appear: "building", placement: "stays", lines: "one", activeColor: "#ffd23f", positionY: 0.5 },
};

/** Fill in anything missing from an older saved style, so new settings never break old styles. */
export function withDefaults(s: Partial<CaptionSettings> | null | undefined): CaptionSettings {
  const d = DEFAULT_CAPTION_SETTINGS;
  return {
    ...d,
    ...s,
    outline: { ...d.outline, ...s?.outline },
    shadow: { ...d.shadow, ...s?.shadow },
    emphasis: { ...d.emphasis, ...s?.emphasis },
    motion: { ...d.motion, ...s?.motion },
  };
}

export type CaptionFont = { family: string; url: string | null; weight: number };
