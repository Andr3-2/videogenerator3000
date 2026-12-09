import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { coverage, karaokeAt, linesIn, lyricLines, type TimedWord } from "./karaoke";

const w = (lineIndex: number, wordIndex: number, text: string, startMs: number, endMs: number): TimedWord => ({ lineIndex, wordIndex, text, startMs, endMs });
// Line 0: 1.0–2.0 s, line 1: 5.0–6.5 s, line 2: 10–11 s. Given out of order on purpose.
const words = [w(1, 1, "two", 5800, 6500), w(0, 0, "hello", 1000, 1500), w(1, 0, "line", 5000, 5600), w(0, 1, "there", 1500, 2000), w(2, 0, "end", 10_000, 11_000)];
const lines = lyricLines(words);

describe("karaoke", () => {
  test("words into lines, in order", () => {
    assert.deepEqual(
      lines.map((l) => [l.lineIndex, l.startMs, l.endMs, l.text]),
      [
        [0, 1000, 2000, "hello there"],
        [1, 5000, 6500, "line two"],
        [2, 10_000, 11_000, "end"],
      ],
    );
  });

  test("the line and word sung now", () => {
    const at = karaokeAt(lines, 1600)!;
    assert.equal(at.line.text, "hello there");
    assert.equal(at.line.words[at.word].text, "there");
    assert.equal(at.next?.text, "line two");
    assert.equal(at.singing, true);
  });

  test("before singing: the first line, waiting; between lines: the last one until just before the next", () => {
    assert.equal(karaokeAt(lines, 0)!.line.text, "hello there");
    assert.equal(karaokeAt(lines, 0)!.singing, false);
    assert.equal(karaokeAt(lines, 3000)!.line.text, "hello there");
    assert.equal(karaokeAt(lines, 3000)!.word, -1);
    assert.equal(karaokeAt(lines, 4700)!.line.text, "line two");
    assert.equal(karaokeAt(lines, 20_000)!.next, null);
    assert.equal(karaokeAt([], 0), null);
  });

  test("a short word stays lit a moment after it ends", () => {
    const at = karaokeAt(lines, 2100)!;
    assert.equal(at.line.words[at.word].text, "there");
  });

  test("lines inside a selected stretch: whole, cut off, or outside", () => {
    assert.equal(coverage({ startMs: 1000, endMs: 2000 }, 500, 2500), "in");
    assert.equal(coverage({ startMs: 1000, endMs: 2000 }, 1500, 2500), "partial");
    assert.equal(coverage({ startMs: 1000, endMs: 2000 }, 2000, 2500), "out");
    assert.deepEqual(
      linesIn(lines, 1500, 7000).map((x) => [x.line.text, x.coverage]),
      [
        ["hello there", "partial"],
        ["line two", "in"],
      ],
    );
  });
});
