// Spotting word times the analyzer guessed, for songs analysed before it saved that (see `song_words.guessed`).
//
// When the analyzer can't hear a run of words it spreads them evenly over the gap between the words it did hear
// (`_fill_gaps` in analyzer/pipeline.py): the first starts where the previous word ends, each lasts 90 % of its share,
// and the next starts right after its share. That pattern almost never happens in real singing, so it marks guesses.

type Timed = { startMs: number; endMs: number; guessed?: boolean };

const near = (a: number, b: number, tolerance = 2) => Math.abs(a - b) <= tolerance;

/** For each word (in song order), whether its time is probably a guess: saved as guessed, or shaped like one. */
export function guessedWords(words: Timed[]): boolean[] {
  const out = words.map((w) => !!w.guessed);
  for (let k = 0; k < words.length; k++) {
    const w = words[k];
    const next = words[k + 1];
    if (!next) continue;
    const share = next.startMs - w.startMs;
    if (share <= 0 || !near(w.endMs - w.startMs, share * 0.9)) continue;
    // A run starts where the previous word ended (or at 0); later words in it follow a guessed word.
    const prev = words[k - 1];
    const startsAtGap = prev ? near(w.startMs, prev.endMs) : w.startMs <= 2;
    if (startsAtGap || out[k - 1]) out[k] = true;
  }
  // The word after the last one in a run also got an even share; it ends 90 % in and the next heard word starts.
  for (let k = 1; k < words.length; k++) {
    if (out[k] || !out[k - 1]) continue;
    const w = words[k];
    const share = w.startMs - words[k - 1].startMs;
    if (near(w.endMs - w.startMs, share * 0.9, 3)) out[k] = true;
  }
  return out;
}
