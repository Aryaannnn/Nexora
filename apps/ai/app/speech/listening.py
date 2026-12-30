"""Starts a separate program for each recording, and stops it when it takes too much."""

import asyncio
import json
import os
import sys
from collections.abc import Sequence
from dataclasses import dataclass, field
from pathlib import Path
from typing import Literal, get_args

from app.speech.spare import Spare, end

Language = Literal["auto", "en", "hi"]
Problem = Literal["silence", "damaged", "too-long", "model-missing", "too-hard"]

TRANSCRIBE = Path(__file__).with_name("transcribe.py")
MAX_OUTPUT_BYTES = 100_000

# Our secrets are in the environment, and this program does not need them. Windows cannot
# start a program without the first name. The next ones switch off every download, and the
# reports that onnxruntime, which runs models, sends to Microsoft by default. The last
# ones save memory.
ENVIRONMENT = {
    **{k: v for k, v in os.environ.items() if k.upper() == "SYSTEMROOT"},
    **{"HF_HUB_OFFLINE": "1", "HF_HUB_DISABLE_TELEMETRY": "1", "HOME": "/nonexistent"},
    **{"ORT_DISABLE_TELEMETRY": "1"},
    **{"MALLOC_ARENA_MAX": "2", "OPENBLAS_NUM_THREADS": "1"},
    # Threads that wait let others work. Otherwise it takes twice as long while the chat
    # model is writing an answer.
    **{"OMP_WAIT_POLICY": "PASSIVE", "KMP_BLOCKTIME": "0"},
}


@dataclass(frozen=True)
class Heard:
    text: str = ""
    language: Literal["en", "hi"] = "en"
    problem: Problem | None = None


@dataclass(frozen=True)
class Listener:
    folder: Path
    # A whole minute of Hindi needs 50 to 75 seconds, and more during an answer.
    seconds: float = 180
    # Linux counts what a program reserves. "small" reserves 3.2 GB and uses 0.8 GB.
    megabytes: int = 5000
    threads: int = 2  # More are hardly faster, and much slower during an answer.
    # Tests put other programs here, for example one that never ends.
    program: Sequence[str] = (sys.executable, "-I", str(TRANSCRIBE))
    spare: Spare = field(default_factory=Spare)

    async def listen(self, recording: bytes, language: Language) -> Heard:
        """The recording goes from our memory into the memory of the program."""
        process = await self.spare.take(self._command(), ENVIRONMENT)
        try:
            async with asyncio.timeout(self.seconds):
                output, _ = await process.communicate(
                    f"{language}\n".encode() + recording
                )
        except TimeoutError:
            return Heard(problem="too-hard")
        finally:
            # Also when the person presses Cancel, or this service stops.
            await end(process)
        return understand(output)

    def _command(self) -> tuple[str, ...]:
        limits = (self.megabytes, max(1, round(self.seconds)), self.threads)
        return (*self.program, str(self.folder), *map(str, limits))

    async def prepare(self) -> None:
        """Somebody is speaking, so a recording will come soon."""
        await self.spare.prepare(self._command(), ENVIRONMENT)


def understand(output: bytes) -> Heard:
    """Trusts nothing: the program may have ended in the middle."""
    try:
        said = json.loads(output[:MAX_OUTPUT_BYTES])
        if said.get("problem") in get_args(Problem):
            return Heard(problem=said["problem"])
        text, language = said["text"], said["language"]
        if isinstance(text, str) and text and language in {"en", "hi"}:
            return Heard(text, language)
    except (ValueError, KeyError, TypeError, AttributeError):
        pass
    return Heard(problem="too-hard")
