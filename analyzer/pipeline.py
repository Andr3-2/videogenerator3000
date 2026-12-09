"""The heavy work: isolate vocals, transcribe or time the lyrics, detect beats.

Everything here is synchronous and GPU-bound; main.py runs it in a thread so the
queue worker keeps renewing its job lock.
"""
import difflib
import gc
import json
import os
import statistics
import time

from lyrics import LyricWord, normalise, parse_lyrics

DATA_DIR = os.environ.get("DATA_DIR", "/data")
DEVICE = os.environ.get("ANALYZER_DEVICE", "cuda")
WHISPER_MODEL = os.environ.get("WHISPER_MODEL", "large-v3")
SEPARATOR_MODEL = os.environ.get("SEPARATOR_MODEL", "")  # empty = the library's default vocal model
SAMPLE_RATE = 16000  # whisperx.load_audio resamples to 16 kHz
MAX_WORDS_PER_LINE = 8
# Whisper only listens where its voice detector hears speech. It's trained on talking, so sung parts (long notes,
# reverb, backing vocals) can score low and get skipped. Lower thresholds than whisperX's defaults (0.5 / 0.363) let
# more singing through; raise them if silence or instruments come back as words.
VAD_ONSET = float(os.environ.get("VAD_ONSET") or 0.35)
VAD_OFFSET = float(os.environ.get("VAD_OFFSET") or 0.25)
# Lines whose words were mostly not heard are timed together, from the lyrics, over the stretch between the lines
# around them that were heard. Below this share of heard words, a line counts as not heard.
HEARD_LINE_SHARE = 0.5
# CPU threads for the models (ignored on the GPU). Empty = every core.
THREADS = int(os.environ.get("ANALYZER_THREADS") or os.cpu_count() or 4)
if DEVICE == "cpu":
    try:
        import torch

        torch.set_num_threads(THREADS)
    except ImportError:
        pass  # auto-transcribed segments longer than this are split into caption lines

_models: dict = {}

# While an analysis runs: what Whisper heard, every alignment asked for and its answer, and which step placed each
# word. Saved as a debug file (DATA_DIR/debug), so a bad result can be explained and replayed without a GPU
# (analyzer/replay.py).
_trace: dict | None = None
DEBUG_KEEP = 5  # debug files kept per song


def _free_gpu():
    gc.collect()
    try:
        import torch

        if torch.cuda.is_available():
            torch.cuda.empty_cache()
    except ImportError:
        pass


def data_path(stored: str) -> str:
    full = os.path.realpath(os.path.join(DATA_DIR, stored))
    if not full.startswith(os.path.realpath(DATA_DIR) + os.sep):
        raise ValueError("Path outside the data folder")
    return full


# ---------- Vocals ----------


def reusable_vocals(song: dict) -> str | None:
    """The vocal stem from an earlier transcribe or analysis, if it's still on disk. A song's audio never changes, so
    separating it again (the slowest step) would give the same file."""
    stored = song.get("vocals_path")
    if not stored:
        return None
    try:
        return stored if os.path.getsize(data_path(stored)) > 0 else None
    except (OSError, ValueError):
        return None


def isolate_vocals(song_id: str, audio_file: str, progress=None, span: tuple[float, float] = (0.0, 0.5)) -> str:
    """Write the vocal stem to /data/vocals/<id>_vocals.wav and return its stored path."""
    from audio_separator.separator import Separator

    out_dir = os.path.join(DATA_DIR, "vocals")
    os.makedirs(out_dir, exist_ok=True)
    stem_name = f"{song_id}_vocals"
    separator = Separator(
        output_dir=out_dir,
        output_format="WAV",
        model_file_dir=os.path.join(DATA_DIR, "models", "separator"),
    )
    # Loading (and the first-time download) gets the first 15% of this step; separating the rest.
    split = span[0] + (span[1] - span[0]) * 0.15
    if progress:
        progress.step("Loading the vocal model", span[0], split)
    if SEPARATOR_MODEL:
        separator.load_model(model_filename=SEPARATOR_MODEL)
    else:
        separator.load_model()
    if progress:
        progress.step("Separating vocals", split, span[1])
    outputs = separator.separate(audio_file, {"Vocals": stem_name})
    del separator
    _free_gpu()

    vocal = next((o for o in outputs if os.path.basename(o).startswith(stem_name)), None)
    # The separator also writes the instrumental: nothing uses it, and it's as big as the song.
    for other in outputs:
        if other != vocal:
            try:
                os.remove(other if os.path.isabs(other) else os.path.join(out_dir, other))
            except OSError:
                pass
    if not vocal:
        raise RuntimeError("Vocal separation produced no vocal stem.")
    return os.path.relpath(vocal if os.path.isabs(vocal) else os.path.join(out_dir, vocal), DATA_DIR)


