"""Read an analysis debug file: where each line landed and which step put it there, and replay the timing offline.

Debug files are written by every analysis to DATA_DIR/debug (the last few per song). Copy one out of Docker with:
    docker compose cp analyzer:/data/debug/<file>.json .

Then, from the analyzer folder (needs only Python, no GPU or models):
    python replay.py <file>.json          # report: each line, its time, and how its words were placed
    python replay.py <file>.json --check  # re-run time_lyrics on the recorded Whisper/alignment answers and compare

--check uses the recorded answers of the aligner. If a code change asks the aligner about a window that wasn't
recorded, it says which one: that change needs a real run (re-analyse the song) before it can be judged.
"""
import json
import sys

import pipeline
from lyrics import parse_lyrics

SOURCE_NAMES = {
    "line": "re-aligned line",
    "heard": "heard by Whisper",
    "lyrics": "timed from the lyrics",
    "spread": "GUESSED (even spread)",
}


class NotRecorded(Exception):
    pass


def _key(segments: list[dict]) -> str:
    return json.dumps([[round(s["start"], 3), round(s["end"], 3), s["text"]] for s in segments], ensure_ascii=False)


def replay(trace: dict) -> list[dict]:
    """time_lyrics again, with the aligner answering from the recording. Raises NotRecorded for a new question."""
    answers = {_key(c["request"]): c["response"] for c in trace.get("align_calls", [])}

    def recorded_align(segments, audio, language):
        key = _key(segments)
        if key not in answers:
            windows = ", ".join(f"{s['start']:.2f}–{s['end']:.2f} s {s['text'][:30]!r}" for s in segments[:3])
            raise NotRecorded(f"the aligner was asked about something not in the recording: {windows}")
        return [{**seg, "words": resp["words"]} for seg, resp in zip(segments, answers[key])]

    real = pipeline.align
    pipeline.align = recorded_align
    try:
        words = parse_lyrics(trace["lyrics_text"])
        return pipeline.time_lyrics(words, trace["whisper_segments"], None, trace["language"], trace["total"])
    finally:
        pipeline.align = real


def report(trace: dict) -> str:
    words = parse_lyrics(trace["lyrics_text"])
    sources = trace.get("sources") or ["?"] * len(words)
    result = trace.get("result") or []
    lines: dict[int, list[int]] = {}
    for i, w in enumerate(words):
        lines.setdefault(w.line_index, []).append(i)
    out = [
        f"Song {trace['song_id']} · {len(words)} words · {len(trace.get('whisper_segments', []))} Whisper segments · "
        f"settings {trace.get('settings')}",
        "",
        "What Whisper heard:",
    ]
    for s in trace.get("whisper_segments", []):
        out.append(f"  {s['start']:7.2f}–{s['end']:7.2f}  {s['text'].strip()}")
    out += ["", "Where each line landed:"]
    for line, idxs in sorted(lines.items()):
        text = " ".join(words[i].text for i in idxs)
        start = result[idxs[0]]["start_ms"] / 1000 if result else float("nan")
        end = result[idxs[-1]]["end_ms"] / 1000 if result else float("nan")
        kinds: dict[str, int] = {}
        for i in idxs:
            kinds[sources[i]] = kinds.get(sources[i], 0) + 1
        how = ", ".join(f"{n} {SOURCE_NAMES.get(k, k)}" for k, n in kinds.items())
        out.append(f"  {start:7.2f}–{end:7.2f}  {text[:48]:<48}  {how}")
    for m in trace.get("overlap_moves", []):
        out.append(f"  ! overlap fix moved word {m['word']} ({words[m['word']].text!r}) {m['from']:.2f} → {m['to']:.2f} s")
    return "\n".join(out)


def main(argv: list[str]) -> int:
    if not argv or argv[0] in ("-h", "--help"):
        print(__doc__)
        return 0
    with open(argv[0], encoding="utf-8") as f:
        trace = json.load(f)
    print(report(trace))
    if "--check" in argv:
        try:
            again = replay(trace)
        except NotRecorded as err:
            print(f"\nReplay stopped: {err}")
            return 2
        diff = [i for i, (a, b) in enumerate(zip(again, trace["result"])) if (a["start_ms"], a["end_ms"]) != (b["start_ms"], b["end_ms"])]
        print(f"\nReplay: {len(again) - len(diff)}/{len(again)} words placed the same as in the recorded run.")
        for i in diff[:20]:
            print(f"  word {i} {again[i]['text']!r}: {trace['result'][i]['start_ms']} → {again[i]['start_ms']} ms")
        return 1 if diff else 0
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
