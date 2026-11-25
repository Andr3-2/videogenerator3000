// Remotion entry for rendering MP4s on the worker. The browser preview uses CaptionVideo directly.
import { Composition } from "remotion";
import { DEFAULT_CAPTION_SETTINGS } from "@/lib/caption-settings";
import { CaptionVideo, type CaptionVideoProps } from "./caption-video";
import { FRAME, sampleWords } from "./timeline";

const words = sampleWords();
const defaultProps: CaptionVideoProps = {
  words,
  style: DEFAULT_CAPTION_SETTINGS,
  font: { family: "sans-serif", url: null, weight: 700 },
  audioSrc: null,
  audioStartMs: 0,
  background: "dark",
  durationMs: words[words.length - 1].endMs + 1000,
};

export function Root() {
  return (
    <Composition
      id="CaptionVideo"
      component={CaptionVideo as unknown as React.ComponentType<Record<string, unknown>>}
      width={FRAME.width}
      height={FRAME.height}
      fps={FRAME.fps}
      durationInFrames={300}
      defaultProps={defaultProps as unknown as Record<string, unknown>}
      calculateMetadata={({ props }) => ({
        durationInFrames: Math.max(1, Math.ceil((((props as CaptionVideoProps).durationMs ?? 10_000) / 1000) * FRAME.fps)),
      })}
    />
  );
}
