"""Notices when the worker is alive but does not work any more.

This is not only theory. If Redis goes away in the middle of a job, Celery connects again
afterwards, but sometimes never asks for the next job. A fresh start always helps, and
costs nothing: MongoDB knows what is unfinished.
"""

import asyncio
import time
from pathlib import Path

# The job itself touches this file. So it says the truth, whatever Celery believes.
BUSY_FILE = Path("/tmp/worker-busy")  # noqa: S108 - it is empty and only ours
BUSY_SECONDS = 3
STUCK_SECONDS = 30


async def show_work(file: Path = BUSY_FILE) -> None:
    """Runs beside a job until it is cancelled."""
    while True:
        file.touch()  # noqa: ASYNC240 - an empty file, this takes no time
        await asyncio.sleep(BUSY_SECONDS)


def is_busy(file: Path = BUSY_FILE) -> bool:
    try:
        return time.time() - file.stat().st_mtime < 3 * BUSY_SECONDS
    except FileNotFoundError:
        return False


class Watchdog:
    def __init__(self, limit: float = STUCK_SECONDS) -> None:
        self._limit = limit
        self._idle_since: float | None = None

    def is_stuck(self, waiting: int, is_busy: bool, now: float) -> bool:
        """True if jobs have been waiting for a while and nobody has worked."""
        if waiting == 0 or is_busy:
            self._idle_since = None
            return False
        if self._idle_since is None:
            self._idle_since = now
        return now - self._idle_since >= self._limit
