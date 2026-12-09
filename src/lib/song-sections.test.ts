import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  detectSections,
  lineSimilarity,
  mergeWithNext,
  moveEdge,
  numberLabels,
  renameSection,
  sectionAt,
  sectionKind,
  sectionsProblem,
  splitAt,
  type SongSection,
} from "./song-sections";

// A song laid out like most: intro, verse, chorus, verse, chorus, instrumental, bridge, chorus, outro.
// Each lyric line lasts 3 s with 0.5 s between lines; each block starts on a downbeat (every 2 s).
const STANZAS = [
  ["walking down the empty road", "nothing left to say", "lights are fading one by one", "I just walk away"],
  ["hold me now hold me tight", "never let me go"],
  ["morning comes without a sound", "coffee getting cold", "every picture on the wall", "a story never told"],
  ["hold me now hold me tight", "never let me go"],
  ["maybe I was wrong", "maybe you were right"],
  ["hold me now hold me tight", "never let me go"],
];
const STARTS = [8_000, 24_000, 32_000, 48_000, 64_000, 72_000]; // a 8 s gap before the bridge: instrumental
const DURATION = 90_000;

function song(withStanzas: boolean) {
  const words: { lineIndex: number; text: string; startMs: number; endMs: number }[] = [];
  let lineIndex = 0;
  STANZAS.forEach((lines, s) => {
    lines.forEach((text, k) => {
      const start = STARTS[s] + k * 3_500;
      const parts = text.split(" ");
      parts.forEach((t, w) => words.push({ lineIndex, text: t, startMs: start + (w * 3000) / parts.length, endMs: start + ((w + 1) * 3000) / parts.length }));
      lineIndex++;
    });
  });
  const lyricsText = STANZAS.map((l) => l.join("\n")).join(withStanzas ? "\n\n" : "\n");
  const downbeatsMs = Array.from({ length: 45 }, (_, i) => i * 2000);
  return { words, lyricsText, downbeatsMs, durationMs: DURATION };
}

const names = (s: SongSection[]) => s.map((x) => x.label);

describe("song sections", () => {
  test("found from stanzas and repeats: intro, verses, choruses, instrumental, bridge, outro", () => {
    const s = detectSections(song(true));
    assert.deepEqual(names(s), ["Intro", "Verse 1", "Chorus 1", "Verse 2", "Chorus 2", "Instrumental", "Bridge", "Chorus 3", "Outro"]);
    assert.equal(s[0].startMs, 0);
    assert.equal(s[1].startMs, 8_000); // on the downbeat at the first word
    assert.equal(s.at(-1)!.endMs, DURATION);
    assert.equal(sectionsProblem(s, DURATION), null);
  });

  test("without stanzas: pauses and repeated lines still split it the same way", () => {
    assert.deepEqual(names(detectSections(song(false))), ["Intro", "Verse 1", "Chorus 1", "Verse 2", "Chorus 2", "Instrumental", "Bridge", "Chorus 3", "Outro"]);
  });

  test("no lyrics: one instrumental section; no length: none", () => {
    assert.deepEqual(detectSections({ words: [], lyricsText: null, downbeatsMs: [], durationMs: 60_000 }), [{ label: "Instrumental", startMs: 0, endMs: 60_000 }]);
    assert.deepEqual(detectSections({ ...song(true), durationMs: null }), []);
  });

  test("similar lines and section kinds", () => {
    assert.equal(lineSimilarity("Hold me now, hold me tight!", "hold me now hold me tight"), 1);
    assert.ok(lineSimilarity("never let me go", "never let me goooo") > 0.75);
    assert.ok(lineSimilarity("maybe I was wrong", "coffee getting cold") < 0.4);
    assert.equal(sectionKind("Refrão 2"), "chorus");
    assert.equal(sectionKind("Pre-chorus"), "pre-chorus");
    assert.equal(sectionKind("Guitar solo"), "instrumental");
    assert.equal(sectionKind("Something"), "other");
    assert.deepEqual(numberLabels(["Verse", "Chorus", "Verse", "Bridge"]), ["Verse 1", "Chorus", "Verse 2", "Bridge"]);
  });

  const three: SongSection[] = [
    { label: "Intro", startMs: 0, endMs: 5_000 },
    { label: "Verse", startMs: 5_000, endMs: 20_000 },
    { label: "Chorus", startMs: 20_000, endMs: 30_000 },
  ];

  test("editing keeps the song covered end to end", () => {
    const moved = moveEdge(three, 1, 6_000);
    assert.deepEqual([moved[0].endMs, moved[1].startMs], [6_000, 6_000]);
    assert.equal(moveEdge(three, 1, 100)[1].startMs, 500); // never under half a second
    const merged = mergeWithNext(three, 1);
    assert.deepEqual(merged[1], { label: "Verse", startMs: 5_000, endMs: 30_000 });
    const split = splitAt(three, 12_000);
    assert.equal(split.length, 4);
    assert.deepEqual([split[1].endMs, split[2].startMs, split[2].label], [12_000, 12_000, "Verse"]);
    assert.equal(splitAt(three, 5_200), three); // too close to an edge
    assert.equal(renameSection(three, 2, "Refrão")[2].label, "Refrão");
    for (const s of [moved, merged, split]) assert.equal(sectionsProblem(s, 30_000), null);
    assert.equal(sectionAt(three, 20_000), 2);
    assert.equal(sectionAt(three, 30_000), 2);
  });

  test("saving checks the sections cover the song", () => {
    assert.match(sectionsProblem([], 1000)!, /at least one/);
    assert.match(sectionsProblem([{ ...three[0], startMs: 10 }, ...three.slice(1)], 30_000)!, /start at 0:00/);
    assert.match(sectionsProblem(three, 40_000)!, /end with the song/);
    assert.match(sectionsProblem([three[0], { ...three[1], startMs: 6_000 }, three[2]], 30_000)!, /without gaps/);
    assert.match(sectionsProblem(renameSection(three, 0, " "), 30_000)!, /name/);
  });
});
