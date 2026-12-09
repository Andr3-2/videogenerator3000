import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { alignEnvelopes, bestFit, fft, MIN_MATCHED, onsetEnvelope, pieceFromOffset } from "./audio-align";

const RATE = 8000;

/** A seeded random number generator, so the test sounds are the same every run. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/** "Music": notes starting at irregular times, each a decaying tone at its own pitch and loudness. */
function music(seconds: number, seed: number) {
  const r = rng(seed);
  const out = new Float32Array(seconds * RATE);
  for (let t = 0; t < seconds; ) {
    const start = Math.floor(t * RATE);
    const freq = 110 * 2 ** (r() * 4);
    const amp = 0.2 + r() * 0.8;
    const len = Math.floor(RATE * (0.1 + r() * 0.4));
    for (let i = 0; i < len && start + i < out.length; i++) out[start + i] += amp * Math.exp(-i / (len / 4)) * Math.sin((2 * Math.PI * freq * i) / RATE);
    t += 0.08 + r() * 0.35;
  }
  return out;
}

function noise(length: number, level: number, seed: number) {
  const r = rng(seed);
  return Float32Array.from({ length }, () => (r() * 2 - 1) * level);
}

describe("lining a video up with a song by its sound", () => {
  test("the FFT and its inverse give the signal back", () => {
    const re = Float64Array.from([1, 2, 3, 4, 0, -1, 0.5, 2]);
    const im = new Float64Array(8);
    const copy = re.slice();
    fft(re, im);
    fft(re, im, true);
    re.forEach((v, i) => assert.ok(Math.abs(v / 8 - copy[i]) < 1e-9));
  });

  test("a stretch is found where it is in the song", () => {
    const song = onsetEnvelope(music(40, 1), RATE);
    const part = song.slice(1234, 1234 + 800);
    const fit = bestFit(song, part)!;
    assert.ok(Math.abs(fit.at - 1234) < 0.5, `at ${fit.at}`);
    assert.ok(fit.score > 0.99);
  });

  test("a video whose sound is the song (quieter, with noise and 3 s of something else first) lines up to within 20 ms", () => {
    const songAudio = music(60, 2);
    // The video: 3 s of crowd noise, then the song from 12.34 s for 40 s, quieter and noisy.
    const from = Math.round(12.34 * RATE);
    const video = new Float32Array(43 * RATE);
    video.set(noise(3 * RATE, 0.3, 9));
    const clip = songAudio.subarray(from, from + 40 * RATE);
    const hiss = noise(clip.length, 0.05, 7);
    for (let i = 0; i < clip.length; i++) video[3 * RATE + i] = clip[i] * 0.5 + hiss[i];
    const result = alignEnvelopes(onsetEnvelope(songAudio, RATE), onsetEnvelope(video, RATE))!;
    // The video's 0:00 is 3 s before the song's 12.34 s: 9.34 s into the song.
    assert.ok(Math.abs(result.offsetMs - 9340) <= 20, `offset ${result.offsetMs}`);
    assert.ok(result.matched >= 0.6, `matched ${result.matched}`);
    assert.deepEqual(pieceFromOffset(result.offsetMs, 60_000, 43_000), { atMs: result.offsetMs, footageMs: 0, lengthMs: 43_000 });
  });

  test("a video with other music doesn't match", () => {
    const result = alignEnvelopes(onsetEnvelope(music(60, 3), RATE), onsetEnvelope(music(30, 4), RATE))!;
    assert.ok(result.matched < MIN_MATCHED, `matched ${result.matched}`);
  });

  test("silence: nothing to compare", () => {
    assert.equal(alignEnvelopes(onsetEnvelope(music(30, 5), RATE), onsetEnvelope(new Float32Array(20 * RATE), RATE)), null);
  });

  test("the footage piece covers where the video and the song overlap", () => {
    assert.deepEqual(pieceFromOffset(-5_000, 60_000, 30_000), { atMs: 0, footageMs: 5_000, lengthMs: 25_000 });
    assert.deepEqual(pieceFromOffset(50_000, 60_000, 30_000), { atMs: 50_000, footageMs: 0, lengthMs: 10_000 });
    assert.equal(pieceFromOffset(59_800, 60_000, 30_000), null);
  });
});
