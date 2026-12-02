"""Small helpers around the Postgres tables the analyzer reads and writes."""
import json
import os

import psycopg

DATABASE_URL = os.environ.get("DATABASE_URL", "postgres://vg:vg@localhost:5432/vg")


def connect():
    return psycopg.connect(DATABASE_URL, autocommit=True)


def get_song(song_id: str) -> dict | None:
    with connect() as conn, conn.cursor() as cur:
        cur.execute(
            "select id, title, audio_path, language, lyrics_text, lyrics_source, vocals_path from songs where id = %s",
            (song_id,),
        )
        row = cur.fetchone()
        if not row:
            return None
        keys = ["id", "title", "audio_path", "language", "lyrics_text", "lyrics_source", "vocals_path"]
        return dict(zip(keys, row))


# Writes for a transcribe/analyze job only apply while it's still the song's job: Stop in the app clears the token
# (analysis_job), and a new job replaces it. "is not distinct from" also matches jobs queued before tokens existed.
_MINE = "analysis_job is not distinct from %s"


def job_is_current(song_id: str, token: str | None) -> bool:
    with connect() as conn, conn.cursor() as cur:
        cur.execute(f"select 1 from songs where id = %s and {_MINE}", (song_id, token))
        return cur.fetchone() is not None


def set_status(song_id: str, status: str, error: str | None = None, token: str | None = None):
    with connect() as conn:
        conn.execute(
            f"""update songs set analysis_status = %s, analysis_error = %s, analysis_stage = null, analysis_job = null,
                updated_at = now() where id = %s and {_MINE}""",
            (status, error, song_id, token),
        )


def set_progress(song_id: str, stage: str, progress: float, token: str | None = None):
    with connect() as conn:
        conn.execute(
            f"update songs set analysis_stage = %s, analysis_progress = %s where id = %s and {_MINE}",
            (stage, progress, song_id, token),
        )


def save_transcript(song_id: str, lyrics_text: str, duration_ms: int, vocals_path: str, token: str | None = None):
    with connect() as conn:
        conn.execute(
            f"""update songs set lyrics_text = %s, lyrics_source = 'transcribed', duration_ms = %s,
               vocals_path = %s, analysis_status = 'awaiting_review', analysis_error = null,
               analysis_progress = 1, analysis_stage = null, analysis_job = null, updated_at = now()
               where id = %s and {_MINE}""",
            (lyrics_text, duration_ms, vocals_path, song_id, token),
        )


def save_analysis(song_id: str, words: list[dict], beats_ms: list[int], downbeats_ms: list[int], bpm: float | None,
                  duration_ms: int, vocals_path: str, token: str | None = None):
    """Replace the song's word timings and beat grid in one transaction, then mark it ready. Nothing changes if the
    job was stopped meanwhile (the song row is locked first, so Stop can't slip in between)."""
    with psycopg.connect(DATABASE_URL) as conn:
        with conn.transaction():
            mine = conn.execute(f"select 1 from songs where id = %s and {_MINE} for update", (song_id, token)).fetchone()
            if not mine:
                return
            conn.execute("delete from song_words where song_id = %s", (song_id,))
            with conn.cursor() as cur:
                cur.executemany(
                    """insert into song_words (song_id, line_index, word_index, text, start_ms, end_ms, is_emphasis, guessed)
                       values (%s, %s, %s, %s, %s, %s, %s, %s)""",
                    [
                        (song_id, w["line_index"], w["word_index"], w["text"], w["start_ms"], w["end_ms"], w["is_emphasis"], w.get("guessed", False))
                        for w in words
                    ],
                )
            conn.execute(
                """insert into song_beats (song_id, bpm, beats_ms, downbeats_ms) values (%s, %s, %s, %s)
                   on conflict (song_id) do update set bpm = excluded.bpm, beats_ms = excluded.beats_ms,
                   downbeats_ms = excluded.downbeats_ms""",
                (song_id, bpm, json.dumps(beats_ms), json.dumps(downbeats_ms)),
            )
            conn.execute(
                """update songs set analysis_status = 'ready', analysis_error = null, duration_ms = %s,
                   vocals_path = %s, analysis_progress = 1, analysis_stage = null, analysis_job = null, updated_at = now() where id = %s""",
                (duration_ms, vocals_path, song_id),
            )


def set_realign(song_id: str, line_index: int, status: str, error: str | None = None):
    """The state of a line re-align, which the timing editor shows."""
    state = {"lineIndex": line_index, "status": status}
    if error:
        state["error"] = error
    with connect() as conn:
        conn.execute("update songs set realign = %s where id = %s", (json.dumps(state), song_id))


def save_realign(song_id: str, line_index: int, words: list[dict]):
    """New times for one line's words (they count as checked), then mark the re-align done."""
    with psycopg.connect(DATABASE_URL) as conn:
        with conn.transaction():
            for w in words:
                conn.execute(
                    """update song_words set start_ms = %s, end_ms = %s, guessed = false
                       where song_id = %s and line_index = %s and word_index = %s""",
                    (w["start_ms"], w["end_ms"], song_id, line_index, w["word_index"]),
                )
            conn.execute(
                "update songs set realign = %s where id = %s",
                (json.dumps({"lineIndex": line_index, "status": "done"}), song_id),
            )
