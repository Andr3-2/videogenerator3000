"""words_from_line_times: word times from a lyrics file's line times ("Use the file's timing")."""
import pytest

import pipeline
from lyrics import parse_lyrics

LYRICS = "I *know* you\nGo"


def test_words_share_their_line_by_length():
    words = pipeline.words_from_line_times(parse_lyrics(LYRICS), [{"startMs": 1000, "endMs": 2000}, {"startMs": 3000, "endMs": 3500}], 60.0)
    # Exact shares: I = 2/11, know = 5/11, you = 4/11 of the second.
    assert [w["start_ms"] for w in words[:3]] == [1000, 1182, 1636]
    assert words[2]["end_ms"] == 2000
    assert words[1]["is_emphasis"] and not any(w["guessed"] for w in words)
    assert (words[3]["start_ms"], words[3]["end_ms"]) == (3000, 3500)


def test_times_stay_inside_the_song_and_never_overlap():
    words = pipeline.words_from_line_times(parse_lyrics(LYRICS), [{"startMs": 1000, "endMs": 2500}, {"startMs": 2000, "endMs": 9000}], 4.0)
    assert words[-1]["end_ms"] <= 4000
    for a, b in zip(words, words[1:]):
        assert a["end_ms"] <= b["start_ms"]


def test_a_count_that_doesnt_match_the_lines_is_refused():
    with pytest.raises(ValueError):
        pipeline.words_from_line_times(parse_lyrics(LYRICS), [{"startMs": 0, "endMs": 1000}], 60.0)