# ---------- Whisper ----------


def _whisper():
    if "whisper" not in _models:
        import whisperx

        compute = "float16" if DEVICE == "cuda" else "int8"
        _models["whisper"] = whisperx.load_model(
            WHISPER_MODEL,
            DEVICE,
            compute_type=compute,
            threads=THREADS,
            vad_options={"vad_onset": VAD_ONSET, "vad_offset": VAD_OFFSET},
        )
    return _models["whisper"]


def _aligner(language: str):
    key = f"align-{language}"
    if key not in _models:
        import whisperx

        _models[key] = whisperx.load_align_model(language_code=language, device=DEVICE)
    return _models[key]


def transcribe(audio, language: str) -> list[dict]:
    """Rough transcription: segments with start, end (seconds) and text."""
    result = _whisper().transcribe(audio, batch_size=16, language=language)
    if _trace is not None:
        _trace["whisper_segments"] = [{"start": s["start"], "end": s["end"], "text": s["text"]} for s in result["segments"]]
    return result["segments"]


def align(segments: list[dict], audio, language: str) -> list[dict]:
    """Forced alignment: the same segments, each with a 'words' list carrying start/end where found."""
    import whisperx

    model, metadata = _aligner(language)
    result = whisperx.align(segments, model, metadata, audio, DEVICE, return_char_alignments=False)
    if _trace is not None:
        _trace.setdefault("align_calls", []).append(
            {
                "request": [{"start": s["start"], "end": s["end"], "text": s["text"]} for s in segments],
                "response": [{"words": [{k: w[k] for k in ("word", "start", "end") if k in w} for w in s.get("words", [])]} for s in result["segments"]],
            }
        )
    return result["segments"]


def transcript_to_lyrics(segments: list[dict]) -> str:
    """Turn auto-transcribed segments into lyrics text: one caption line per segment, split when long."""
    lines: list[str] = []
    for seg in segments:
        words = seg.get("text", "").split()
        for i in range(0, len(words), MAX_WORDS_PER_LINE):
            chunk = " ".join(words[i : i + MAX_WORDS_PER_LINE]).strip()
            if chunk:
                lines.append(chunk)
    return "\n".join(lines)


# ---------- Timing pasted lyrics ----------


def _fill_gaps(times: list[tuple[float, float] | None], total: float) -> list[tuple[float, float]]:
    """Give every word without a time an even share of the gap between its known neighbours."""
    out: list[tuple[float, float] | None] = list(times)
    n = len(out)
    i = 0
    while i < n:
        if out[i] is not None:
            i += 1
            continue
        j = i
        while j < n and out[j] is None:
            j += 1
        left = out[i - 1][1] if i > 0 else 0.0
        right = out[j][0] if j < n else total
        span = max(right - left, 0.05 * (j - i))
        step = span / (j - i)
        for k in range(i, j):
            start = left + step * (k - i)
            out[k] = (start, start + step * 0.9)
        i = j
    return [t for t in out if t is not None]


def _fill_unheard_lines(lyric_words: list[LyricWord], rough: list[tuple[float, float] | None], audio, language: str, total: float) -> None:
    """Time runs of lines Whisper didn't hear straight from the lyrics, in place.

    Each run of not-heard lines gets one forced alignment of exactly its text over exactly the stretch between the
    heard lines around it. The aligner doesn't need Whisper to have understood the words, only the right window, so
    this finds sung parts the transcription skipped, instead of spreading their words evenly as a guess.
    """
    by_line: dict[int, list[int]] = {}
    for idx, w in enumerate(lyric_words):
        by_line.setdefault(w.line_index, []).append(idx)
    order = sorted(by_line)
    heard = {l: sum(rough[i] is not None for i in by_line[l]) >= HEARD_LINE_SHARE * len(by_line[l]) for l in order}

    k = 0
    while k < len(order):
        if heard[order[k]]:
            k += 1
            continue
        j = k
        while j < len(order) and not heard[order[j]]:
            j += 1
        run = [i for l in order[k:j] for i in by_line[l]]
        # The window: from the last heard word before the run to the first heard word after it.
        before = [rough[i][1] for l in order[:k] for i in by_line[l] if rough[i] is not None]
        after = [rough[i][0] for l in order[j:] for i in by_line[l] if rough[i] is not None]
        start = max(before) if before else 0.0
        end = min(after) if after else total
        if end - start >= 0.1 * len(run):
            try:
                seg = {"start": start, "end": end, "text": " ".join(lyric_words[i].text for i in run)}
                found = [w for s in align([seg], audio, language) for w in s.get("words", [])]
                if len(found) == len(run):
                    for i, w in zip(run, found):
                        if "start" in w and "end" in w and start - 0.05 <= float(w["start"]) <= end:
                            rough[i] = (float(w["start"]), float(w["end"]))
            except Exception as err:  # keep the even spread for this run
                print(f"Couldn't time lines {order[k]}–{order[j - 1]} from the lyrics: {err}")
        k = j


