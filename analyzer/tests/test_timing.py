"""time_lyrics and its helpers, with a stand-in for the forced aligner.

The stand-in knows the true time of every sung word. Like the real aligner, it only finds words whose real position
lies inside the window it's given, and it's thrown off (places nothing) when the window also holds singing that isn't
in its text.
"""
import glob
import json
import os

import pytest

import pipeline
import replay
from lyrics import parse_lyrics

LYRICS = "Turn the lights down low\nWe were made for the night\nHold me close and never let go\nUntil the morning light"


def truth_for(words, starts: dict[int, float], step=0.4, length=0.35):
    out, n = [], {}
    for w in words:
        k = n.get(w.line_index, 0)
        n[w.line_index] = k + 1
        t = starts[w.line_index] + step * k
        out.append((w.text, t, t + length))
    return out


def stand_in_aligner(truth):
    def align(segments, audio, language):
        out = []
        for seg in segments:
            used, ws = set(), []
            for text in seg["text"].split():
                hit = next(
                    (k for k, (tx, s, e) in enumerate(truth) if k not in used and tx == text and seg["start"] - 0.01 <= s and e <= seg["end"] + 0.01),
                    None,
                )
                if hit is None:
                    ws.append({"word": text})
                else:
                    used.add(hit)
                    ws.append({"word": text, "start": truth[hit][1], "end": truth[hit][2]})
            # Other singing inside the window: a real aligner can't be trusted there.
            if any(seg["start"] <= s and e <= seg["end"] for k, (_, s, e) in enumerate(truth) if k not in used):
                ws = [{"word": w["word"]} for w in ws]
            out.append({**seg, "words": ws})
        return out

    return align


@pytest.fixture
def song(monkeypatch):
    """Whisper heard only the first and last lines; the middle two are sung late, after a long instrumental."""
    words = parse_lyrics(LYRICS)
    starts = {0: 2.0, 1: 20.0, 2: 24.0, 3: 28.0}
    truth = truth_for(words, starts)
    monkeypatch.setattr(pipeline, "align", stand_in_aligner(truth))
    segments = [
        {"start": 1.8, "end": 4.0, "text": "Turn the lights down low"},
        {"start": 27.8, "end": 30.0, "text": "Until the morning light"},
    ]
    return words, truth, segments


def at_real_time(result, truth, tolerance_ms=60):
    return sum(abs(r["start_ms"] - t * 1000) <= tolerance_ms for r, (_, t, _) in zip(result, truth))


def test_lines_whisper_missed_are_timed_from_the_lyrics(song):
    words, truth, segments = song
    result = pipeline.time_lyrics(words, segments, None, "en", 40.0)
    assert at_real_time(result, truth) == len(words)
    assert not any(r["guessed"] for r in result)


def test_without_timing_from_the_lyrics_they_were_guessed(song, monkeypatch):
    # The behaviour before _fill_unheard_lines, kept as a test so the reason for it stays visible.
    words, truth, segments = song
    monkeypatch.setattr(pipeline, "_fill_unheard_lines", lambda *a, **k: None)
    result = pipeline.time_lyrics(words, segments, None, "en", 40.0)
    assert at_real_time(result, truth) < len(words)
    assert sum(r["guessed"] for r in result) > 0


def test_no_word_starts_before_the_previous_one_ends(song):
    words, _, segments = song
    result = pipeline.time_lyrics(words, segments, None, "en", 40.0)
    for a, b in zip(result, result[1:]):
        assert b["start_ms"] >= a["end_ms"], (a, b)
        assert b["end_ms"] > b["start_ms"]


