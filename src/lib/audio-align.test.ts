import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { bestFit, FRAMES_PER_SECOND, fft, findSegments, onsetEnvelope, piecesFromSegments, refineOffset } from "./audio-align";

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

/**
 * The song as a camera hears it across a room: an echo (a 120 ms decaying tail), quieter, with hiss. Echo and hiss are
 * what make a filmed performance harder than the official video's soundtrack.
 */
function filmed(clip: Float32Array, seed: number) {
  const r = rng(seed);
  const tail = Array.from({ length: 12 }, (_, k) => ({ at: Math.round((k + 1) * 0.01 * RATE), gain: 0.5 * Math.exp(-k / 4) * (0.5 + r()) }));
  const out = new Float32Array(clip.length);
  for (let i = 0; i < clip.length; i++) {
    let v = clip[i];
    for (const t of tail) if (i >= t.at) v += clip[i - t.at] * t.gain;
    out[i] = v * 0.4;
  }
  const hiss = noise(clip.length, 0.06, seed + 1);
  for (let i = 0; i < out.length; i++) out[i] += hiss[i];
  return out;
}

/** Pieces of sound one after another. */
function join(...parts: Float32Array[]) {
  const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

const sec = (s: number) => Math.round(s * RATE);
const segMs = (f: number) => (f / FRAMES_PER_SECOND) * 1000;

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

  test("filmed: talking before and after is left out, and the song's start and end are found to within half a second", () => {
    const songAudio = music(90, 2);
    // 5 s of talking, the song from 12.34 s for 40 s (filmed across a room), then 8 s of talking again.
    const video = join(music(5, 20), filmed(songAudio.subarray(sec(12.34), sec(52.34)), 3), music(8, 21));
    const found = findSegments(onsetEnvelope(songAudio, RATE), onsetEnvelope(video, RATE))!;
    assert.equal(found.segments.length, 1, JSON.stringify(found.segments));
    const [g] = found.segments;
    assert.ok(Math.abs(segMs(g.start) - 5000) <= 500, `start ${segMs(g.start)}`);
    assert.ok(Math.abs(segMs(g.end) - 45000) <= 500, `end ${segMs(g.end)}`);
    // The video's 5 s is the song's 12.34 s: 7.34 s later, to within 10 ms from the envelopes alone…
    assert.ok(Math.abs(segMs(g.offset) - 7340) <= 10, `offset ${segMs(g.offset)}`);
    // …and to well under a millisecond from the raw sound.
    const fine = refineOffset(songAudio, video, RATE, (g.offset * RATE) / FRAMES_PER_SECOND, sec(20));
    assert.ok(Math.abs((fine / RATE) * 1000 - 7340) < 0.5, `refined ${(fine / RATE) * 1000}`);
  });

  test("two takes in one video make two pieces, each in its place", () => {
    const songAudio = music(120, 5);
    const video = join(filmed(songAudio.subarray(sec(20), sec(40)), 6), music(4, 22), filmed(songAudio.subarray(sec(70), sec(95)), 7));
    const found = findSegments(onsetEnvelope(songAudio, RATE), onsetEnvelope(video, RATE))!;
    assert.equal(found.segments.length, 2, JSON.stringify(found.segments));
    const pieces = piecesFromSegments(
      found.segments.map((g) => ({ startMs: segMs(g.start), endMs: segMs(g.end), offsetMs: segMs(g.offset) })),
      120_000,
      video.length / (RATE / 1000),
    );
    assert.equal(pieces.length, 2);
    assert.ok(Math.abs(pieces[0].atMs - 20_000) <= 600 && Math.abs(pieces[0].footageMs) <= 600, JSON.stringify(pieces[0]));
    assert.ok(Math.abs(pieces[1].atMs - pieces[1].footageMs - (70_000 - 24_000)) <= 20, JSON.stringify(pieces[1]));
  });

  test("a live band drifting out of time is split into pieces that each keep time", () => {
    const songAudio = music(100, 8);
    // Played 0.3% slower: by the end of 60 s the band is 180 ms behind the recording.
    const slow = Float32Array.from({ length: sec(60) }, (_, i) => songAudio[Math.floor(sec(10) + i / 1.003)]);
    const found = findSegments(onsetEnvelope(songAudio, RATE), onsetEnvelope(filmed(slow, 9), RATE))!;
    assert.ok(found.segments.length >= 3, `${found.segments.length} pieces`);
    for (const g of found.segments) {
      // At the piece's middle, the video is at (10 s + t / 1.003) of the song.
      const t = segMs((g.start + g.end) / 2);
      const truth = 10_000 + t / 1.003 - t;
      assert.ok(Math.abs(segMs(g.offset) - truth) <= 40, `piece at ${t}: offset ${segMs(g.offset)} vs ${truth}`);
    }
  });

  test("a video with other music doesn't match", () => {
    const found = findSegments(onsetEnvelope(music(60, 3), RATE), onsetEnvelope(music(30, 4), RATE))!;
    assert.equal(found.segments.reduce((n, g) => n + g.end - g.start, 0) < 5 * FRAMES_PER_SECOND, true, JSON.stringify(found.segments));
  });

  test("silence: nothing to compare", () => {
    assert.equal(findSegments(onsetEnvelope(music(30, 5), RATE), onsetEnvelope(new Float32Array(20 * RATE), RATE)), null);
  });

  test("pieces are cut to the song and the footage, in song order, never overlapping", () => {
    assert.deepEqual(piecesFromSegments([{ startMs: 0, endMs: 30_000, offsetMs: -5_000 }], 60_000, 30_000), [{ atMs: 0, footageMs: 5_000, lengthMs: 25_000 }]);
    assert.deepEqual(piecesFromSegments([{ startMs: 0, endMs: 30_000, offsetMs: 50_000 }], 60_000, 30_000), [{ atMs: 50_000, footageMs: 0, lengthMs: 10_000 }]);
    assert.deepEqual(
      piecesFromSegments(
        [
          { startMs: 20_000, endMs: 30_000, offsetMs: 0 },
          { startMs: 0, endMs: 10_000, offsetMs: 0.4 },
        ],
        60_000,
        30_000,
      ),
      [
        { atMs: 0, footageMs: 0, lengthMs: 10_000 },
        { atMs: 20_000, footageMs: 20_000, lengthMs: 10_000 },
      ],
    );
  });
});
