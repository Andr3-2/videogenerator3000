"""Reports how far a job has got, so the app can show a percentage and the current step.

Each step owns a slice of the bar (e.g. vocals 0-60%). Inside a step, the progress bars that the
libraries already draw with tqdm (vocal separation, model downloads) move the bar within that slice.

It also notices when the job was stopped from the app (Stop on the song clears its job token): the next
progress update raises JobStopped, which ends the job wherever it is.
"""
import threading
import time

import tqdm.std as _tqdm

import db

_current: "Progress | None" = None
_lock = threading.Lock()
_original_update = _tqdm.tqdm.update

CHECK_EVERY_S = 1.0  # how often a running job asks whether it was stopped


class JobStopped(Exception):
    """The song's job was stopped from the app, or replaced by a newer one."""


def _hooked_update(self, n=1):
    result = _original_update(self, n)
    job = _current
    if job is not None and self.total:
        job.within(self.n / self.total)
    return result


# Every tqdm bar in the process now reports to the running job (one job runs at a time).
_tqdm.tqdm.update = _hooked_update


class Progress:
    def __init__(self, song_id: str, token: str | None = None):
        self.song_id = song_id
        self.token = token
        self.stage = ""
        self.start = 0.0
        self.end = 0.0
        self.value = 0.0
        self._written = (None, -1.0, 0.0)  # stage, value, time
        self._checked = 0.0
        # How long each step took, in seconds, in order: printed when the job ends, so slow stages can be found.
        self.timings: list[tuple[str, float]] = []
        self._stage_at = time.monotonic()

    def __enter__(self):
        global _current
        with _lock:
            _current = self
        return self

    def __exit__(self, *exc):
        global _current
        with _lock:
            _current = None
        self._close_stage()
        if self.timings:
            print("Timings: " + ", ".join(f"{stage} {secs:.1f} s" for stage, secs in self.timings) + f" (total {sum(t for _, t in self.timings):.1f} s)")
        return False

    def _close_stage(self):
        now = time.monotonic()
        if self.stage:
            self.timings.append((self.stage, now - self._stage_at))
        self._stage_at = now

    def step(self, stage: str, start: float, end: float):
        """Start a step that fills the bar from `start` to `end` (fractions of the whole job)."""
        self.check(force=True)
        self._close_stage()
        self.stage, self.start, self.end = stage, start, end
        self._set(start, force=True)

    def within(self, fraction: float):
        """Progress inside the current step, 0..1. Never moves the bar backwards."""
        fraction = min(max(fraction, 0.0), 1.0)
        self._set(self.start + (self.end - self.start) * fraction)

    def check(self, force: bool = False):
        """Raise JobStopped if the app stopped this job (asked at most once a second)."""
        now = time.monotonic()
        if not force and now - self._checked < CHECK_EVERY_S:
            return
        self._checked = now
        try:
            current = db.job_is_current(self.song_id, self.token)
        except Exception as err:  # can't tell: keep going
            print(f"Could not check the job: {err}")
            return
        if not current:
            raise JobStopped(f"Stopped from the app ({self.song_id})")

    def _set(self, value: float, force: bool = False):
        self.check()
        value = max(value, self.value)  # several bars per step (e.g. downloads) must not jump back
        self.value = value
        stage, last, at = self._written
        now = time.monotonic()
        # Write at most twice a second, or when the step changes.
        if force or stage != self.stage or (value - last >= 0.01 and now - at >= 0.5):
            try:
                db.set_progress(self.song_id, self.stage, round(value, 4), self.token)
                self._written = (self.stage, value, now)
            except Exception as err:  # progress is nice to have; never fail the job over it
                print(f"Could not save progress: {err}")
