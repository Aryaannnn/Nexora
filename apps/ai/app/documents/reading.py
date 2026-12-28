"""Starts a separate program for each file, and stops it when it takes too much."""

import asyncio
import json
import os
import sys
from collections.abc import Sequence
from dataclasses import dataclass, field
from pathlib import Path
from typing import Literal, get_args

Problem = Literal[
    "scanned", "locked", "damaged", "empty", "too-many-pages", "too-much-text", "too-hard"
]

EXTRACT = Path(__file__).with_name("extract.py")
# JSON writes a letter such as "é" with six bytes. This is far more than two million
# letters need, and stops a program that never stops writing.
MAX_OUTPUT_BYTES = 30_000_000

# Our secrets are in the environment. A bad file must not get them. Windows cannot start
# a program without this one name.
EMPTY_ENVIRONMENT = {k: v for k, v in os.environ.items() if k.upper() == "SYSTEMROOT"}


@dataclass(frozen=True)
class Reading:
    pages: list[str] = field(default_factory=list)
    problem: Problem | None = None


@dataclass(frozen=True)
class DocumentReader:
    folder: Path
    seconds: float = 120
    megabytes: int = 512
    # Tests put other programs here, for example one that never ends.
    program: Sequence[str] = (sys.executable, "-I", str(EXTRACT))

    async def read(self, document_id: str, kind: str) -> Reading:
        """`document_id` is a checked UUID, so it cannot point out of the folder."""
        path = self.folder / document_id
        if not path.is_file():
            return Reading(problem="damaged")
        limits = (str(self.megabytes), str(max(1, round(self.seconds))))
        process = await asyncio.create_subprocess_exec(
            *(*self.program, str(path), kind, *limits),
            env=EMPTY_ENVIRONMENT,
            stdin=asyncio.subprocess.DEVNULL,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.DEVNULL,  # It could contain text of the document.
        )
        try:
            async with asyncio.timeout(self.seconds):
                output = await read_output(process)
                await process.wait()
        except (TimeoutError, TooMuchOutputError):
            return Reading(problem="too-hard")
        finally:
            # Also when the person deletes the document, or this service stops.
            if process.returncode is None:
                process.kill()
                await process.wait()
        return understand(output)


class TooMuchOutputError(Exception):
    pass


async def read_output(process: asyncio.subprocess.Process) -> bytes:
    if process.stdout is None:
        raise RuntimeError("the output is not connected")
    output = bytearray()
    while piece := await process.stdout.read(65536):
        output += piece
        if len(output) > MAX_OUTPUT_BYTES:
            raise TooMuchOutputError
    return bytes(output)


def understand(output: bytes) -> Reading:
    """Trusts nothing: the program may have ended in the middle of a line."""
    pages: list[str] = []
    try:
        for line in output.splitlines():
            said = json.loads(line)
            if "problem" not in said:
                pages.append(str(said["text"]))
                continue
            problem = said["problem"]
            if problem is None:
                return Reading(pages)
            if problem in get_args(Problem):
                return Reading(problem=problem)
            break
    except (ValueError, KeyError, TypeError):
        pass
    return Reading(problem="too-hard")
