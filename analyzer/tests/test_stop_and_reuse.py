"""Stopping a job from the app (progress.py) and reusing separated vocals (pipeline.reusable_vocals)."""
import pytest

import pipeline
import progress


class FakeDb:
    def __init__(self):
        self.current = True
        self.writes = []

    def job_is_current(self, song_id, token):
        return self.current

    def set_progress(self, song_id, stage, value, token=None):
        self.writes.append((stage, value))


@pytest.fixture
def fake_db(monkeypatch):
    db = FakeDb()
    monkeypatch.setattr(progress, "db", db)
    return db


def test_a_running_job_keeps_going(fake_db):
    p = progress.Progress("song", "token")
    p.step("Separating vocals", 0.0, 0.5)
    p.within(0.5)
    assert fake_db.writes[0] == ("Separating vocals", 0.0)


def test_each_step_is_timed(fake_db, capsys):
    with progress.Progress("song", "token") as p:
        p.step("Separating vocals", 0.0, 0.5)
        p.step("Lyrics", 0.5, 1.0)
    assert [stage for stage, _ in p.timings] == ["Separating vocals", "Lyrics"]
    assert all(secs >= 0 for _, secs in p.timings)
    assert "Timings: Separating vocals" in capsys.readouterr().out


def test_a_stopped_job_stops_at_its_next_step(fake_db):
    p = progress.Progress("song", "token")
    p.step("Separating vocals", 0.0, 0.5)
    fake_db.current = False
    with pytest.raises(progress.JobStopped):
        p.step("Loading Whisper", 0.5, 0.6)


def test_a_stopped_job_stops_within_a_step(fake_db, monkeypatch):
    p = progress.Progress("song", "token")
    p.step("Separating vocals", 0.0, 0.5)
    fake_db.current = False
    monkeypatch.setattr(progress, "CHECK_EVERY_S", 0.0)  # the next update checks straight away
    with pytest.raises(progress.JobStopped):
        p.within(0.3)


def test_a_check_that_fails_keeps_the_job_going(fake_db):
    def broken(*_):
        raise RuntimeError("database away")

    fake_db.job_is_current = broken
    p = progress.Progress("song", "token")
    p.step("Separating vocals", 0.0, 0.5)  # no exception


def test_vocals_from_before_are_reused(tmp_path, monkeypatch):
    monkeypatch.setattr(pipeline, "DATA_DIR", str(tmp_path))
    (tmp_path / "vocals").mkdir()
    (tmp_path / "vocals" / "s_vocals.wav").write_bytes(b"RIFF....")
    assert pipeline.reusable_vocals({"vocals_path": "vocals/s_vocals.wav"}) == "vocals/s_vocals.wav"


def test_vocals_are_separated_again_when_missing_or_empty(tmp_path, monkeypatch):
    monkeypatch.setattr(pipeline, "DATA_DIR", str(tmp_path))
    (tmp_path / "vocals").mkdir()
    (tmp_path / "vocals" / "empty.wav").write_bytes(b"")
    assert pipeline.reusable_vocals({"vocals_path": None}) is None
    assert pipeline.reusable_vocals({"vocals_path": "vocals/gone.wav"}) is None
    assert pipeline.reusable_vocals({"vocals_path": "vocals/empty.wav"}) is None
    assert pipeline.reusable_vocals({"vocals_path": "../outside.wav"}) is None
