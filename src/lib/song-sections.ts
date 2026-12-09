// A song's sections (intro, verse, chorus, bridge, instrumental, outro): found from what the analysis already knows
// (the timed lyrics, their stanzas and repeats, the downbeats), shown as bands on every timeline of the song, and
// corrected by hand on the song page (saved on the song; until then the detected ones are used).

export type SectionKind = "intro" | "verse" | "pre-chorus" | "chorus" | "bridge" | "instrumental" | "outro" | "other";
export type SongSection = { label: string; startMs: number; endMs: number };

type Word = { lineIndex: number; text: string; startMs: number; endMs: number };
type Line = { lineIndex: number; startMs: number; endMs: number; text: string; stanza: number };
type Block = { lines: Line[]; startMs: number; endMs: number };

const GAP_SPLIT_MS = 2_500; // without stanzas: a pause this long between lines starts a new section
const INSTRUMENTAL_MS = 6_000; // a pause this long between sung lines is a section of its own
const INTRO_MIN_MS = 2_000;
const OUTRO_MIN_MS = 3_000;
const SNAP_BACK_MS = 2_500; // a section starts on the downbeat at most this far before its first word
export const MIN_SECTION_MS = 500;
export const MAX_SECTIONS = 60;
export const MAX_LABEL = 40;

/** What kind of section a label names, for its colour ("Chorus 2", "Refrão" and "Hook" are choruses). */
export function sectionKind(label: string): SectionKind {
  const l = label.toLowerCase();
  if (/pre[\s-]?(chorus|refr)/.test(l)) return "pre-chorus";
  if (/chorus|refr|hook/.test(l)) return "chorus";
  if (/verse|verso|estrofe/.test(l)) return "verse";
  if (/bridge|ponte/.test(l)) return "bridge";
  if (/intro/.test(l)) return "intro";
  if (/outro|ending|final/.test(l)) return "outro";
  if (/instrumental|solo|break|interl/.test(l)) return "instrumental";
  return "other";
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\p{L}\p{N}\s]/gu, "")
    .replace(/\s+/g, " ")
    .trim();

