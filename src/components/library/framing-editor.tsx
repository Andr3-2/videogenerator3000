"use client";

import { Segmented, Slider } from "@/components/captions/controls";
import { isVertical } from "@/lib/clip-framing";

export type Framing = { fit: "crop" | "blur"; cropX: number };

/**
 * How a square or horizontal clip becomes vertical: crop to fill (choose what stays in frame)
 * or fit with blurred edges. The 9:16 preview uses the same rules as the conversion.
 */
export function FramingEditor({
  image,
  width,
  height,
  value,
  onChange,
}: {
  image: string;
  width: number | null;
  height: number | null;
  value: Framing;
  onChange: (v: Framing) => void;
}) {
  if (isVertical(width, height)) {
    return <p className="text-sm text-muted-foreground">This clip is already vertical, so it fills the frame as it is.</p>;
  }
  return (
    <div className="flex flex-wrap items-start gap-4">
      <div
        className="relative aspect-[9/16] w-36 shrink-0 overflow-hidden rounded-md border bg-black"
        role="img"
        aria-label={value.fit === "crop" ? "Preview of the cropped clip" : "Preview of the clip fitted over blurred edges"}
      >
        {value.fit === "crop" ? (
          <div
            className="absolute inset-0"
            style={{ backgroundImage: `url("${image}")`, backgroundSize: "cover", backgroundPosition: `${value.cropX * 100}% 50%` }}
          />
        ) : (
          <>
            <div
              className="absolute inset-0 scale-110 blur-md brightness-90"
              style={{ backgroundImage: `url("${image}")`, backgroundSize: "cover", backgroundPosition: "center" }}
            />
            <div className="absolute inset-0" style={{ backgroundImage: `url("${image}")`, backgroundSize: "contain", backgroundRepeat: "no-repeat", backgroundPosition: "center" }} />
          </>
        )}
      </div>
      <div className="flex min-w-48 flex-1 flex-col gap-4">
        <Segmented
          label="Make it vertical"
          value={value.fit}
          onChange={(fit) => onChange({ ...value, fit })}
          options={[
            { value: "crop", label: "Crop to fill" },
            { value: "blur", label: "Fit + blurred edges" },
          ]}
        />
        {value.fit === "crop" ? (
          <Slider
            label="What stays in frame"
            value={value.cropX}
            min={0}
            max={1}
            step={0.01}
            onChange={(cropX) => onChange({ ...value, cropX })}
            format={(v) => (v < 0.34 ? "Left" : v > 0.66 ? "Right" : "Centre")}
          />
        ) : (
          <p className="text-sm text-muted-foreground">The whole shot is kept, with a blurred copy filling the top and bottom.</p>
        )}
      </div>
    </div>
  );
}
