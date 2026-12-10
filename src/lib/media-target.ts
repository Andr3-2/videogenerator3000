type RemotionEvent = "play" | "pause" | "seeked" | "ended" | "frameupdate" | "volumechange" | "mutechange";

/** Remotion's player (only the parts used here). */
export type RemotionLike = {
  getCurrentFrame: () => number;
  seekTo: (frame: number) => void;
  isPlaying: () => boolean;
  play: () => void;
  pause: () => void;
  getVolume: () => number;
  setVolume: (v: number) => void;
  isMuted: () => boolean;
  mute: () => void;
  unmute: () => void;
  addEventListener: (name: RemotionEvent, cb: () => void) => void;
  removeEventListener: (name: RemotionEvent, cb: () => void) => void;
};

/** Something that plays: an HTML <video>/<audio> or Remotion's player. */
export type MediaTarget = HTMLMediaElement | RemotionLike;

export const FPS = 30; // the composition's frame rate (FRAME.fps)

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

/**
 * One way to drive either kind of player, read when an event happens. `durationMs` is needed for Remotion's player,
 * which doesn't say how long it is (an HTML element knows its own).
 */
export function mediaControl(t: MediaTarget | null, durationMs?: number) {
  if (!t) return null;
  if (!("getCurrentFrame" in t)) {
    const duration = () => (Number.isFinite(t.duration) ? t.duration * 1000 : (durationMs ?? 0));
    return {
      currentMs: () => t.currentTime * 1000,
      durationMs: duration,
      seekTo: (ms: number) => {
        t.currentTime = clamp(ms, 0, duration() || Infinity) / 1000;
      },
      seekBy(sec: number) {
        this.seekTo(this.currentMs() + sec * 1000);
      },
      isPlaying: () => !t.paused && !t.ended,
      play: () => void t.play().catch(() => undefined),
      pause: () => t.pause(),
      getVolume: () => (t.muted ? 0 : t.volume),
      setVolume: (v: number) => {
        t.volume = v;
        t.muted = v <= 0;
      },
      /** The saved volume, for a player that appears: a silent preview (muted) stays muted. */
      applyVolume: (v: number) => {
        t.volume = v;
        if (v <= 0) t.muted = true;
      },
      /** Calls `cb` whenever it plays, pauses, seeks or learns its length. Returns a cleanup. */
      listen: (cb: () => void) => {
        const names = ["play", "playing", "pause", "seeked", "ended", "durationchange", "loadedmetadata", "timeupdate", "volumechange"];
        names.forEach((n) => t.addEventListener(n, cb));
        return () => names.forEach((n) => t.removeEventListener(n, cb));
      },
    };
  }
  const lastFrame = () => Math.max(Math.round(((durationMs ?? 0) / 1000) * FPS) - 1, 0);
  return {
    currentMs: () => (t.getCurrentFrame() / FPS) * 1000,
    durationMs: () => durationMs ?? 0,
    seekTo: (ms: number) => t.seekTo(clamp(Math.round((ms / 1000) * FPS), 0, durationMs ? lastFrame() : Infinity)),
    seekBy(sec: number) {
      this.seekTo(this.currentMs() + sec * 1000);
    },
    isPlaying: () => t.isPlaying(),
    play: () => t.play(),
    pause: () => t.pause(),
    getVolume: () => (t.isMuted() ? 0 : t.getVolume()),
    setVolume: (v: number) => {
      t.setVolume(v);
      if (v > 0) t.unmute();
      else t.mute();
    },
    applyVolume: (v: number) => {
      t.setVolume(v);
      if (v <= 0) t.mute();
    },
    listen: (cb: () => void) => {
      const names = ["play", "pause", "seeked", "ended", "frameupdate", "volumechange", "mutechange"] as const;
      names.forEach((n) => t.addEventListener(n, cb));
      return () => names.forEach((n) => t.removeEventListener(n, cb));
    },
  };
}

export type MediaControl = NonNullable<ReturnType<typeof mediaControl>>;