def _no_overlaps(times: list[tuple[float, float]], moved: list[dict] | None = None) -> list[tuple[float, float]]:
    """Words in lyrics order, each starting no earlier than the previous one ends.

    When two words overlap, the earlier one is cut short where the next starts; if the next would start before the
    earlier one even begins, it's moved to just after it instead. Moves of more than 0.2 s usually mean an earlier
    step put a line in the wrong place: they're listed in `moved` (and the debug file) instead of hidden.
    """
    out: list[tuple[float, float]] = []
    for i, (start, end) in enumerate(times):
        if out:
            p_start, p_end = out[-1]
            if start < p_end:
                if start >= p_start + 0.05:
                    out[-1] = (p_start, start)
                else:
                    if moved is not None and p_end - start > 0.2:
                        moved.append({"word": i, "from": start, "to": p_end})
                    start = p_end
        out.append((start, max(end, start + 0.05)))
    return out


def time_lyrics(lyric_words: list[LyricWord], segments: list[dict], audio, language: str, total: float) -> list[dict]:
    """Give each word of the artist's lyrics a start and end time.

    1. Match the pasted words to the aligned transcription to get rough times.
    2. Lines that weren't heard: time them from the lyrics over the stretch between the heard lines around them.
    3. Re-align each pasted line on its own window for exact word times.
    4. Fall back to the rough times wherever alignment finds nothing, then make sure no word overlaps the next.
    """
    aligned = align(segments, audio, language)
    heard = [w for seg in aligned for w in seg.get("words", []) if "start" in w and "end" in w]

    pasted_norm = [normalise(w.text) for w in lyric_words]
    heard_norm = [normalise(w["word"]) for w in heard]
    rough: list[tuple[float, float] | None] = [None] * len(lyric_words)
    matcher = difflib.SequenceMatcher(None, pasted_norm, heard_norm, autojunk=False)
    for block in matcher.get_matching_blocks():
        for k in range(block.size):
            h = heard[block.b + k]
            rough[block.a + k] = (float(h["start"]), float(h["end"]))
    heard_by_whisper = [t is not None for t in rough]
    _fill_unheard_lines(lyric_words, rough, audio, language, total)
    from_lyrics = [t is not None and not heard_by_whisper[i] for i, t in enumerate(rough)]
    rough_filled = _fill_gaps(rough, total)

    # Group pasted words by line and re-align each line in its own window.
    by_line: dict[int, list[int]] = {}
    for idx, w in enumerate(lyric_words):
        by_line.setdefault(w.line_index, []).append(idx)
    line_segments = []
    for _, idxs in sorted(by_line.items()):
        start = max(rough_filled[idxs[0]][0] - 0.3, 0.0)
        end = min(rough_filled[idxs[-1]][1] + 0.3, total)
        text = " ".join(lyric_words[i].text for i in idxs)
        line_segments.append({"start": start, "end": max(end, start + 0.2), "text": text})

    exact: list[tuple[float, float] | None] = [None] * len(lyric_words)
    try:
        realigned = align(line_segments, audio, language)
        for (_, idxs), seg in zip(sorted(by_line.items()), realigned):
            seg_words = seg.get("words", [])
            if len(seg_words) != len(idxs):
                continue
            for i, w in zip(idxs, seg_words):
                if "start" in w and "end" in w:
                    exact[i] = (float(w["start"]), float(w["end"]))
    except Exception as err:  # alignment can fail on unusual input; the rough times still work
        print(f"Line re-alignment failed, using rough times: {err}")

    moved: list[dict] = []
    times = _no_overlaps([exact[i] or rough_filled[i] for i in range(len(lyric_words))], moved)
    for m in moved:
        print(f"Overlap fix moved word {m['word']} ({lyric_words[m['word']].text!r}) by {m['to'] - m['from']:.2f} s: an earlier step likely misplaced its line")
    if _trace is not None:
        # Which step placed each word: line = per-line re-align, heard = Whisper's transcription, lyrics = timed from
        # the lyrics over a gap, spread = guessed (even share of a gap).
        _trace["sources"] = [
            "line" if exact[i] else "heard" if heard_by_whisper[i] else "lyrics" if from_lyrics[i] else "spread" for i in range(len(lyric_words))
        ]
        _trace["line_windows"] = [{"line": l, "start": seg["start"], "end": seg["end"]} for (l, _), seg in zip(sorted(by_line.items()), line_segments)]
        _trace["overlap_moves"] = moved
    result = []
    for i, w in enumerate(lyric_words):
        start, end = times[i]
        result.append(
            {
                "line_index": w.line_index,
                "word_index": w.word_index,
                "text": w.text,
                "start_ms": int(round(start * 1000)),
                "end_ms": int(round(end * 1000)),
                "is_emphasis": w.is_emphasis,
                # Neither the transcription, the timing from the lyrics, nor the line re-align placed it: its time is
                # spread over a gap.
                "guessed": exact[i] is None and rough[i] is None,
            }
        )
    return result


