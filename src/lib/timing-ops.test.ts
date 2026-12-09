import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { dragWord, endTap, lineDrag, MIN_WORD, placeLine, shiftLines, snapLine, tapLastEnd, tapTime, tapWord, type TimedWord } from "@/lib/timing-ops";

const LENGTH = 10_000;

/** A song from its lines' word times; every word starts as a guess. */
function song(...lines: [number, number][][]): TimedWord[] {
  return lines.flatMap((ws, l) => ws.map(([startMs, endMs], k) => ({ lineIndex: l, wordIndex: k, text: `w${l}.${k}`, startMs, endMs, guessed: true })));
}
/** A line's word times, to compare. */
const times = (words: TimedWord[], line: number) => words.filter((w) => w.lineIndex === line).map((w) => [w.startMs, w.endMs]);

// Line 0 ends at 1.5 s, line 1 runs 3.0–3.5 s, line 2 starts at 5.0 s.
const base = song(
  [
    [1000, 1200],
    [1300, 1500],
  ],
  [
    [3000, 3200],
    [3300, 3500],
  ],
  [[5000, 5200]],
);
const frozen = structuredClone(base);

describe("moving a line", () => {
  test("drag moves every word and marks them checked, other lines stay", () => {
    const out = lineDrag(base, 1, "move", 500, LENGTH);
    assert.deepEqual(times(out, 1), [
      [3500, 3700],
      [3800, 4000],
    ]);
    assert.ok(out.filter((w) => w.lineIndex === 1).every((w) => !w.guessed));
    assert.deepEqual(times(out, 0), times(base, 0));
    assert.deepEqual(times(out, 2), times(base, 2));
  });

  test("drag stops at the previous line's end and the next line's start", () => {
    assert.deepEqual(times(lineDrag(base, 1, "move", -5000, LENGTH), 1), [
      [1500, 1700],
      [1800, 2000],
    ]);
    assert.deepEqual(times(lineDrag(base, 1, "move", 5000, LENGTH), 1), [
      [4500, 4700],
      [4800, 5000],
    ]);
  });

  test("nothing it's given is changed", () => {
    lineDrag(base, 1, "move", 500, LENGTH);
    shiftLines(base, 1, 1600, true, LENGTH);
    dragWord(base, 2, "move", 100, true, LENGTH);
    endTap(tapWord(base, 1, 0, 4900), 1, LENGTH);
    assert.deepEqual(base, frozen);
  });
});

describe("stretching a line", () => {
  test("from the start edge: words and gaps scale, the end stays", () => {
    assert.deepEqual(times(lineDrag(base, 1, "start", -1000, LENGTH), 1), [
      [2000, 2600],
      [2900, 3500],
    ]);
  });

  test("from the end edge: words and gaps scale, the start stays", () => {
    assert.deepEqual(times(lineDrag(base, 1, "end", 1000, LENGTH), 1), [
      [3000, 3600],
      [3900, 4500],
    ]);
  });

  test("not past the neighbours", () => {
    assert.equal(lineDrag(base, 1, "start", -9000, LENGTH)[2].startMs, 1500);
    assert.equal(lineDrag(base, 1, "end", 9000, LENGTH)[3].endMs, 5000);
  });

  test("squeezed, the line keeps MIN_WORD per word", () => {
    const fromEnd = times(lineDrag(base, 1, "end", -1000, LENGTH), 1);
    assert.equal(fromEnd[1][1] - fromEnd[0][0], 2 * MIN_WORD);
    const fromStart = times(lineDrag(base, 1, "start", 1000, LENGTH), 1);
    assert.equal(fromStart[1][1] - fromStart[0][0], 2 * MIN_WORD);
  });
});

describe("shiftLines", () => {
  test("Bring later lines along: every later line moves by the same amount", () => {
    const out = shiftLines(base, 1, 1000, true, LENGTH);
    assert.deepEqual(times(out, 1), [
      [4000, 4200],
      [4300, 4500],
    ]);
    assert.deepEqual(times(out, 2), [[6000, 6200]]);
    assert.deepEqual(times(out, 0), times(base, 0));
    // Only the moved line counts as checked.
    assert.equal(out[4].guessed, true);
  });

  test("without it, a line with room stays where it is", () => {
    assert.deepEqual(times(shiftLines(base, 1, 1000, false, LENGTH), 2), [[5000, 5200]]);
  });

  test("a moved line pushes the next one along, 20 ms after it", () => {
    const out = shiftLines(base, 1, 1600, false, LENGTH);
    assert.deepEqual(times(out, 1), [
      [4600, 4800],
      [4900, 5100],
    ]);
    assert.deepEqual(times(out, 2), [[5120, 5320]]);
    assert.equal(out[4].guessed, true);
  });

  test("and pushes the previous one earlier", () => {
    const out = shiftLines(base, 1, -1600, false, LENGTH);
    assert.deepEqual(times(out, 1), [
      [1400, 1600],
      [1700, 1900],
    ]);
    assert.deepEqual(times(out, 0), [
      [880, 1080],
      [1180, 1380],
    ]);
  });

  test("stays inside the song", () => {
    assert.deepEqual(times(shiftLines(base, 2, 99_000, false, LENGTH), 2), [[9800, 10_000]]);
    assert.deepEqual(times(shiftLines(base, 0, -99_000, false, LENGTH), 0), [
      [0, 200],
      [300, 500],
    ]);
  });
});

