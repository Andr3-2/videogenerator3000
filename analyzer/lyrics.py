"""The lyrics text rules, shared with src/lib/lyrics.ts (keep the two in step).

- every non-empty line is one caption line
- words are split on whitespace
- a word written as *word* is an emphasis word; the stars are not part of the word
"""
import re
from dataclasses import dataclass

EMPHASIS = re.compile(r"^\*(.+)\*$")


@dataclass
class LyricWord:
    line_index: int
    word_index: int
    text: str
    is_emphasis: bool


def parse_lyrics(text: str | None) -> list[LyricWord]:
    if not text:
        return []
    words: list[LyricWord] = []
    lines = [l.strip() for l in re.split(r"\r?\n", text) if l.strip()]
    for li, line in enumerate(lines):
        for wi, token in enumerate(line.split()):
            m = EMPHASIS.match(token)
            words.append(LyricWord(li, wi, m.group(1) if m else token, bool(m)))
    return words


def normalise(word: str) -> str:
    """Lower case, letters and digits only: used to match pasted words to transcribed ones."""
    return re.sub(r"[^\w]", "", word.lower())