def run_realign(song: dict, line_index: int, start_ms: int, end_ms: int) -> list[dict]:
    """Re-align one line of the lyrics within a stretch the user chose (the timing editor's "Re-align this line").

    Returns the line's words with new times. Raises when the aligner can't place every word in that stretch.
    """
    import whisperx

    if not song.get("vocals_path"):
        raise ValueError("Analyse the song first.")
    words = [w for w in parse_lyrics(song["lyrics_text"]) if w.line_index == line_index]
    if not words:
        raise ValueError("That line has no words.")
    audio = whisperx.load_audio(data_path(song["vocals_path"]))
    total = len(audio) / SAMPLE_RATE
    start = max(start_ms / 1000, 0.0)
    end = min(end_ms / 1000, total)
    if end - start < 0.3:
        raise ValueError("Choose a longer stretch.")
    seg = {"start": start, "end": end, "text": " ".join(w.text for w in words)}
    aligned = align([seg], audio, song["language"])
    heard = [w for s in aligned for w in s.get("words", [])]
    if len(heard) != len(words) or any("start" not in w or "end" not in w for w in heard):
        raise ValueError("Couldn't hear all of this line's words in that stretch. Move or widen it, or use Tap along.")
    return [
        {"word_index": w.word_index, "start_ms": int(round(float(h["start"]) * 1000)), "end_ms": int(round(max(float(h["end"]), float(h["start"]) + 0.05) * 1000))}
        for w, h in zip(words, heard)
    ]


# ---------- Beats ----------


def detect_beats(audio_file: str) -> tuple[list[int], list[int], float | None]:
    from beat_this.inference import File2Beats

    if "beats" not in _models:
        _models["beats"] = File2Beats(checkpoint_path="final0", device=DEVICE, dbn=False)
    beats, downbeats = _models["beats"](audio_file)  # times in seconds
    beats_ms = [int(round(float(b) * 1000)) for b in beats]
    downbeats_ms = [int(round(float(d) * 1000)) for d in downbeats]
    intervals = [b - a for a, b in zip(beats_ms, beats_ms[1:]) if b > a]
    bpm = round(60000 / statistics.median(intervals), 1) if intervals else None
    return beats_ms, downbeats_ms, bpm


# ---------- The two jobs ----------


def run_transcribe(song: dict, progress) -> dict:
    import whisperx

    audio_file = data_path(song["audio_path"])
    vocals_path = isolate_vocals(song["id"], audio_file, progress, (0.0, 0.55))
    audio = whisperx.load_audio(data_path(vocals_path))
    progress.step("Loading Whisper" if "whisper" in _models else "Loading Whisper (first time: downloads ~3 GB)", 0.55, 0.65)
    _whisper()
    progress.step("Transcribing lyrics", 0.65, 0.98)
    segments = transcribe(audio, song["language"])
    progress.step("Saving", 0.98, 1.0)
    return {
        "lyrics_text": transcript_to_lyrics(segments),
        "duration_ms": int(len(audio) / SAMPLE_RATE * 1000),
        "vocals_path": vocals_path,
    }


