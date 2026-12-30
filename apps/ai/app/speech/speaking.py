"""Starts a separate program for each answer that is read aloud, and stops it in time."""

import asyncio
import json
import sys
from collections.abc import AsyncGenerator, Sequence
from dataclasses import dataclass
from pathlib import Path

from pydantic import TypeAdapter, ValidationError

from app.contracts import SpokenSentence, VoiceDone, VoiceFailed, VoiceSound
from app.speech.listening import ENVIRONMENT

SPEAK = Path(__file__).with_name("speak.py")
# One line is one sentence. Half a minute of sound needs 2 MB.
MAX_LINE_BYTES = 9_000_000

type Event = VoiceSound | VoiceDone | VoiceFailed
EVENT: TypeAdapter[Event] = TypeAdapter(Event)


@dataclass(frozen=True)
class Speaker:
    folder: Path
    # The longest answer takes about five minutes, and more during another answer.
    seconds: float = 900
    # Linux counts what a program reserves. It really uses 0.4 GB.
    megabytes: int = 4000
    threads: int = 4  # Alone, two are as fast. During an answer, four are faster.
    # Tests put other programs here, for example one that never ends.
    program: Sequence[str] = (sys.executable, "-I", str(SPEAK))

    async def speak(self, sentences: Sequence[SpokenSentence]) -> AsyncGenerator[Event]:
        """Gives each sentence as soon as it is ready, and at the end how it went."""
        deadline = asyncio.get_running_loop().time() + self.seconds
        limits = (self.megabytes, max(1, round(self.seconds)), self.threads)
        process = await asyncio.create_subprocess_exec(
            *(*self.program, str(self.folder), *map(str, limits)),
            env=ENVIRONMENT,
            stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.DEVNULL,  # It could contain what is said.
            limit=MAX_LINE_BYTES,
        )
        assert process.stdin and process.stdout  # noqa: S101 - for the type checker.
        try:
            async with asyncio.timeout_at(deadline):
                process.stdin.write(
                    json.dumps([s.model_dump() for s in sentences]).encode()
                )
                await process.stdin.drain()
                process.stdin.close()
            while True:
                async with asyncio.timeout_at(deadline):
                    event = understand(await process.stdout.readline())
                yield event
                if not isinstance(event, VoiceSound):
                    return
        except (TimeoutError, ValueError, ConnectionError):  # Or a line without an end.
            yield VoiceFailed(type="failed", reason="too-hard")
        finally:
            # Also when the person presses Stop, or this service ends.
            if process.returncode is None:
                process.kill()
                await process.wait()


def understand(line: bytes) -> Event:
    """Trusts nothing: the program may have ended in the middle."""
    try:
        return EVENT.validate_json(line)
    except ValidationError:
        return VoiceFailed(type="failed", reason="too-hard")