describe("snapLine (Ctrl + ← / →)", () => {
  test("next to the previous line: 100 ms after its end", () => {
    assert.deepEqual(times(snapLine(base, 1, -1, false, LENGTH)!, 1), [
      [1600, 1800],
      [1900, 2100],
    ]);
  });

  test("next to the previous line brings later lines along when asked", () => {
    assert.deepEqual(times(snapLine(base, 1, -1, true, LENGTH)!, 2), [[3600, 3800]]);
  });

  test("next to the following line: 100 ms before its start", () => {
    assert.deepEqual(times(snapLine(base, 1, 1, false, LENGTH)!, 1), [
      [4400, 4600],
      [4700, 4900],
    ]);
  });

  test("the first line goes to 0; the last line has no following line", () => {
    assert.equal(snapLine(base, 0, -1, false, LENGTH)![0].startMs, 0);
    assert.equal(snapLine(base, 2, 1, false, LENGTH), null);
    assert.equal(snapLine(base, 7, -1, false, LENGTH), null);
  });
});

describe("placeLine (key L)", () => {
  test("starts the line at the playhead, less the tap lag, and names the next line", () => {
    const placed = placeLine(base, 1, tapTime(2080, 1), false, LENGTH)!;
    assert.deepEqual(times(placed.words, 1), [
      [2000, 2200],
      [2300, 2500],
    ]);
    assert.equal(placed.nextLine, 2);
  });

  test("the last line has no next line; a time before 0 is 0", () => {
    assert.equal(placeLine(base, 2, 6000, false, LENGTH)!.nextLine, undefined);
    assert.deepEqual(times(placeLine(base, 0, -50, false, LENGTH)!.words, 0), [
      [0, 200],
      [300, 500],
    ]);
    assert.equal(placeLine(base, 7, 1000, false, LENGTH), null);
  });
});

describe("tap along", () => {
  test("the tap lag is 80 ms of song time, less when played slower", () => {
    assert.equal(tapTime(3080, 1), 3000);
    assert.equal(tapTime(3080, 0.5), 3040);
  });

  test("each tap starts a word; the word before ends 20 ms earlier; the extra tap ends the last word", () => {
    let d = tapWord(base, 1, 0, 2800);
    d = tapWord(d, 1, 1, 3100);
    d = tapLastEnd(d, 1, 3600);
    d = endTap(d, 1, LENGTH);
    assert.deepEqual(times(d, 1), [
      [2800, 3080],
      [3100, 3600],
    ]);
    assert.ok(d.filter((w) => w.lineIndex === 1).every((w) => !w.guessed));
  });

  test("a first tap inside the previous line's last word shortens it", () => {
    const d = tapWord(base, 1, 0, 1400);
    assert.deepEqual(d[1], { ...base[1], endMs: 1380 });
    assert.deepEqual([d[2].startMs, d[2].endMs], [1400, 1600]);
  });

  test("a tap can't land before the previous word has its minimum length", () => {
    const d = tapWord(base, 1, 0, 1000);
    assert.equal(d[2].startMs, 1300 + MIN_WORD + 20);
    assert.equal(d[1].endMs, 1300 + MIN_WORD);
  });

  test("stopping early: untapped words follow in order and the line ends before the next line", () => {
    const d = endTap(tapWord(base, 1, 0, 4900), 1, LENGTH);
    assert.deepEqual(times(d, 1), [
      [4900, 4960],
      [4960, 5000],
    ]);
    assert.ok(d[3].endMs <= d[4].startMs);
  });

  test("the last word lasts at least MIN_WORD, however early the extra tap", () => {
    assert.equal(tapLastEnd(base, 1, 3310)[3].endMs, 3300 + MIN_WORD);
  });
});

describe("dragging a word", () => {
  test("move keeps its length and stays between its neighbours", () => {
    assert.deepEqual([dragWord(base, 2, "move", 50, false, LENGTH)[2].startMs, dragWord(base, 2, "move", 50, false, LENGTH)[2].endMs], [3050, 3250]);
    const d = dragWord(base, 2, "move", -5000, false, LENGTH);
    assert.deepEqual([d[2].startMs, d[2].endMs], [1500, 1700]);
  });

  test("Shift moves the rest of the line along", () => {
    assert.deepEqual(times(dragWord(base, 2, "move", 400, true, LENGTH), 1), [
      [3400, 3600],
      [3700, 3900],
    ]);
  });

  test("edges keep MIN_WORD", () => {
    assert.equal(dragWord(base, 2, "start", 1000, false, LENGTH)[2].startMs, 3200 - MIN_WORD);
    assert.equal(dragWord(base, 2, "end", -1000, false, LENGTH)[2].endMs, 3000 + MIN_WORD);
    assert.equal(dragWord(base, 2, "end", 1000, false, LENGTH)[2].endMs, 3300);
  });

  test("Shift on an edge squeezes the neighbouring word to make room", () => {
    const later = dragWord(base, 2, "end", 150, true, LENGTH);
    assert.deepEqual(times(later, 1), [
      [3000, 3350],
      [3350, 3500],
    ]);
    // No further than leaving the neighbour MIN_WORD.
    assert.deepEqual(times(dragWord(base, 2, "end", 5000, true, LENGTH), 1), [
      [3000, 3500 - MIN_WORD],
      [3500 - MIN_WORD, 3500],
    ]);
    const earlier = dragWord(base, 3, "start", -200, true, LENGTH);
    assert.deepEqual(times(earlier, 1), [
      [3000, 3100],
      [3100, 3500],
    ]);
    assert.deepEqual(times(dragWord(base, 3, "start", -5000, true, LENGTH), 1), [
      [3000, 3000 + MIN_WORD],
      [3000 + MIN_WORD, 3500],
    ]);
    // Across a line break too: the first word of line 1 squeezes the last of line 0.
    assert.deepEqual(times(dragWord(base, 2, "start", -1700, true, LENGTH), 0)[1], [1300, 1300 + MIN_WORD]);
  });
});
