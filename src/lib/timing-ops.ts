// The timing editor's edits (src/components/songs/timing-editor.tsx), as pure functions: words in, words out.
// Words are in song order and a line's words are next to each other. No function changes the array it's given.

export type TimedWord = { lineIndex: number; wordIndex: number; text: string; startMs: number; endMs: number; guessed: boolean };
export type DragMode = "move" | "start" | "end";

/** The shortest a word can be, in ms. */
export const MIN_WORD = 40;
/** Ms of real time people tap late, taken off each tap (and each L press). */
export const TAP_LAG = 80;
/** The gap kept between lines when one pushes another, in ms. */
export const LINE_GAP = 20;

/** Where a tap at `currentMs` of playback lands: a little earlier for reaction time (scaled by the playback speed). */
export function tapTime(currentMs: number, rate: number) {
  return Math.round(currentMs - TAP_LAG * rate);
}

/** The indexes of a line's words. */
export function linePositions(words: TimedWord[], line: number) {
  return words.map((w, i) => (w.lineIndex === line ? i : -1)).filter((i) => i >= 0);
}

/** The lines, in song order. */
export function lineOrder(words: TimedWord[]) {
  return [...new Set(words.map((w) => w.lineIndex))];
}

/** Where word `i` can go: after the previous word's end, before the next word's start (or the song's ends). */
export function wordBounds(words: TimedWord[], i: number, lengthMs: number) {
  return { prevEnd: i > 0 ? words[i - 1].endMs : 0, nextStart: i < words.length - 1 ? words[i + 1].startMs : lengthMs };
}

/** Move the words of `d` (a copy, changed in place) at `indexes` by `by` ms; with `check`, they stop being guesses. */
function shiftWords(d: TimedWord[], indexes: Iterable<number>, by: number, check: boolean) {
  for (const i of indexes) d[i] = { ...d[i], startMs: d[i].startMs + by, endMs: d[i].endMs + by, ...(check ? { guessed: false } : {}) };
}

/**
 * Move a whole line by `delta` ms; with `withFollowing`, every line after it too. A line it runs into is pushed along
 * (later lines later, earlier lines earlier), so lines never overlap and a line can be moved past where its neighbours
 * were. The moved line's words stop being guesses.
 */
export function shiftLines(base: TimedWord[], line: number, delta: number, withFollowing: boolean, lengthMs: number) {
  const order = lineOrder(base);
  const span = new Map<number, [number, number]>(); // line -> [first, last] index
  base.forEach((w, k) => {
    const r = span.get(w.lineIndex);
    span.set(w.lineIndex, r ? [r[0], k] : [k, k]);
  });
  const k = order.indexOf(line);
  if (k < 0) return base;
  const moved = withFollowing ? order.slice(k) : [line];
  const first = base[span.get(moved[0])![0]];
  const last = base[span.get(moved[moved.length - 1])![1]];
  const shift = Math.round(Math.min(Math.max(delta, -first.startMs), lengthMs - last.endMs));
  const d = [...base];
  const move = (l: number, by: number, mark: boolean) => {
    const [a, b] = span.get(l)!;
    shiftWords(
      d,
      Array.from({ length: b - a + 1 }, (_, j) => a + j),
      by,
      mark,
    );
  };
  for (const m of moved) move(m, shift, m === line);
  // Later lines this one now runs into: pushed later.
  for (let j = k + 1; j < order.length; j++) {
    const prevEnd = d[span.get(order[j - 1])![1]].endMs;
    const start = d[span.get(order[j])![0]].startMs;
    if (start >= prevEnd + LINE_GAP) break;
    move(order[j], Math.min(prevEnd + LINE_GAP - start, lengthMs - d[span.get(order[j])![1]].endMs), false);
  }
  // Earlier lines it now runs into: pushed earlier (not before 0).
  for (let j = k - 1; j >= 0; j--) {
    const nextStart = d[span.get(order[j + 1])![0]].startMs;
    const end = d[span.get(order[j])![1]].endMs;
    if (end <= nextStart - LINE_GAP) break;
    move(order[j], -Math.min(end - (nextStart - LINE_GAP), d[span.get(order[j])![0]].startMs), false);
  }
  return d;
}

