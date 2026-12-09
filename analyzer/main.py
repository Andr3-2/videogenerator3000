"""GPU analyzer: listens on the "analysis" queue for transcribe / analyze / realign jobs."""
import asyncio
import os
import signal
import traceback

from bullmq import Worker

import db
import pipeline
from progress import JobStopped, Progress

REDIS_URL = os.environ.get("REDIS_URL", "redis://localhost:6379")


def _run(kind: str, song_id: str, data: dict):
    song = db.get_song(song_id)
    if not song:
        print(f"Song {song_id} no longer exists; skipping.")
        return
    if kind == "realign":
        # One line, a few seconds of audio: no progress bar, and the song stays ready.
        line = int(data["lineIndex"])
        db.set_realign(song_id, line, "running")
        try:
            words = pipeline.run_realign(song, line, int(data["startMs"]), int(data["endMs"]))
        except Exception as err:
            db.set_realign(song_id, line, "failed", (str(err).strip().splitlines() or ["Re-align failed."])[0][:300])
            return
        db.save_realign(song_id, line, words)
        return
    token = data.get("token")
    with Progress(song_id, token) as progress:
        progress.check(force=True)  # stopped while waiting in line
        if kind == "transcribe":
            out = pipeline.run_transcribe(song, progress)
            db.save_transcript(song_id, out["lyrics_text"], out["duration_ms"], out["vocals_path"], token)
        elif kind == "analyze":
            out = pipeline.run_analyze(song, progress, data.get("lineTimes"))
            db.save_analysis(
                song_id, out["words"], out["beats_ms"], out["downbeats_ms"], out["bpm"], out["duration_ms"], out["vocals_path"], token
            )
        else:
            raise ValueError(f"Unknown job kind: {kind}")


async def process(job, token):
    song_id = job.data["songId"]
    kind = job.data.get("kind", job.name)
    print(f"[{kind}] {song_id} started")
    try:
        # Heavy GPU work runs in a thread so the event loop keeps renewing the job lock.
        await asyncio.to_thread(_run, kind, song_id, job.data)
        print(f"[{kind}] {song_id} done")
    except JobStopped:
        pipeline._free_gpu()
        print(f"[{kind}] {song_id} stopped from the app")  # the app already put the song back; not a failure
    except Exception as err:
        traceback.print_exc()
        message = str(err).strip().splitlines()[0][:300] if str(err).strip() else type(err).__name__
        db.set_status(song_id, "failed", message, job.data.get("token"))
        raise


async def main():
    stop = asyncio.Event()
    loop = asyncio.get_running_loop()
    for sig in (signal.SIGINT, signal.SIGTERM):
        loop.add_signal_handler(sig, stop.set)

    # One job at a time: the GPU is the bottleneck. Long lock so slow songs aren't handed out twice.
    worker = Worker(
        "analysis",
        process,
        {"connection": REDIS_URL, "concurrency": 1, "lockDuration": 300000},
    )
    print(f"Analyzer ready on {pipeline.DEVICE} (whisper {pipeline.WHISPER_MODEL}); waiting for jobs.")
    await stop.wait()
    await worker.close()


if __name__ == "__main__":
    asyncio.run(main())
