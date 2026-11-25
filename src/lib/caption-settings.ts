// A caption style's look, saved as JSON on caption_styles.settings and passed straight to the composition.
export type AppearMode = "one" | "building" | "whole";
export type PlacementMode = "stays" | "moves";
export type LinesMode = "one" | "stack";
/** How words are capitalised: as written in the lyrics, ALL CAPS, all lower case, or Title Case. */
export type TextCase = "asWritten" | "upper" | "lower" | "title";
/** Bold, italic and underline, for all words or for emphasis words on top of the rest. */
export type TextDecor = { bold: boolean; italic: boolean; underline: boolean };

export type CaptionSettings = {
  size: number; // px on the 1080-wide frame
  width: number; // horizontal stretch, 1 = normal
  letterSpacingEm: number;
  lineHeight: number;
  textCase: TextCase;
  /** @deprecated older styles; read through withDefaults, which turns it into textCase. */
  uppercase?: boolean;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  fill: string;
  // A coloured box behind each word, like TikTok's text background. opacity 0..1.
  box: { enabled: boolean; color: string; opacity: number; roundness: number };
  outline: { weight: number; color: string }; // weight in px, 0 = off
  shadow: { distance: number; softness: number; color: string };
  glow: number; // 0 = off, 1 = strong
  // enabled = false: emphasis words look like every other word.
  emphasis: { enabled: boolean; scale: number; color: string; pop: boolean } & TextDecor;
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
  textCase: "upper",
  bold: false,
  italic: false,
  underline: false,
  fill: "#ffffff",
  box: { enabled: false, color: "#000000", opacity: 0.7, roundness: 0.25 },
  outline: { weight: 0, color: "#000000" },
  shadow: { distance: 4, softness: 12, color: "rgba(0,0,0,0.6)" },
  glow: 0,
  emphasis: { enabled: true, scale: 1.4, color: "#ffd23f", pop: true, bold: false, italic: false, underline: false },
  motion: { appear: "building", placement: "stays", lines: "one", activeColor: "#ffd23f", positionY: 0.5 },
};

/** Fill in anything missing from an older saved style, so new settings never break old styles. */
export function withDefaults(s: Partial<CaptionSettings> | null | undefined): CaptionSettings {
  const d = DEFAULT_CAPTION_SETTINGS;
  // Styles saved before "Letter case" existed only had "All capitals" on or off.
  const textCase: TextCase = s?.textCase ?? (s?.uppercase === false ? "asWritten" : s?.uppercase === true ? "upper" : d.textCase);
  return {
    ...d,
    ...s,
    textCase,
    uppercase: undefined,
    box: { ...d.box, ...s?.box },
    outline: { ...d.outline, ...s?.outline },
    shadow: { ...d.shadow, ...s?.shadow },
    emphasis: { ...d.emphasis, ...s?.emphasis },
    motion: { ...d.motion, ...s?.motion },
  };
}

export type CaptionFont = { family: string; url: string | null; weight: number };

/** A word with the style's letter case applied. */
export function applyCase(text: string, textCase: TextCase): string {
  if (textCase === "upper") return text.toUpperCase();
  if (textCase === "lower") return text.toLowerCase();
  if (textCase === "title") return text.replace(/(^|[\s\-(“"'])(\p{L})(\p{L}*)/gu, (_, pre: string, first: string, rest: string) => pre + first.toUpperCase() + rest.toLowerCase());
  return text;
}

/** The look of one word: the style's own decor plus emphasis, when emphasis is on and the word is an emphasis word. */
export function wordLook(style: CaptionSettings, isEmphasis: boolean) {
  const emph = isEmphasis && style.emphasis.enabled;
  return {
    emph,
    size: style.size * (emph ? style.emphasis.scale : 1),
    bold: style.bold || (emph && style.emphasis.bold),
    italic: style.italic || (emph && style.emphasis.italic),
    underline: style.underline || (emph && style.emphasis.underline),
  };
}

/** Bold is drawn as a stroke in the text colour (the bundled fonts have one weight each): its width in px. */
export const boldStroke = (size: number) => Math.max(1.5, size * 0.045);
/** Padding of the box behind words, in px. */
export const boxPadding = (size: number) => ({ x: size * 0.16, y: size * 0.06 });
