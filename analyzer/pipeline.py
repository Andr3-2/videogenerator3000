"""The heavy work: isolate vocals, transcribe or time the lyrics, detect beats.

Everything here is synchronous and GPU-bound; main.py runs it in a thread so the
queue worker keeps renewing its job lock.
"""
import difflib
import gc
import os
import statistics

from lyrics import LyricWord, normalise, parse_lyrics

DATA_DIR = os.environ.get("DATA_DIR", "/data")
DEVICE = os.environ.get("ANALYZER_DEVICE", "cuda")
WHISPER_MODEL = os.environ.get("WHISPER_MODEL", "large-v3")
SEPARATOR_MODEL = os.environ.get("SEPARATOR_MODEL", "")  # empty = the library's default vocal model
SAMPLE_RATE = 16000  # whisperx.load_audio resamples to 16 kHz
MAX_WORDS_PER_LINE = 8
# CPU threads for the models (ignored on the GPU). Empty = every core.
THREADS = int(os.environ.get("ANALYZER_THREADS") or os.cpu_count() or 4)
if DEVICE == "cpu":
    try:
        import torch

        torch.set_num_threads(THREADS)
    except ImportError:
        pass  # auto-transcribed segments longer than this are split into caption lines

_models: dict = {}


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
    if not vocal:
        raise RuntimeError("Vocal separation produced no vocal stem.")
    return os.path.relpath(vocal if os.path.isabs(vocal) else os.path.join(out_dir, vocal), DATA_DIR)


# ---------- Whisper ----------


def _whisper():
    if "whisper" not in _models:
        import whisperx

        compute = "float16" if DEVICE == "cuda" else "int8"
        _models["whisper"] = whisperx.load_model(WHISPER_MODEL, DEVICE, compute_type=compute, threads=THREADS)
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
    return result["segments"]


def align(segments: list[dict], audio, language: str) -> list[dict]:
    """Forced alignment: the same segments, each with a 'words' list carrying start/end where found."""
    import whisperx

    model, metadata = _aligner(language)
    result = whisperx.align(segments, model, metadata, audio, DEVICE, return_char_alignments=False)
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


def time_lyrics(lyric_words: list[LyricWord], segments: list[dict], audio, language: str, total: float) -> list[dict]:
    """Give each word of the artist's lyrics a start and end time.

    1. Match the pasted words to the aligned transcription to get rough times.
    2. Re-align each pasted line on its own window for exact word times.
    3. Fall back to the rough times wherever alignment finds nothing.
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

    result = []
    for i, w in enumerate(lyric_words):
        start, end = exact[i] or rough_filled[i]
        result.append(
            {
                "line_index": w.line_index,
                "word_index": w.word_index,
                "text": w.text,
                "start_ms": int(round(start * 1000)),
                "end_ms": int(round(max(end, start + 0.05) * 1000)),
                "is_emphasis": w.is_emphasis,
            }
        )
    return result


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


def run_analyze(song: dict, progress) -> dict:
    import whisperx

    lyric_words = parse_lyrics(song["lyrics_text"])
    if not lyric_words:
        raise ValueError("The song has no lyrics to time.")
    audio_file = data_path(song["audio_path"])
    vocals_path = isolate_vocals(song["id"], audio_file, progress, (0.0, 0.45))
    audio = whisperx.load_audio(data_path(vocals_path))
    total = len(audio) / SAMPLE_RATE
    progress.step("Loading Whisper" if "whisper" in _models else "Loading Whisper (first time: downloads ~3 GB)", 0.45, 0.52)
    _whisper()
    progress.step("Listening to the vocals", 0.52, 0.65)
    segments = transcribe(audio, song["language"])
    progress.step("Timing each word", 0.65, 0.85)
    words = time_lyrics(lyric_words, segments, audio, song["language"], total)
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


__all__ = ["run_transcribe", "run_analyze"]
