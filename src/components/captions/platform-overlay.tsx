"use client";

// Simplified drawings of each app's UI over the preview, using our own icons. Preview only: never rendered into the MP4.
import {
  Bookmark,
  Camera,
  Heart,
  MessageCircle,
  MoreHorizontal,
  Music2,
  Plus,
  Repeat2,
  Search,
  Send,
  Share2,
  ThumbsDown,
  ThumbsUp,
} from "lucide-react";
import { CheckField } from "@/components/captions/controls";
import { PLATFORMS, PLATFORM_IDS, type PlatformId } from "@/lib/platforms";
import { cn } from "@/lib/utils";

// Position helpers in video pixels (1080 × 1920) → percentages of the preview.
const px = (x: number) => `${(x / 1080) * 100}%`;
const py = (y: number) => `${(y / 1920) * 100}%`;
const u = (n: number) => `${(n / 1080) * 100}cqw`; // size that scales with the preview width

function Action({ icon: Icon, label }: { icon: typeof Heart; label?: string }) {
  return (
    <div className="flex flex-col items-center" style={{ gap: u(8) }}>
      <Icon style={{ width: u(78), height: u(78) }} strokeWidth={2.2} fill="currentColor" fillOpacity={0.15} />
      {label ? <span style={{ fontSize: u(30) }}>{label}</span> : null}
    </div>
  );
}

function Column({ top, children }: { top: number; children: React.ReactNode }) {
  return (
    <div className="absolute flex flex-col items-center" style={{ right: px(30), top: py(top), gap: u(46), width: u(130) }}>
      {children}
    </div>
  );
}

function Bottom({ top, user, caption, sound }: { top: number; user: string; caption: string; sound?: string }) {
  return (
    <div className="absolute" style={{ left: px(40), right: px(200), top: py(top), fontSize: u(36), lineHeight: 1.3 }}>
      <div className="font-bold" style={{ fontSize: u(40) }}>{user}</div>
      <div className="opacity-90">{caption}</div>
      {sound ? (
        <div className="mt-[1.5cqw] flex items-center gap-[1.5cqw] opacity-90">
          <Music2 style={{ width: u(34), height: u(34) }} /> {sound}
        </div>
      ) : null}
    </div>
  );
}

function Avatar() {
  return <div className="rounded-full border-2 border-white bg-white/30" style={{ width: u(100), height: u(100) }} />;
}

function TikTok() {
  return (
    <>
      <div className="absolute flex w-full justify-center font-semibold" style={{ top: py(90), gap: u(50), fontSize: u(40) }}>
        <span className="opacity-60">Following</span>
        <span className="border-b-2 border-white pb-[0.6cqw]">For You</span>
        <Search className="absolute" style={{ right: px(50), width: u(56), height: u(56) }} />
      </div>
      <Column top={760}>
        <div className="relative">
          <Avatar />
          <Plus className="absolute -bottom-[2cqw] left-1/2 -translate-x-1/2 rounded-full bg-[#fe2c55]" style={{ width: u(44), height: u(44) }} />
        </div>
        <Action icon={Heart} label="12.4K" />
        <Action icon={MessageCircle} label="318" />
        <Action icon={Bookmark} label="2,041" />
        <Action icon={Share2} label="Share" />
      </Column>
      <Bottom top={1590} user="@yourname" caption="New song out now 🔥 #music" sound="original sound - yourname" />
      <ProgressBar top={1880} />
    </>
  );
}

function Instagram() {
  return (
    <>
      <div className="absolute flex w-full items-center justify-between font-bold" style={{ top: py(80), padding: `0 ${u(44)}`, fontSize: u(52) }}>
        <span>Reels</span>
        <Camera style={{ width: u(60), height: u(60) }} />
      </div>
      <Column top={1000}>
        <Action icon={Heart} label="8,210" />
        <Action icon={MessageCircle} label="164" />
        <Action icon={Repeat2} label="92" />
        <Action icon={Send} label="1,203" />
        <MoreHorizontal style={{ width: u(64), height: u(64) }} />
      </Column>
      <div className="absolute flex items-center" style={{ left: px(40), top: py(1600), gap: u(20), fontSize: u(40) }}>
        <div className="rounded-full bg-white/30" style={{ width: u(80), height: u(80) }} />
        <span className="font-bold">yourname</span>
        <span className="rounded-md border border-white" style={{ padding: `${u(4)} ${u(18)}`, fontSize: u(32) }}>Follow</span>
      </div>
      <div className="absolute opacity-90" style={{ left: px(40), right: px(220), top: py(1720), fontSize: u(36) }}>
        New song out now · <span className="opacity-70">more</span>
      </div>
      <div className="absolute flex items-center opacity-90" style={{ left: px(40), top: py(1800), gap: u(14), fontSize: u(32) }}>
        <Music2 style={{ width: u(32), height: u(32) }} /> yourname · Original audio
      </div>
    </>
  );
}

