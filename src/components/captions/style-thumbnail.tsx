"use client";

import { Thumbnail } from "@remotion/player";
import { CaptionVideo, type CaptionVideoProps } from "@/remotion/caption-video";
import { FRAME } from "@/remotion/timeline";

/** A still of a caption style on sample words (frame 72 of a 10 s clip, over the dark background), 9:16 at full width. */
export function StyleThumbnail({ words, style, font }: Pick<CaptionVideoProps, "words" | "style" | "font">) {
  return (
    <Thumbnail
      component={CaptionVideo}
      inputProps={{ words, style, font, audioSrc: null, audioStartMs: 0, background: "dark" }}
      compositionWidth={FRAME.width}
      compositionHeight={FRAME.height}
      frameToDisplay={72}
      durationInFrames={300}
      fps={FRAME.fps}
      style={{ width: "100%", aspectRatio: "9 / 16" }}
    />
  );
}