def test_no_overlaps_cuts_short_or_moves_after():
    moved = []
    out = pipeline._no_overlaps([(1.0, 1.6), (1.4, 1.9), (1.41, 2.0), (2.5, 2.4), (1.0, 1.2)], moved)
    assert out[0] == (1.0, 1.4)  # cut short where the next starts
    assert out[1] == (1.4, 1.9)  # starts too close to the previous start: moved after it
    assert out[2][0] == pytest.approx(1.9)  # moved 0.49 s after the previous end
    assert out[3] == (2.5, pytest.approx(2.55))  # end before start: given a minimum length
    assert out[4][0] == pytest.approx(2.55)  # far too early: moved after, and reported
    assert [m["word"] for m in moved] == [2, 4]  # both moved more than 0.2 s


def test_fill_gaps_spreads_unknown_words_between_their_neighbours():
    out = pipeline._fill_gaps([(1.0, 1.5), None, None, (4.5, 5.0)], 10.0)
    assert [round(s, 2) for s, _ in out] == [1.0, 1.5, 3.0, 4.5]


def test_a_recorded_run_replays_exactly(song, monkeypatch, tmp_path):
    words, _, segments = song
    # Record the way run_analyze does: trace on, then wrap align so its calls are recorded too.
    trace = {"version": 1, "song_id": "test", "language": "en", "lyrics_text": LYRICS, "whisper_segments": segments, "total": 40.0}
    stand_in = pipeline.align

    def recording_align(segs, audio, language):
        res = stand_in(segs, audio, language)
        trace.setdefault("align_calls", []).append(
            {"request": [{k: s[k] for k in ("start", "end", "text")} for s in segs], "response": [{"words": s["words"]} for s in res]}
        )
        return res

    monkeypatch.setattr(pipeline, "align", recording_align)
    monkeypatch.setattr(pipeline, "_trace", trace)
    result = pipeline.time_lyrics(words, segments, None, "en", 40.0)
    trace["result"] = [{"start_ms": w["start_ms"], "end_ms": w["end_ms"]} for w in result]
    assert set(trace["sources"]) <= {"line", "heard", "lyrics", "spread"}
    monkeypatch.setattr(pipeline, "_trace", None)

    path = tmp_path / "trace.json"
    path.write_text(json.dumps(trace))
    assert replay.main([str(path), "--check"]) == 0
    assert "Where each line landed" in replay.report(trace)


def test_replay_says_when_a_question_was_not_recorded():
    trace = {"lyrics_text": "One two", "whisper_segments": [{"start": 0.0, "end": 1.0, "text": "One two"}], "language": "en", "total": 2.0, "align_calls": []}
    with pytest.raises(replay.NotRecorded):
        replay.replay(trace)


# Real songs: debug files copied into tests/fixtures replay to the same result. When a change is meant to move
# words, re-analyse the song with the new code and replace its fixture.
FIXTURES = sorted(glob.glob(os.path.join(os.path.dirname(__file__), "fixtures", "*.json")))


@pytest.mark.parametrize("path", FIXTURES, ids=[os.path.basename(p) for p in FIXTURES])
def test_real_song_fixture_replays(path):
    with open(path, encoding="utf-8") as f:
        trace = json.load(f)
    again = replay.replay(trace)
    assert [(w["start_ms"], w["end_ms"]) for w in again] == [(w["start_ms"], w["end_ms"]) for w in trace["result"]]


def test_debug_files_keep_the_latest_few_per_song(monkeypatch, tmp_path):
    monkeypatch.setattr(pipeline, "DATA_DIR", str(tmp_path))
    folder = tmp_path / "debug"
    folder.mkdir()
    for n in range(7):
        (folder / f"song1-20260101-00000{n}.json").write_text("{}")
    (folder / "song2-20260101-000000.json").write_text("{}")
    monkeypatch.setattr(pipeline, "_trace", {"song_id": "song1"})
    pipeline._save_trace("song1")
    kept = sorted(p.name for p in folder.iterdir())
    assert len([k for k in kept if k.startswith("song1-")]) == pipeline.DEBUG_KEEP
    assert "song2-20260101-000000.json" in kept  # other songs' files are left alone
    assert "song1-20260101-000000.json" not in kept  # the oldest went