/**
 * Move a line next to a neighbour: 100 ms after the previous line (-1; with `follow`, later lines come along) or 100 ms
 * before the next one (1). Null when there's nothing to do (no such line, or no next line).
 */
export function snapLine(words: TimedWord[], line: number, side: -1 | 1, follow: boolean, lengthMs: number): TimedWord[] | null {
  const pos = linePositions(words, line);
  if (!pos.length) return null;
  const first = pos[0];
  const last = pos[pos.length - 1];
  if (side === -1) {
    const target = first > 0 ? words[first - 1].endMs + 100 : 0;
    return shiftLines(words, line, target - words[first].startMs, follow, lengthMs);
  }
  if (last < words.length - 1) return shiftLines(words, line, words[last + 1].startMs - 100 - words[last].endMs, false, lengthMs);
  return null;
}

/**
 * Place a line so it starts at `atMs` (key L, already corrected with `tapTime`), and say which line comes next so the
 * editor can select it. Null when the line has no words.
 */
export function placeLine(words: TimedWord[], line: number, atMs: number, follow: boolean, lengthMs: number) {
  const first = words.find((w) => w.lineIndex === line);
  if (!first) return null;
  const at = Math.max(atMs, 0);
  const order = lineOrder(words);
  const next = order[order.indexOf(line) + 1] as number | undefined;
  return { words: shiftLines(words, line, at - first.startMs, follow, lengthMs), nextLine: next };
}

/**
 * Change a whole line: "move" shifts every word; "start" / "end" stretch or squeeze the line from that end, scaling the
 * words' times and gaps. It stays between the previous line's last word and the next line's first.
 */
export function lineDrag(base: TimedWord[], line: number, mode: DragMode, dms: number, lengthMs: number) {
  const pos = linePositions(base, line);
  if (!pos.length) return base;
  const first = pos[0];
  const last = pos[pos.length - 1];
  const s0 = base[first].startMs;
  const e0 = base[last].endMs;
  const prevEnd = first > 0 ? base[first - 1].endMs : 0;
  const nextStart = last < base.length - 1 ? base[last + 1].startMs : lengthMs;
  const minLength = MIN_WORD * pos.length;
  const d = [...base];
  if (mode === "move") {
    const shift = Math.round(Math.min(Math.max(dms, prevEnd - s0), nextStart - e0));
    shiftWords(d, pos, shift, true);
    return d;
  }
  const s1 = mode === "start" ? Math.min(Math.max(s0 + dms, prevEnd), e0 - minLength) : s0;
  const e1 = mode === "end" ? Math.max(Math.min(e0 + dms, nextStart), s0 + minLength) : e0;
  const scale = (e1 - s1) / Math.max(e0 - s0, 1);
  const at = (ms: number) => Math.round(s1 + (ms - s0) * scale);
  for (const k of pos) d[k] = { ...base[k], startMs: at(base[k].startMs), endMs: Math.max(at(base[k].endMs), at(base[k].startMs) + 10), guessed: false };
  return d;
}

/**
 * Drag word `i`: "move" keeps its length; with `ripple` (Shift) the rest of its line moves along. Edges keep MIN_WORD and
 * stop at the neighbouring word; with `ripple` they push into it instead, squeezing it down to MIN_WORD.
 */
