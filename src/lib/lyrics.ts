// The lyrics text rules, shared with analyzer/lyrics.py (keep the two in step):
// - every non-empty line is one caption line
// - words are split on whitespace
// - a word written as *word* is an emphasis word; the stars are not part of the word

export type LyricWord = { lineIndex: number; wordIndex: number; text: string; isEmphasis: boolean };

const EMPHASIS = /^\*(.+)\*$/;

export function parseLyrics(text: string | null | undefined): LyricWord[] {
  if (!text) return [];
  const words: LyricWord[] = [];
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  lines.forEach((line, lineIndex) => {
    line
      .split(/\s+/)
      .filter(Boolean)
      .forEach((token, wordIndex) => {
        const m = token.match(EMPHASIS);
        words.push({ lineIndex, wordIndex, text: m ? m[1] : token, isEmphasis: !!m });
      });
  });
  return words;
}

/** Flip emphasis on one word and return the new lyrics text, keeping the line layout. */
export function toggleEmphasis(text: string, lineIndex: number, wordIndex: number): string {
  let li = -1;
  return text
    .split(/\r?\n/)
    .map((raw) => {
      if (!raw.trim()) return raw;
      li++;
      if (li !== lineIndex) return raw;
      let wi = -1;
      return raw
        .trim()
        .split(/\s+/)
        .map((token) => {
          wi++;
          if (wi !== wordIndex) return token;
          const m = token.match(EMPHASIS);
          return m ? m[1] : `*${token}*`;
        })
        .join(" ");
    })
    .join("\n");
}

/** True when two lyrics texts have the same words in the same places, ignoring emphasis marks. */
export function sameWords(a: LyricWord[], b: LyricWord[]) {
  return (
    a.length === b.length &&
    a.every((w, i) => w.text === b[i].text && w.lineIndex === b[i].lineIndex && w.wordIndex === b[i].wordIndex)
  );
}
