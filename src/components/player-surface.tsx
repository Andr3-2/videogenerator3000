"use client";

import { ChevronLeft, ChevronRight, Pause, Play, Volume1, Volume2, VolumeX } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { mediaControl, type MediaTarget } from "@/lib/media-target";
import { saveVolume } from "@/lib/volume";
import { cn } from "@/lib/utils";

type Target = MediaTarget;
const control = (t: Target | null) => mediaControl(t);

/** Keys typed into these shouldn't control a player: text fields, and a <video> showing its own controls. */
export function isTyping(target: EventTarget | null) {
  const el = target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  const textInput = tag === "INPUT" && !["checkbox", "radio", "range", "button", "submit"].includes((el as HTMLInputElement).type);
  return textInput || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable || nativeControls(el);
}

function nativeControls(el: EventTarget | null) {
  return el instanceof HTMLMediaElement && el.controls;
}

/**
 * Space as a play/pause shortcut, page-wide. A focused button or checkbox would also react to Space (on key-up),
 * so that is cancelled too. Returns a cleanup.
 */
export function onSpaceKey(handler: () => void, extra?: (e: KeyboardEvent) => void) {
  let ours = false;
  const down = (e: KeyboardEvent) => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || isTyping(e.target)) return;
    if (e.code === "Space") {
      e.preventDefault();
      ours = true;
      if (!e.repeat) handler();
    } else extra?.(e);
  };
  const up = (e: KeyboardEvent) => {
    if (e.code === "Space" && ours) {
      e.preventDefault();
      ours = false;
    }
  };
  window.addEventListener("keydown", down);
  window.addEventListener("keyup", up);
  return () => {
    window.removeEventListener("keydown", down);
    window.removeEventListener("keyup", up);
  };
}

/**
 * The controls every preview shares: click or Space to play/pause, scroll inside it to change the volume,
 * and, when given, ← / → (buttons and keys) for the previous and next video. Shows a short hint of what changed.
 * Listens only while mounted, so a page Next keeps hidden in the background doesn't react.
 */
export function PlayerSurface({
  target,
  children,
  className,
  onPrev,
  onNext,
  prevLabel = "Previous",
  nextLabel = "Next",
  keyboard = true,
}: {
  /** The player: a ref to a <video>/<audio> element or to Remotion's PlayerRef. */
  target: React.RefObject<Target | null>;
  children: React.ReactNode;
  className?: string;
  onPrev?: () => void;
  onNext?: () => void;
  prevLabel?: string;
  nextLabel?: string;
  /** Space / arrows on the whole page. Off when another player on the page owns them. */
  keyboard?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [hint, setHint] = useState<{ kind: "play" | "pause" | "volume" | "back" | "forward"; value?: number; at: number } | null>(null);
  const latest = useRef({ onPrev, onNext });
  useEffect(() => {
    latest.current = { onPrev, onNext };
  });

  const flash = (h: Omit<NonNullable<typeof hint>, "at">) => setHint({ ...h, at: Date.now() });
  useEffect(() => {
    if (!hint) return;
    const t = setTimeout(() => setHint(null), 700);
    return () => clearTimeout(t);
  }, [hint]);

  const toggle = () => {
    const m = control(target.current);
    if (!m) return;
    if (m.isPlaying()) {
      m.pause();
      flash({ kind: "pause" });
    } else {
      m.play();
      flash({ kind: "play" });
    }
  };

  const toggleRef = useRef(toggle);
  useEffect(() => {
    toggleRef.current = toggle;
  });

  // Space and arrows anywhere on the page (not while typing).
  useEffect(() => {
    if (!keyboard) return;
    return onSpaceKey(
      () => toggleRef.current(),
      (e) => {
        if ((e.target as HTMLElement | null)?.getAttribute?.("role") === "slider" || (e.target as HTMLInputElement | null)?.type === "range") return;
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        e.preventDefault();
        const back = e.key === "ArrowLeft";
        // With previous/next items the arrows move between them; otherwise they skip 5 s.
        const go = back ? latest.current.onPrev : latest.current.onNext;
        if (go) return go();
        control(target.current)?.seekBy(back ? -5 : 5);
        setHint({ kind: back ? "back" : "forward", at: Date.now() });
      },
    );
  }, [keyboard, target]);
  // Scroll inside the player: volume up / down. Needs a non-passive listener to stop the page scrolling.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const m = control(target.current);
      if (!m) return;
      const step = e.deltaY < 0 ? 0.05 : -0.05;
      const v = Math.round(Math.min(Math.max(m.getVolume() + step, 0), 1) * 100) / 100;
      m.setVolume(v);
      saveVolume(v);
      setHint({ kind: "volume", value: v, at: Date.now() });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [target]);

  const VolumeIcon = hint?.value === 0 ? VolumeX : (hint?.value ?? 0) < 0.5 ? Volume1 : Volume2;
  const arrow = "absolute top-1/2 z-20 grid size-10 -translate-y-1/2 place-items-center rounded-full bg-black/55 text-white hover:bg-black/75 focus-visible:outline-2";

  return (
    <div
      ref={box}
      data-player-surface
      className={cn("relative select-none", className)}
      // A <video> showing its own controls plays and pauses itself on click.
      onClick={(e) => !nativeControls(e.target) && toggle()}
    >
      {children}
      {hint && (
        <div aria-live="polite" className="pointer-events-none absolute inset-0 z-20 grid place-items-center">
          <span className="flex items-center gap-2 rounded-full bg-black/65 px-4 py-2.5 text-sm font-medium text-white">
            {hint.kind === "play" && <Play className="size-6 fill-current" aria-label="Playing" />}
            {hint.kind === "pause" && <Pause className="size-6 fill-current" aria-label="Paused" />}
            {hint.kind === "back" && <span>−5 s</span>}
            {hint.kind === "forward" && <span>+5 s</span>}
            {hint.kind === "volume" && (
              <>
                <VolumeIcon className="size-5" aria-hidden /> <span className="tabular-nums">{Math.round((hint.value ?? 0) * 100)}%</span>
              </>
            )}
          </span>
        </div>
      )}
      {onPrev && (
        <button
          type="button"
          aria-label={prevLabel}
          title={`${prevLabel} (←)`}
          className={cn(arrow, "left-2")}
          onClick={(e) => {
            e.stopPropagation();
            onPrev();
          }}
        >
          <ChevronLeft className="size-6" aria-hidden />
        </button>
      )}
      {onNext && (
        <button
          type="button"
          aria-label={nextLabel}
          title={`${nextLabel} (→)`}
          className={cn(arrow, "right-2")}
          onClick={(e) => {
            e.stopPropagation();
            onNext();
          }}
        >
          <ChevronRight className="size-6" aria-hidden />
        </button>
      )}
    </div>
  );
}

/**
 * Space to play/pause and ← / → to jump 5 s, page-wide, for a player that isn't wrapped in PlayerSurface
 * (the song page's audio). Ignored while typing.
 */
export function useMediaShortcuts(target: React.RefObject<HTMLMediaElement | null>) {
  useEffect(
    () =>
      onSpaceKey(
        () => {
          const m = target.current;
          if (!m) return;
          if (m.paused) m.play().catch(() => undefined);
          else m.pause();
        },
        (e) => {
          if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
          if ((e.target as HTMLInputElement | null)?.type === "range") return;
          e.preventDefault();
          control(target.current)?.seekBy(e.key === "ArrowLeft" ? -5 : 5);
        },
      ),
    [target],
  );
}