export function dragWord(base: TimedWord[], i: number, mode: DragMode, dms: number, ripple: boolean, lengthMs: number) {
  const d = [...base];
  const w = base[i];
  const { prevEnd, nextStart } = wordBounds(base, i, lengthMs);
  if (mode === "move" && ripple) {
    const rest = base.map((x, k) => (k >= i && x.lineIndex === w.lineIndex ? k : -1)).filter((k) => k >= 0);
    const lastK = rest[rest.length - 1];
    const after = lastK < base.length - 1 ? base[lastK + 1].startMs : lengthMs;
    const shift = Math.min(Math.max(dms, prevEnd - w.startMs), after - base[lastK].endMs);
    shiftWords(d, rest, shift, true);
  } else if (mode === "move") {
    const length = w.endMs - w.startMs;
    const s = Math.min(Math.max(w.startMs + dms, prevEnd), nextStart - length);
    d[i] = { ...w, startMs: Math.round(s), endMs: Math.round(s + length), guessed: false };
  } else if (mode === "start") {
    // With `ripple` (Shift) the word before is squeezed to make room (down to MIN_WORD), for words packed together.
    const prev = i > 0 ? base[i - 1] : null;
    const floor = ripple && prev ? prev.startMs + MIN_WORD : prevEnd;
    const start = Math.round(Math.min(Math.max(w.startMs + dms, floor), w.endMs - MIN_WORD));
    d[i] = { ...w, startMs: start, guessed: false };
    if (prev && prev.endMs > start) d[i - 1] = { ...prev, endMs: start };
  } else {
    const next = i < base.length - 1 ? base[i + 1] : null;
    const ceiling = ripple && next ? next.endMs - MIN_WORD : nextStart;
    const end = Math.round(Math.min(Math.max(w.endMs + dms, w.startMs + MIN_WORD), ceiling));
    d[i] = { ...w, endMs: end, guessed: false };
    if (next && next.startMs < end) d[i + 1] = { ...next, startMs: end };
  }
  return d;
}

// ---------- Tap along ----------
// Tap Space as each word of the line starts (`tapWord` with the word's place in the line), then once more where the
// last word ends (`tapLastEnd`); `endTap` tidies up, also when tapping stops early.

/**
 * Word `next` of the line starts at `atMs`. It keeps its length; the word tapped before it ends 20 ms before. The word
 * before the line (the previous line's last) must start earlier: it's shortened to make room, and the tap can't land
 * before it has MIN_WORD.
 */
export function tapWord(words: TimedWord[], line: number, next: number, atMs: number) {
  const positions = linePositions(words, line);
  if (next >= positions.length) return words;
  const d = [...words];
  const i = positions[next];
  const before = i > 0 ? d[i - 1] : null;
  const start = Math.max(atMs, before ? before.startMs + MIN_WORD + 20 : 0);
  if (before && before.endMs > start - 20 && (next === 0 || before.lineIndex !== line)) {
    d[i - 1] = { ...before, endMs: Math.max(before.startMs + MIN_WORD, start - 20) };
  }
  const length = d[i].endMs - d[i].startMs;
  d[i] = { ...d[i], startMs: start, endMs: start + length, guessed: false };
  if (next > 0) {
    const p = positions[next - 1];
    d[p] = { ...d[p], endMs: Math.max(d[p].startMs + MIN_WORD, start - 20) };
  }
  return d;
}

/** The extra tap after the last word: where it ends (at least MIN_WORD long). */
export function tapLastEnd(words: TimedWord[], line: number, atMs: number) {
  const positions = linePositions(words, line);
  if (!positions.length) return words;
  const d = [...words];
  const p = positions[positions.length - 1];
  d[p] = { ...d[p], endMs: Math.max(d[p].startMs + MIN_WORD, atMs) };
  return d;
}

/**
 * Stop tapping: words not tapped keep their length and are pushed after the last tapped one, in order, and the line
 * doesn't run into the next line (its words are squeezed to fit before it if needed).
 */
export function endTap(words: TimedWord[], line: number, lengthMs: number) {
  const positions = linePositions(words, line);
  if (!positions.length) return words;
  const d = [...words];
  for (let k = 1; k < positions.length; k++) {
    const prev = d[positions[k - 1]];
    const cur = d[positions[k]];
    if (cur.startMs < prev.endMs) {
      const length = cur.endMs - cur.startMs;
      d[positions[k]] = { ...cur, startMs: prev.endMs, endMs: prev.endMs + length };
    }
  }
  const lastPos = positions[positions.length - 1];
  const limit = lastPos < d.length - 1 ? d[lastPos + 1].startMs : lengthMs;
  for (let k = positions.length - 1; k >= 0; k--) {
    const i = positions[k];
    const cap = k === positions.length - 1 ? limit : d[positions[k + 1]].startMs;
    if (d[i].endMs > cap) d[i] = { ...d[i], endMs: Math.max(cap, d[i].startMs + MIN_WORD) };
    if (d[i].endMs > cap) d[i] = { ...d[i], startMs: cap - MIN_WORD, endMs: cap };
  }
  return d;
}
