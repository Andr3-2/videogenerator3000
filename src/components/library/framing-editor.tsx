"use client";

import { RotateCcw } from "lucide-react";
import { useRef } from "react";
import { Segmented, Slider } from "@/components/captions/controls";
import { Button } from "@/components/ui/button";
import { cropBox, DEFAULT_FRAMING, isVertical, MAX_ZOOM, type Framing } from "@/lib/clip-framing";

export type { Framing };

/**
 * How a clip becomes vertical. "Crop to fill": a 9:16 box over the original frame; drag it (or use the arrow keys)
 * to choose what stays in, and zoom to take a smaller piece, closer in. "Fit + blurred edges": the whole shot over a
 * blurred copy. The 9:16 preview uses the same maths as the conversion (lib/clip-framing.ts).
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
  const frame = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; cropX: number; cropY: number } | null>(null);
  if (!width || !height) return <p className="text-sm text-muted-foreground">The size of this clip isn&apos;t known yet.</p>;

  const vertical = isVertical(width, height);
  const crop = value.fit === "crop" || vertical;
  const box = cropBox(width, height, value);
  const set = (v: Partial<Framing>) => onChange({ ...value, ...v });
  // Moving the box: a change in pixels → a change in cropX / cropY (0..1 over the room the box has to move).
  const move = (dxFrac: number, dyFrac: number, from: { cropX: number; cropY: number }) =>
    set({
      cropX: box.w < 1 ? Math.min(Math.max(from.cropX + dxFrac / (1 - box.w), 0), 1) : value.cropX,
      cropY: box.h < 1 ? Math.min(Math.max(from.cropY + dyFrac / (1 - box.h), 0), 1) : value.cropY,
    });

  return (
    <div className="flex flex-col gap-4">
      {!vertical && (
        <Segmented
          label="Make it vertical"
          value={value.fit}
          onChange={(fit) => set({ fit })}
          options={[
            { value: "crop", label: "Crop to fill" },
            { value: "blur", label: "Fit + blurred edges" },
          ]}
        />
      )}
      <div className="flex flex-wrap items-start gap-4">
        {/* The original, with the part that's kept */}
        <div className="min-w-48 flex-1">
          <div
            ref={frame}
            className="relative overflow-hidden rounded-md border bg-black"
            style={{ aspectRatio: `${width} / ${height}`, width: `min(100%, ${(22 * width) / height}rem)` }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={image} alt="" className="absolute inset-0 size-full object-cover" draggable={false} />
            {crop && (
              <div
                role="slider"
                tabIndex={0}
                aria-label="What stays in frame (arrow keys move it)"
                aria-valuenow={Math.round(value.cropX * 100)}
                aria-valuetext={`${Math.round(value.cropX * 100)}% across, ${Math.round(value.cropY * 100)}% down`}
                className="absolute cursor-move touch-none rounded-sm border-2 border-white outline-none focus-visible:ring-2 focus-visible:ring-ring"
                style={{
                  left: `${box.x * 100}%`,
                  top: `${box.y * 100}%`,
                  width: `${box.w * 100}%`,
                  height: `${box.h * 100}%`,
                  boxShadow: "0 0 0 9999px rgb(0 0 0 / 0.55)",
                }}
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  drag.current = { x: e.clientX, y: e.clientY, cropX: value.cropX, cropY: value.cropY };
                }}
                onPointerMove={(e) => {
                  const d = drag.current;
                  const r = frame.current?.getBoundingClientRect();
                  if (!d || !r) return;
                  move((e.clientX - d.x) / r.width, (e.clientY - d.y) / r.height, d);
                }}
                onPointerUp={() => (drag.current = null)}
                onPointerCancel={() => (drag.current = null)}
                onKeyDown={(e) => {
                  const step = e.shiftKey ? 0.1 : 0.02;
                  const dir = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
                  if (!dir) return;
                  e.preventDefault();
                  e.stopPropagation(); // not the player's ← / →
                  set({ cropX: Math.min(Math.max(value.cropX + dir[0], 0), 1), cropY: Math.min(Math.max(value.cropY + dir[1], 0), 1) });
                }}
              >
                {/* Thirds, to help place things */}
                <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3 opacity-40">
                  {Array.from({ length: 9 }, (_, i) => (
                    <div key={i} className="border-[0.5px] border-white/60" />
                  ))}
                </div>
              </div>
            )}
          </div>
          <p className="mt-1.5 text-xs text-muted-foreground">
            {crop
              ? "Drag the box to choose what stays in frame (or focus it and use the arrow keys)."
              : "The whole shot is kept, with a blurred copy filling the top and bottom."}
          </p>
        </div>

        {/* The result, 9:16 */}
        <div
          className="relative aspect-[9/16] w-28 shrink-0 overflow-hidden rounded-md border bg-black"
          role="img"
          aria-label={crop ? "Preview of the cropped clip" : "Preview of the clip fitted over blurred edges"}
        >
          {crop ? (
            <div
              className="absolute inset-0"
              style={{
                backgroundImage: `url("${image}")`,
                backgroundSize: `${100 / box.w}% ${100 / box.h}%`,
                backgroundPosition: `${box.w < 1 ? (box.x / (1 - box.w)) * 100 : 0}% ${box.h < 1 ? (box.y / (1 - box.h)) * 100 : 0}%`,
              }}
            />
          ) : (
            <>
              <div
                className="absolute inset-0 scale-110 blur-md brightness-90"
                style={{ backgroundImage: `url("${image}")`, backgroundSize: "cover", backgroundPosition: "center" }}
              />
              <div
                className="absolute inset-0"
                style={{ backgroundImage: `url("${image}")`, backgroundSize: "contain", backgroundRepeat: "no-repeat", backgroundPosition: "center" }}
              />
            </>
          )}
        </div>
      </div>

      {crop && (
        <div className="flex items-end gap-3">
          <div className="flex-1">
            <Slider label="Zoom" value={value.zoom} min={1} max={MAX_ZOOM} step={0.05} onChange={(zoom) => set({ zoom })} format={(v) => `${v.toFixed(1)}×`} />
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => set({ cropX: DEFAULT_FRAMING.cropX, cropY: DEFAULT_FRAMING.cropY, zoom: 1 })}
            disabled={value.zoom === 1 && value.cropX === 0.5 && value.cropY === 0.5}
          >
            <RotateCcw aria-hidden /> Centre
          </Button>
        </div>
      )}
    </div>
  );
}
