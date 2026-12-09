import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { FPS, mediaControl, type RemotionLike } from "./media-target";

/** A stand-in for Remotion's player that records what was asked of it. */
function fakePlayer(frame = 0) {
  const state = { frame, playing: false, volume: 1, muted: false, listeners: new Map<string, Set<() => void>>() };
  const player: RemotionLike = {
    getCurrentFrame: () => state.frame,
    seekTo: (f) => {
      state.frame = f;
      state.listeners.get("seeked")?.forEach((cb) => cb());
    },
    isPlaying: () => state.playing,
    play: () => void (state.playing = true),
    pause: () => void (state.playing = false),
    getVolume: () => state.volume,
    setVolume: (v) => void (state.volume = v),
    isMuted: () => state.muted,
    mute: () => void (state.muted = true),
    unmute: () => void (state.muted = false),
    addEventListener: (name, cb) => {
      if (!state.listeners.has(name)) state.listeners.set(name, new Set());
      state.listeners.get(name)!.add(cb);
    },
    removeEventListener: (name, cb) => void state.listeners.get(name)?.delete(cb),
  };
  return { player, state };
}

describe("media controls for Remotion's player", () => {
  test("no player: nothing to control", () => {
    assert.equal(mediaControl(null), null);
  });

  test("times are in ms, from frames", () => {
    const { player } = fakePlayer(45);
    const m = mediaControl(player, 10_000)!;
    assert.equal(m.currentMs(), 1500);
    assert.equal(m.durationMs(), 10_000);
  });

  test("skipping 5 s moves 5 s of frames and stays inside the video", () => {
    const { player, state } = fakePlayer(30);
    const m = mediaControl(player, 10_000)!;
    m.seekBy(5);
    assert.equal(state.frame, 6 * FPS);
    m.seekBy(-10);
    assert.equal(state.frame, 0);
    m.seekBy(60);
    assert.equal(state.frame, 10 * FPS - 1); // the last frame
  });

  test("seeking to a time picks the nearest frame", () => {
    const { player, state } = fakePlayer();
    mediaControl(player, 10_000)!.seekTo(2_010);
    assert.equal(state.frame, 60);
  });

  test("volume 0 mutes, anything above unmutes", () => {
    const { player, state } = fakePlayer();
    const m = mediaControl(player, 10_000)!;
    m.setVolume(0);
    assert.equal(state.muted, true);
    assert.equal(m.getVolume(), 0);
    m.setVolume(0.4);
    assert.equal(state.muted, false);
    assert.equal(m.getVolume(), 0.4);
  });

  test("listen hears seeks until stopped", () => {
    const { player } = fakePlayer();
    const m = mediaControl(player, 10_000)!;
    let heard = 0;
    const stop = m.listen(() => heard++);
    m.seekTo(1000);
    stop();
    m.seekTo(2000);
    assert.equal(heard, 1);
  });
});