/** How alike two lines are, 0–1 (Dice coefficient on letter pairs: "baby" ≈ "babe"). */
export function lineSimilarity(a: string, b: string) {
  const x = norm(a);
  const y = norm(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  const pairs = (s: string) => {
    const m = new Map<string, number>();
    for (let i = 0; i < s.length - 1; i++) m.set(s.slice(i, i + 2), (m.get(s.slice(i, i + 2)) ?? 0) + 1);
    return m;
  };
  const px = pairs(x);
  const py = pairs(y);
  let both = 0;
  for (const [k, n] of px) both += Math.min(n, py.get(k) ?? 0);
  return (2 * both) / (x.length - 1 + y.length - 1);
}

const SAME_LINE = 0.75;

/** How alike two sections' lyrics are, 0–1: the share of lines with a near-copy in the other. */
function blockSimilarity(a: Block, b: Block) {
  const matched = (p: Block, q: Block) => p.lines.filter((l) => q.lines.some((m) => lineSimilarity(l.text, m.text) >= SAME_LINE)).length;
  return Math.min(matched(a, b), matched(b, a)) / Math.max(a.lines.length, b.lines.length);
}

/** Timed words into lines with their stanza (blank lines in the lyrics text separate stanzas). */
function linesOf(words: Word[], lyricsText: string | null): { lines: Line[]; stanzas: boolean } {
  const stanzaOf: number[] = [];
  let stanza = 0;
  let sawLine = false;
  for (const raw of (lyricsText ?? "").split(/\r?\n/)) {
    if (!raw.trim()) {
      if (sawLine) stanza++;
      sawLine = false;
      continue;
    }
    stanzaOf.push(stanza);
    sawLine = true;
  }
  const map = new Map<number, Word[]>();
  for (const w of words) map.set(w.lineIndex, [...(map.get(w.lineIndex) ?? []), w]);
  const lines = [...map]
    .map(([lineIndex, ws]) => ({
      lineIndex,
      startMs: Math.min(...ws.map((w) => w.startMs)),
      endMs: Math.max(...ws.map((w) => w.endMs)),
      text: ws.map((w) => w.text).join(" "),
      stanza: stanzaOf[lineIndex] ?? 0,
    }))
    .sort((a, b) => a.startMs - b.startMs);
  return { lines, stanzas: new Set(lines.map((l) => l.stanza)).size > 1 };
}

/**
 * Lines into blocks of singing: a new block at each stanza (when the lyrics have them), else at a pause or where the
 * lyrics switch between lines that come back later (a chorus) and lines sung once; and always at a long pause.
 */
function blocksOf(lines: Line[], stanzas: boolean): Block[] {
  const repeated = lines.map((l) => lines.some((m) => m !== l && Math.abs(m.startMs - l.startMs) > 8_000 && lineSimilarity(l.text, m.text) >= SAME_LINE));
  const blocks: Block[] = [];
  lines.forEach((l, i) => {
    const prev = lines[i - 1];
    const gap = prev ? l.startMs - prev.endMs : Infinity;
    const split =
      !prev ||
      gap >= INSTRUMENTAL_MS ||
      (stanzas ? l.stanza !== prev.stanza : gap >= GAP_SPLIT_MS || (repeated[i] !== repeated[i - 1] && lines.length > 4));
    if (split) blocks.push({ lines: [l], startMs: l.startMs, endMs: l.endMs });
    else {
      const b = blocks[blocks.length - 1];
      b.lines.push(l);
      b.endMs = Math.max(b.endMs, l.endMs);
    }
  });
  return blocks;
}

/** The downbeat a section starting at `ms` should start on: the nearest one shortly before (or just after) it. */
function snapStart(ms: number, downbeats: number[]) {
  let best: number | null = null;
  for (const d of downbeats) if (d >= ms - SNAP_BACK_MS && d <= ms + 300 && (best === null || Math.abs(d - ms) < Math.abs(best - ms))) best = d;
  return best ?? Math.max(ms - 150, 0);
}

/** Name the blocks: the most repeated lyrics are the chorus, what leads into each chorus the pre-chorus, a one-off late in the song the bridge, the rest verses. */
function nameBlocks(blocks: Block[]): string[] {
  // Group blocks whose lyrics are mostly the same.
  const group = blocks.map((_, i) => i);
  const find = (i: number): number => (group[i] === i ? i : (group[i] = find(group[i])));
  for (let i = 0; i < blocks.length; i++)
    for (let j = i + 1; j < blocks.length; j++) if (blockSimilarity(blocks[i], blocks[j]) >= 0.5) group[find(j)] = find(i);
  const members = new Map<number, number[]>();
  blocks.forEach((_, i) => members.set(find(i), [...(members.get(find(i)) ?? []), i]));
  const repeats = [...members.values()].filter((m) => m.length > 1);
  const length = (m: number[]) => m.reduce((n, i) => n + blocks[i].endMs - blocks[i].startMs, 0);
  repeats.sort((a, b) => b.length - a.length || length(b) - length(a));
  const chorus = new Set(repeats[0] ?? []);
  const kinds: SectionKind[] = blocks.map((_, i) => (chorus.has(i) ? "chorus" : "verse"));
  for (const m of repeats.slice(1)) {
    const leadsIn = m.every((i) => chorus.has(i + 1));
    for (const i of m) kinds[i] = leadsIn ? "pre-chorus" : "chorus";
  }
  // A one-off after the second chorus, before another chorus or the end: the bridge (the first such only).
  let choruses = 0;
  for (let i = 0; i < blocks.length; i++) {
    if (kinds[i] === "chorus") choruses++;
    else if (kinds[i] === "verse" && choruses >= 2 && !repeats.some((m) => m.includes(i))) {
      if (i === blocks.length - 1 || kinds[i + 1] === "chorus") {
        kinds[i] = "bridge";
        break;
      }
    }
  }
  return kinds.map((k) => (k === "pre-chorus" ? "Pre-chorus" : k === "chorus" ? "Chorus" : k === "bridge" ? "Bridge" : "Verse"));
}

const MIN_BLOCK_MS = 4_000; // a fragment of singing shorter than this joins a neighbour (a 2-line chorus is ~6 s)

/**
 * Name the blocks, then make them read like a song's sections: neighbours with the same name become one (two choruses
 * in a row are one chorus), and very short blocks join the block before (or after, for the first), unless a long pause
 * separates them.
 */
function tidy(input: Block[]): { blocks: Block[]; names: string[] } {
  let blocks = input.map((b) => ({ ...b, lines: [...b.lines] }));
  let names = nameBlocks(blocks);
  const join = (i: number, j: number) => {
    // j is merged into i (neighbours); i keeps its name.
    const [a, b] = i < j ? [blocks[i], blocks[j]] : [blocks[j], blocks[i]];
    const merged = { lines: [...a.lines, ...b.lines], startMs: a.startMs, endMs: Math.max(a.endMs, b.endMs) };
    const name = names[i];
    const lo = Math.min(i, j);
    blocks = [...blocks.slice(0, lo), merged, ...blocks.slice(lo + 2)];
    names = [...names.slice(0, lo), name, ...names.slice(lo + 2)];
  };
  const apart = (a: Block, b: Block) => b.startMs - a.endMs >= INSTRUMENTAL_MS;
  for (let changed = true; changed; ) {
    changed = false;
    for (let i = 0; i < blocks.length - 1; i++)
      if (names[i] === names[i + 1] && !apart(blocks[i], blocks[i + 1])) {
        join(i, i + 1);
        changed = true;
        break;
      }
    if (changed) continue;
    for (let i = 0; i < blocks.length && blocks.length > 1; i++) {
      if (blocks[i].endMs - blocks[i].startMs >= MIN_BLOCK_MS) continue;
      const prev = i > 0 && !apart(blocks[i - 1], blocks[i]) ? i - 1 : -1;
      const next = i < blocks.length - 1 && !apart(blocks[i], blocks[i + 1]) ? i + 1 : -1;
      const into = prev >= 0 ? prev : next;
      if (into < 0) continue;
      join(into, i);
      changed = true;
      break;
    }
  }
  return { blocks, names };
}

/** "Verse", "Verse" → "Verse 1", "Verse 2"; a name used once stays as it is. */
export function numberLabels(labels: string[]) {
  const total = new Map<string, number>();
  for (const l of labels) total.set(l, (total.get(l) ?? 0) + 1);
  const seen = new Map<string, number>();
  return labels.map((l) => {
    if ((total.get(l) ?? 0) < 2) return l;
    const n = (seen.get(l) ?? 0) + 1;
    seen.set(l, n);
    return `${l} ${n}`;
  });
}

/** The sections found in an analysed song, covering it from 0 to its end. Empty without a length. */
export function detectSections({
  words,
  lyricsText,
  downbeatsMs,
  durationMs,
}: {
  words: Word[];
  lyricsText: string | null;
  downbeatsMs: number[];
  durationMs: number | null;
}): SongSection[] {
  if (!durationMs) return [];
  const { lines, stanzas } = linesOf(words, lyricsText);
  if (!lines.length) return [{ label: "Instrumental", startMs: 0, endMs: durationMs }];
  const { blocks, names } = tidy(blocksOf(lines, stanzas));
  const out: { label: string; startMs: number }[] = [];
  const starts = blocks.map((b) => snapStart(b.startMs, downbeatsMs));
  if (starts[0] >= INTRO_MIN_MS) out.push({ label: "Intro", startMs: 0 });
  else starts[0] = 0;
  blocks.forEach((b, i) => {
    out.push({ label: names[i], startMs: starts[i] });
    const next = starts[i + 1] ?? durationMs;
    const sungUntil = b.endMs + 300;
    // A long stretch without singing after this block: an instrumental part (or the outro at the end).
    if (i < blocks.length - 1 ? next - sungUntil >= INSTRUMENTAL_MS : durationMs - sungUntil >= OUTRO_MIN_MS)
      out.push({ label: i < blocks.length - 1 ? "Instrumental" : "Outro", startMs: sungUntil });
  });
  const labels = numberLabels(out.map((s) => s.label));
  const sections = out.map((s, i) => ({ label: labels[i], startMs: Math.round(s.startMs), endMs: Math.round(out[i + 1]?.startMs ?? durationMs) }));
  // Never a sliver: fold anything shorter than half a second into the section before.
  return sections.reduce<SongSection[]>((acc, s) => {
    const last = acc[acc.length - 1];
    if (last && (s.endMs - s.startMs < MIN_SECTION_MS || s.startMs <= last.startMs)) last.endMs = Math.max(last.endMs, s.endMs);
    else acc.push({ ...s });
    return acc;
  }, []);
}

/** What's wrong with sections sent to be saved (null when they're fine): they must cover the song end to end. */
export function sectionsProblem(sections: SongSection[], durationMs: number): string | null {
  if (!sections.length) return "A song needs at least one section.";
  if (sections.length > MAX_SECTIONS) return `At most ${MAX_SECTIONS} sections.`;
  if (sections[0].startMs !== 0) return "The first section must start at 0:00.";
  if (Math.abs(sections[sections.length - 1].endMs - durationMs) > 50) return "The last section must end with the song.";
  for (let i = 0; i < sections.length; i++) {
    const s = sections[i];
    if (!s.label.trim() || s.label.trim().length > MAX_LABEL) return `Give every section a name of up to ${MAX_LABEL} characters.`;
    if (!Number.isInteger(s.startMs) || !Number.isInteger(s.endMs)) return "Section times must be whole milliseconds.";
    if (s.endMs - s.startMs < MIN_SECTION_MS) return `"${s.label}" is too short.`;
    if (i > 0 && s.startMs !== sections[i - 1].endMs) return "Sections must follow each other without gaps.";
  }
  return null;
}

// ---------- Editing (song page): each returns new sections, still covering the song end to end ----------

/** Move the edge between section i-1 and i to `ms`, keeping both at least MIN_SECTION_MS long. */
export function moveEdge(sections: SongSection[], i: number, ms: number): SongSection[] {
  if (i <= 0 || i >= sections.length) return sections;
  const lo = sections[i - 1].startMs + MIN_SECTION_MS;
  const hi = sections[i].endMs - MIN_SECTION_MS;
  const at = Math.round(Math.min(Math.max(ms, lo), hi));
  return sections.map((s, k) => (k === i - 1 ? { ...s, endMs: at } : k === i ? { ...s, startMs: at } : s));
}

/** Join section i with the next one (keeping i's name). */
export function mergeWithNext(sections: SongSection[], i: number): SongSection[] {
  if (i < 0 || i >= sections.length - 1) return sections;
  return [...sections.slice(0, i), { ...sections[i], endMs: sections[i + 1].endMs }, ...sections.slice(i + 2)];
}

/** Split the section under `ms` in two there; both halves keep its name until renamed. Unchanged if too close to an edge. */
export function splitAt(sections: SongSection[], ms: number): SongSection[] {
  const i = sections.findIndex((s) => ms > s.startMs && ms < s.endMs);
  if (i < 0) return sections;
  const s = sections[i];
  const at = Math.round(ms);
  if (at - s.startMs < MIN_SECTION_MS || s.endMs - at < MIN_SECTION_MS) return sections;
  return [...sections.slice(0, i), { ...s, endMs: at }, { ...s, startMs: at }, ...sections.slice(i + 1)];
}

export function renameSection(sections: SongSection[], i: number, label: string): SongSection[] {
  return sections.map((s, k) => (k === i ? { ...s, label: label.slice(0, MAX_LABEL) } : s));
}

/** The section under `ms` (the last one at the very end). */
export function sectionAt(sections: SongSection[], ms: number) {
  return sections.findIndex((s, i) => ms >= s.startMs && (ms < s.endMs || i === sections.length - 1));
}
