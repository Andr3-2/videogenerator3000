"""Reports how far a job has got, so the app can show a percentage and the current step.

Each step owns a slice of the bar (e.g. vocals 0-60%). Inside a step, the progress bars that the
libraries already draw with tqdm (vocal separation, model downloads) move the bar within that slice.
"""
import threading
import time

import tqdm.std as _tqdm

import db

_current: "Progress | None" = None
_lock = threading.Lock()
_original_update = _tqdm.tqdm.update


def _hooked_update(self, n=1):
    result = _original_update(self, n)
    job = _current
    if job is not None and self.total:
        job.within(self.n / self.total)
    return result


# Every tqdm bar in the process now reports to the running job (one job runs at a time).
_tqdm.tqdm.update = _hooked_update


class Progress:
    def __init__(self, song_id: str):
        self.song_id = song_id
        self.stage = ""
        self.start = 0.0
        self.end = 0.0
        self.value = 0.0
        self._written = (None, -1.0, 0.0)  # stage, value, time

    def __enter__(self):
        global _current
        with _lock:
            _current = self
        return self

    def __exit__(self, *exc):
        global _current
        with _lock:
            _current = None
        return False

    def step(self, stage: str, start: float, end: float):
        """Start a step that fills the bar from `start` to `end` (fractions of the whole job)."""
        self.stage, self.start, self.end = stage, start, end
        self._set(start, force=True)

    def within(self, fraction: float):
        """Progress inside the current step, 0..1. Never moves the bar backwards."""
        fraction = min(max(fraction, 0.0), 1.0)
        self._set(self.start + (self.end - self.start) * fraction)

    def _set(self, value: float, force: bool = False):
        value = max(value, self.value)  # several bars per step (e.g. downloads) must not jump back
        self.value = value
        stage, last, at = self._written
        now = time.monotonic()
        # Write at most twice a second, or when the step changes.
        if force or stage != self.stage or (value - last >= 0.01 and now - at >= 0.5):
            try:
                db.set_progress(self.song_id, self.stage, round(value, 4))
                self._written = (self.stage, value, now)
            except Exception as err:  # progress is nice to have; never fail the job over it
                print(f"Could not save progress: {err}")