def words_from_line_times(lyric_words: list[LyricWord], line_times: list[dict], total: float) -> list[dict]:
    """Word times from each line's start and end (a subtitle or LRC file's timing, "Use the file's timing").

    The file only times lines: each line's words share its time in proportion to their length. Times past the end of
    the song are pulled inside it, and words never overlap (_no_overlaps). Nothing is marked guessed: the line times
    are the artist's own; a line can still be re-aligned in the timing editor.
    """
    if len({w.line_index for w in lyric_words}) != len(line_times):
        raise ValueError("The file's times don't match the lyrics' lines any more.")
    times: list[tuple[float, float]] = []
    for li, span in enumerate(line_times):
        line = [w for w in lyric_words if w.line_index == li]
        start = min(max(span["startMs"] / 1000, 0.0), max(total - 0.05 * len(line), 0.0))
        end = min(max(span["endMs"] / 1000, start + 0.05 * len(line)), total)
        weights = [len(w.text) + 1 for w in line]
        at = start
        for wgt in weights:
            length = (end - start) * wgt / sum(weights)
            times.append((at, at + length))
            at += length
    times = _no_overlaps(times)
    return [
        {
            "line_index": w.line_index,
            "word_index": w.word_index,
            "text": w.text,
            "start_ms": int(round(start * 1000)),
            "end_ms": int(round(end * 1000)),
            "is_emphasis": w.is_emphasis,
            "guessed": False,
        }
        for w, (start, end) in zip(lyric_words, times)
    ]


def run_analyze(song: dict, progress, line_times: list[dict] | None = None) -> dict:
    global _trace
    lyric_words = parse_lyrics(song["lyrics_text"])
    if not lyric_words:
        raise ValueError("The song has no lyrics to time.")
    # str(): the id comes from the database as a UUID, which json.dump can't write.
    _trace = {"version": 1, "song_id": str(song["id"]), "language": song["language"], "lyrics_text": song["lyrics_text"]}
    _trace["settings"] = {"whisper_model": WHISPER_MODEL, "vad_onset": VAD_ONSET, "vad_offset": VAD_OFFSET, "heard_line_share": HEARD_LINE_SHARE}
    if line_times:
        _trace["line_times"] = line_times
    try:
        return _analyze(song, lyric_words, progress, line_times)
    finally:
        _save_trace(song["id"])
        _trace = None


def _save_trace(song_id: str) -> None:
    """Write the debug file for this analysis and keep only the latest few per song. Never fails the analysis."""
    if not _trace:
        return
    try:
        folder = os.path.join(DATA_DIR, "debug")
        os.makedirs(folder, exist_ok=True)
        name = f"{song_id}-{time.strftime('%Y%m%d-%H%M%S')}.json"
        with open(os.path.join(folder, name), "w", encoding="utf-8") as f:
            json.dump(_trace, f, ensure_ascii=False, indent=1)
        mine = sorted(n for n in os.listdir(folder) if n.startswith(f"{song_id}-") and n.endswith(".json"))
        for old in mine[:-DEBUG_KEEP]:
            os.remove(os.path.join(folder, old))
        print(f"Debug file: {os.path.join(folder, name)}")
    except Exception as err:
        print(f"Couldn't save the debug file: {err}")


def _analyze(song: dict, lyric_words: list[LyricWord], progress, line_times: list[dict] | None = None) -> dict:
    import whisperx

    audio_file = data_path(song["audio_path"])
    vocals_path = reusable_vocals(song)
    # With the file's line times Whisper isn't needed; the vocals (for the timing editor and re-aligning a line) and the
    # beats are still worked out.
    vocals_end = 0.75 if line_times else 0.45
    if vocals_path:
        progress.step("Using the vocals separated before", 0.0, vocals_end)
    else:
        vocals_path = isolate_vocals(song["id"], audio_file, progress, (0.0, vocals_end))
    audio = whisperx.load_audio(data_path(vocals_path))
    total = len(audio) / SAMPLE_RATE
    if line_times:
        progress.step("Using the times from the lyrics file", vocals_end, 0.85)
        words = words_from_line_times(lyric_words, line_times, total)
    else:
        progress.step("Loading Whisper" if "whisper" in _models else "Loading Whisper (first time: downloads ~3 GB)", 0.45, 0.52)
        _whisper()
        progress.step("Listening to the vocals", 0.52, 0.65)
        segments = transcribe(audio, song["language"])
        progress.step("Timing each word", 0.65, 0.85)
        words = time_lyrics(lyric_words, segments, audio, song["language"], total)
    if _trace is not None:
        _trace["total"] = total
        _trace["result"] = [{"start_ms": w["start_ms"], "end_ms": w["end_ms"]} for w in words]
    progress.step("Finding the beats", 0.85, 0.97)
    beats_ms, downbeats_ms, bpm = detect_beats(audio_file)
    progress.step("Saving", 0.97, 1.0)
    return {
        "words": words,
        "beats_ms": beats_ms,
        "downbeats_ms": downbeats_ms,
        "bpm": bpm,
        "duration_ms": int(total * 1000),
        "vocals_path": vocals_path,
    }


__all__ = ["run_transcribe", "run_analyze", "run_realign", "words_from_line_times"]
