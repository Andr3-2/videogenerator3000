// The video composition: background + synced captions + the song audio.
// The browser preview (Player) and the MP4 render use exactly this component.
import { useEffect, useMemo } from "react";
import {
  AbsoluteFill,
  Html5Audio,
  continueRender,
  delayRender,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import type { CaptionFont, CaptionSettings } from "@/lib/caption-settings";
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
};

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
  const emph = word.isEmphasis;
  let color = emph ? style.emphasis.color : style.fill;
  if (style.motion.appear === "whole" && state === "active" && !emph) color = style.motion.activeColor;
  // Words fade in quickly when they first appear; emphasis words can pop.
  const opacity = style.motion.appear === "whole" ? 1 : interpolate(framesIn, [0, 3], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const pop = emph && style.emphasis.pop && sinceStart >= 0 ? spring({ frame: framesIn, fps, config: { damping: 9, stiffness: 180 }, from: 0.55, to: 1 }) : 1;
  return (
    <span
      style={{
        display: "inline-block",
        color,
        fontSize: style.size * (emph ? style.emphasis.scale : 1),
        opacity: state === "future" ? (style.motion.appear === "whole" ? 1 : 0) : opacity,
        transform: `scale(${pop})`,
        WebkitTextStroke: style.outline.weight > 0 ? `${style.outline.weight * 2}px ${style.outline.color}` : undefined,
        paintOrder: "stroke fill",
        textShadow: textShadow(style, color),
        fontFamily: `"${font.family}", sans-serif`,
        fontWeight: font.weight,
        margin: `0 ${style.size * 0.14}px`,
      }}
    >
      {style.uppercase ? word.text.toUpperCase() : word.text}
    </span>
  );
}

function Line({ line, style, font, ms, faded }: { line: CaptionLine; style: CaptionSettings; font: CaptionFont; ms: number; faded?: boolean }) {
  const active = activeWordAt(line, ms);
  const visible =
    faded || style.motion.appear === "whole"
      ? line.words
      : style.motion.appear === "building"
        ? line.words.slice(0, active + 1)
        : active >= 0
          ? [line.words[active]]
          : [];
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

export function CaptionVideo({ words, style, font, audioSrc, audioStartMs, background }: CaptionVideoProps) {
  useFont(font);
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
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
      {audioSrc ? <Html5Audio src={audioSrc} trimBefore={Math.round((audioStartMs / 1000) * fps)} /> : null}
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
