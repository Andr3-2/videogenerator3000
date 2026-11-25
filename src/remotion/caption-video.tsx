// The video composition: background + synced captions + the song audio.
// The browser preview (Player) and the MP4 render use exactly this component.
import { useEffect, useMemo } from "react";
import {
  AbsoluteFill,
  Html5Audio,
  OffthreadVideo,
  Sequence,
  continueRender,
  delayRender,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { applyCase, boldStroke, boxPadding, wordLook, type CaptionFont, type CaptionSettings } from "@/lib/caption-settings";
import {
  FRAME,
  MAX_TEXT_WIDTH,
  activeWordAt,
  currentLineAt,
  groupLines,
  linePosition,
  type CaptionLine,
  type CaptionWord,
} from "./timeline";

export type CaptionVideoProps = {
  words: CaptionWord[];
  style: CaptionSettings;
  font: CaptionFont;
  audioSrc: string | null;
  audioStartMs: number;
  background: "dark" | "light";
  /** Length of the video; the composition's duration comes from it when rendering. */
  durationMs?: number;
  /** Footage, one entry per shot. Empty: the plain animated background. */
  clips?: ClipShot[];
};

export type ClipShot = { src: string; fromMs: number; toMs: number; offsetMs: number };

/** The shots, each a muted clip in its own sequence, cut on the beat. */
function Footage({ clips }: { clips: ClipShot[] }) {
  const { fps } = useVideoConfig();
  const f = (ms: number) => Math.round((ms / 1000) * fps);
  return (
    <>
      {clips.map((c, i) => (
        <Sequence key={i} from={f(c.fromMs)} durationInFrames={Math.max(f(c.toMs) - f(c.fromMs), 1)} layout="absolute-fill">
          <OffthreadVideo src={c.src} muted trimBefore={f(c.offsetMs)} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
        </Sequence>
      ))}
      {/* A light shade so white captions stay readable on bright footage. */}
      <AbsoluteFill style={{ backgroundColor: "rgba(0,0,0,0.18)" }} />
    </>
  );
}

/** Load the caption font before the first frame is drawn (the render waits for it too). */
function useFont(font: CaptionFont) {
  useEffect(() => {
    if (!font.url) return;
    const handle = delayRender(`Loading font ${font.family}`);
    let done = false;
    const finish = () => {
      if (!done) continueRender(handle);
      done = true;
    };
    const face = new FontFace(font.family, `url(${font.url})`, { weight: "100 900" });
    face
      .load()
      .then((loaded) => document.fonts.add(loaded))
      .catch((err) => console.warn(`Font ${font.family} failed to load`, err))
      .finally(finish);
    return finish;
  }, [font.family, font.url]);
}

function textShadow(style: CaptionSettings, color: string) {
  const parts: string[] = [];
  if (style.shadow.distance > 0 || style.shadow.softness > 0) {
    parts.push(`0 ${style.shadow.distance}px ${style.shadow.softness}px ${style.shadow.color}`);
  }
  if (style.glow > 0) {
    const r = Math.round(style.glow * 36);
    parts.push(`0 0 ${r}px ${color}`, `0 0 ${r * 2}px ${color}`);
  }
  return parts.length ? parts.join(", ") : undefined;
}

function Word({
  word,
  style,
  font,
  state,
  ms,
}: {
  word: CaptionWord;
  style: CaptionSettings;
  font: CaptionFont;
  state: "past" | "active" | "future";
  ms: number;
}) {
  const { fps } = useVideoConfig();
  const sinceStart = ms - word.startMs;
  const framesIn = (sinceStart / 1000) * fps;
  const look = wordLook(style, word.isEmphasis);
  let color = look.emph ? style.emphasis.color : style.fill;
  if (style.motion.appear === "whole" && state === "active" && !look.emph) color = style.motion.activeColor;
  // Words fade in quickly when they first appear; emphasis words can pop.
  const opacity = style.motion.appear === "whole" ? 1 : interpolate(framesIn, [0, 3], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const pop = look.emph && style.emphasis.pop && sinceStart >= 0 ? spring({ frame: framesIn, fps, config: { damping: 9, stiffness: 180 }, from: 0.55, to: 1 }) : 1;
  const text = applyCase(word.text, style.textCase);
  const bold = look.bold ? boldStroke(look.size) : 0;
  const outline = style.outline.weight;
  const shadow = textShadow(style, color);
  const pad = boxPadding(look.size);
  // Two copies stacked in one grid cell: the back one carries the outline and shadow, the front one the fill,
  // bold stroke and underline. That way bold and outline each keep their own colour.
  const cell: React.CSSProperties = { gridArea: "1 / 1" };
  return (
    <span
      style={{
        display: "inline-grid",
        fontSize: look.size,
        fontStyle: look.italic ? "italic" : "normal",
        opacity: state === "future" ? (style.motion.appear === "whole" ? 1 : 0) : opacity,
        transform: `scale(${pop})`,
        fontFamily: `"${font.family}", sans-serif`,
        fontWeight: font.weight,
        margin: style.box.enabled ? `${pad.y}px ${style.size * 0.05}px` : `0 ${style.size * 0.14}px`,
        ...(style.box.enabled && {
          backgroundColor: withAlpha(style.box.color, style.box.opacity),
          padding: `${pad.y}px ${pad.x}px`,
          borderRadius: look.size * style.box.roundness,
        }),
      }}
    >
      {outline > 0 && (
        <span
          aria-hidden
          style={{ ...cell, color: style.outline.color, WebkitTextStroke: `${outline * 2 + bold}px ${style.outline.color}`, textShadow: shadow }}
        >
          {text}
        </span>
      )}
      <span
        style={{
          ...cell,
          color,
          WebkitTextStroke: bold ? `${bold}px ${color}` : undefined,
          paintOrder: "stroke fill",
          textShadow: outline > 0 ? undefined : shadow,
          textDecorationLine: look.underline ? "underline" : undefined,
          textDecorationThickness: look.underline ? Math.max(2, look.size * 0.07) : undefined,
          textUnderlineOffset: look.underline ? look.size * 0.12 : undefined,
          textDecorationSkipInk: "none",
        }}
      >
        {text}
      </span>
    </span>
  );
}

/** "#rrggbb" plus an opacity as rgba(); other colour strings are used as they are. */
function withAlpha(color: string, alpha: number) {
  const m = color.match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
  if (!m) return color;
  return `rgba(${parseInt(m[1], 16)}, ${parseInt(m[2], 16)}, ${parseInt(m[3], 16)}, ${alpha})`;
}

function Line({ line, style, font, ms, faded }: { line: CaptionLine; style: CaptionSettings; font: CaptionFont; ms: number; faded?: boolean }) {
  const active = activeWordAt(line, ms);
  // "Building up" lays out the whole line and reveals words in place, so nothing jumps as words arrive.
  const visible =
    faded || style.motion.appear !== "one" ? line.words : active >= 0 ? [line.words[active]] : [];
  return (
    <div
      style={{
        display: "flex",
        flexWrap: "wrap",
        justifyContent: "center",
        alignItems: "baseline",
        lineHeight: style.lineHeight,
        letterSpacing: `${style.letterSpacingEm}em`,
        opacity: faded ? 0.45 : 1,
        textAlign: "center",
      }}
    >
      {visible.map((w) => {
        const i = line.words.indexOf(w);
        const state = faded ? "past" : i === active ? "active" : i < active ? "past" : "future";
        return <Word key={`${line.index}-${i}`} word={w} style={style} font={font} state={state} ms={faded ? line.endMs + 10_000 : ms} />;
      })}
    </div>
  );
}

function Background({ tone }: { tone: "dark" | "light" }) {
  const frame = useCurrentFrame();
  const angle = 160 + Math.sin(frame / 90) * 25;
  const colors = tone === "dark" ? ["#1b1233", "#0b1d2e", "#2a0f1f"] : ["#f4efe6", "#dfe9f3", "#f3dfe4"];
  return <AbsoluteFill style={{ background: `linear-gradient(${angle}deg, ${colors.join(", ")})` }} />;
}

export function CaptionVideo({ words, style, font, audioSrc, audioStartMs, background, clips }: CaptionVideoProps) {
  useFont(font);
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();
  // Short fade at both ends so a cut in the middle of the song doesn't click.
  const fade = Math.round(fps * 0.25);
  const volume = (f: number) =>
    interpolate(f, [0, fade, durationInFrames - fade, durationInFrames], [0, 1, 1, 0], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    });
  const ms = (frame / fps) * 1000;
  const lines = useMemo(() => groupLines(words), [words]);
  const current = currentLineAt(lines, ms);
  const line = current >= 0 ? lines[current] : null;
  const prev = line && style.motion.lines === "stack" && current > 0 ? lines[current - 1] : null;
  const pos = linePosition(style, Math.max(current, 0));
  const boxWidth = (FRAME.width * MAX_TEXT_WIDTH) / style.width;

  return (
    <AbsoluteFill>
      <Background tone={background} />
      {clips?.length ? <Footage clips={clips} /> : null}
      {audioSrc ? <Html5Audio src={audioSrc} trimBefore={Math.round((audioStartMs / 1000) * fps)} volume={volume} /> : null}
      {line ? (
        <div
          style={{
            position: "absolute",
            left: pos.x * FRAME.width,
            top: pos.y * FRAME.height,
            width: boxWidth,
            transform: `translate(-50%, -50%) scaleX(${style.width})`,
          }}
        >
          {prev ? (
            <div style={{ position: "absolute", bottom: "100%", left: 0, right: 0, paddingBottom: style.size * 0.2 }}>
              <Line line={prev} style={style} font={font} ms={ms} faded />
            </div>
          ) : null}
          <Line line={line} style={style} font={font} ms={ms} />
        </div>
      ) : null}
    </AbsoluteFill>
  );
}
