"""A program that is started before it is needed, so that nobody waits for its model.

While a person still speaks, the program that will write down the words loads its model.
It has no data yet: it waits for its input. Each one is used once and then ends, as
before. One that nobody needs ends after a few minutes.
"""

import asyncio
import contextlib
from asyncio.subprocess import DEVNULL, PIPE, Process
from collections.abc import Mapping, Sequence

KEEP_SECONDS = 180


class Spare:
    def __init__(self, keep_seconds: float = KEEP_SECONDS) -> None:
        self._keep_seconds = keep_seconds
        self._waiting: Process | None = None
        self._timer: asyncio.Task[None] | None = None
        self._lock = asyncio.Lock()

    async def prepare(self, program: Sequence[str], env: Mapping[str, str]) -> None:
        async with self._lock:
            if self._waiting is None or self._waiting.returncode is not None:
                self._waiting = await start(program, env)
            if self._timer:
                self._timer.cancel()
            self._timer = asyncio.create_task(self._end_later())

    async def take(self, program: Sequence[str], env: Mapping[str, str]) -> Process:
        """The one that waits, or a new one."""
        async with self._lock:
            process, self._waiting = self._waiting, None
        if process and process.returncode is None:
            return process
        return await start(program, env)

    async def release(self) -> None:
        async with self._lock:
            process, self._waiting = self._waiting, None
        if process:
            await end(process)

    async def _end_later(self) -> None:
        await asyncio.sleep(self._keep_seconds)
        await self.release()


async def start(program: Sequence[str], env: Mapping[str, str]) -> Process:
    return await asyncio.create_subprocess_exec(
        *program,
        env=env,
        stdin=PIPE,
        stdout=PIPE,
        stderr=DEVNULL,  # It could contain what was said.
    )


async def end(process: Process) -> None:
    if process.returncode is None:
        with contextlib.suppress(ProcessLookupError):  # It ended at this very moment.
            process.kill()
        await process.wait()