function YouTube() {
  return (
    <>
      <div className="absolute flex items-center" style={{ right: px(44), top: py(80), gap: u(50) }}>
        <Search style={{ width: u(58), height: u(58) }} />
        <MoreHorizontal style={{ width: u(58), height: u(58) }} />
      </div>
      <Column top={880}>
        <Action icon={ThumbsUp} label="5.1K" />
        <Action icon={ThumbsDown} label="Dislike" />
        <Action icon={MessageCircle} label="201" />
        <Action icon={Share2} label="Share" />
        <Action icon={Repeat2} label="Remix" />
      </Column>
      <div className="absolute flex items-center" style={{ left: px(40), top: py(1560), gap: u(20), fontSize: u(38) }}>
        <div className="rounded-full bg-white/30" style={{ width: u(76), height: u(76) }} />
        <span className="font-semibold">@yourname</span>
        <span className="rounded-full bg-white font-semibold text-black" style={{ padding: `${u(8)} ${u(26)}`, fontSize: u(32) }}>Subscribe</span>
      </div>
      <div className="absolute" style={{ left: px(40), right: px(200), top: py(1670), fontSize: u(38) }}>
        New song out now #shorts
      </div>
      <div className="absolute flex items-center opacity-90" style={{ left: px(40), top: py(1770), gap: u(14), fontSize: u(32) }}>
        <Music2 style={{ width: u(32), height: u(32) }} /> yourname · Original sound
      </div>
      <ProgressBar top={1890} />
    </>
  );
}

function ProgressBar({ top }: { top: number }) {
  return (
    <div className="absolute left-0 right-0 bg-white/30" style={{ top: py(top), height: u(6) }}>
      <div className="h-full w-1/3 bg-white" />
    </div>
  );
}

export function PlatformOverlay({ platform, zones }: { platform: PlatformId | null; zones: boolean }) {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden text-white [container-type:inline-size]" aria-hidden>
      {zones && platform
        ? PLATFORMS[platform].zones.map((z) => (
            <div
              key={z.label}
              className="absolute border border-red-400/70 bg-red-500/25"
              style={{ left: px(z.x), top: py(z.y), width: px(z.w), height: py(z.h) }}
            />
          ))
        : null}
      <div className="absolute inset-0 [filter:drop-shadow(0_0_2px_rgba(0,0,0,0.6))]">
        {platform === "tiktok" && <TikTok />}
        {platform === "instagram" && <Instagram />}
        {platform === "youtube" && <YouTube />}
      </div>
    </div>
  );
}

/**
 * The controls above every preview that has the overlay: which app to show it as (or none), and the safe zones.
 * Rendered as siblings, so they sit in the caller's own row next to any controls of its own.
 */
export function OverlayControls({
  platform,
  onPlatform,
  zones,
  onZones,
}: {
  platform: PlatformId | null;
  onPlatform: (p: PlatformId | null) => void;
  zones: boolean;
  onZones: (v: boolean) => void;
}) {
  return (
    <>
      <div role="group" aria-label="Preview as" className="inline-flex rounded-md border bg-card p-0.5">
        {[null, ...PLATFORM_IDS].map((p) => (
          <button
            key={p ?? "none"}
            type="button"
            aria-pressed={platform === p}
            onClick={() => onPlatform(p)}
            className={cn(
              "min-h-8 rounded px-2.5 text-xs font-medium",
              platform === p ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-secondary",
            )}
          >
            {p ? PLATFORMS[p].name : "No overlay"}
          </button>
        ))}
      </div>
      <CheckField label="Safe zones" checked={zones} onChange={onZones} />
    </>
  );
}
