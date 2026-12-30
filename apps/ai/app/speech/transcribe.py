"""Writes down what is said in one recording. Runs as a program of its own.

The recording comes in through stdin and stays in memory. This program cannot write
files, gets no secrets, and opens no connections. The system stops it when it uses too
much memory or time. Everything that it had in memory is gone when it ends. It is started
by listening.py, and answers with one line of JSON.

From `app` it uses only the limits. It is started without that folder, so it adds it.
"""

import io
import json
import re
import sys
import wave
from pathlib import Path
from typing import Any

sys.path.append(str(Path(__file__).parents[2]))
from app.speech.safety import limit, stay_offline  # noqa: E402

RATE = 16_000
MAX_SECONDS = 60
SPARE_SECONDS = 1  # The browser stops at 60 seconds, but not to the millisecond.
MIN_SECONDS = 0.3
MAX_BYTES = 44 + (MAX_SECONDS + SPARE_SECONDS) * RATE * 2
# Only a microphone that is switched off is below this. Some real voices are at 0.002, so
# the voice detector decides about everything else.
SILENCE = 0.0005
MAX_LETTERS = 4000
FILES = ("config.json", "model.bin", "tokenizer.json", "vocabulary.txt")
LANGUAGES = ("en", "hi")
JUNK = re.compile(r"[\x00-\x1f\x7f\ufffd\ufffe\uffff]+")


class ProblemError(Exception):
    """A reason that the person can understand. The words are in Node.js."""


def samples_of(recording: bytes) -> Any:
    """Accepts one simple format only, so no decoder has to open unknown data."""
    import numpy as np

    if len(recording) > MAX_BYTES:
        raise ProblemError("too-long")
    try:
        with wave.open(io.BytesIO(recording)) as sound:
            shape = (sound.getnchannels(), sound.getsampwidth(), sound.getframerate())
            if shape != (1, 2, RATE):
                raise ProblemError("damaged")
            frames = sound.readframes(sound.getnframes())
    except (wave.Error, EOFError) as error:
        raise ProblemError("damaged") from error
    samples = np.frombuffer(frames[: len(frames) // 2 * 2], "<i2").astype(np.float32)
    samples /= 32768
    if len(samples) < MIN_SECONDS * RATE or np.abs(samples).max() < SILENCE:
        raise ProblemError("silence")
    return samples


def write_down(samples: Any, folder: Path, language: str, threads: int) -> dict[str, str]:
    if not all((folder / name).is_file() for name in FILES):
        raise ProblemError("model-missing")
    # Here and not above, so that the limits are set before these are loaded.
    from faster_whisper import WhisperModel

    model = WhisperModel(
        str(folder),
        device="cpu",
        compute_type="int8",
        cpu_threads=threads,
        local_files_only=True,
    )

    def listen(chosen: str | None) -> Any:
        return model.transcribe(
            samples,
            language=chosen,
            beam_size=5,
            # Leaves out the parts without a voice. Whisper likes to invent words there.
            vad_filter=True,
            # One try only. Whisper would try up to five times more when a text seems to
            # repeat itself, which took one of our recordings over the time limit.
            temperature=0.0,
            # Against "om om om om", which it once wrote until the end instead.
            no_repeat_ngram_size=6,
            # Otherwise one mistake can repeat itself until the end.
            condition_on_previous_text=False,
        )

    parts, info = listen(None if language == "auto" else language)
    if info.language not in LANGUAGES:
        # We know two languages. Hindi often looks like Urdu, which has other letters.
        chances = dict(info.all_language_probs or [])
        parts, info = listen(max(LANGUAGES, key=lambda one: chances.get(one, 0.0)))
    # The work happens here, part by part.
    text = JUNK.sub(" ", " ".join(part.text.strip() for part in parts)).strip()
    if not any(letter.isalnum() for letter in text):
        raise ProblemError("silence")
    return {"text": text[:MAX_LETTERS], "language": info.language}


def say(line: dict[str, str]) -> None:
    sys.stdout.buffer.write(json.dumps(line).encode() + b"\n")


def main() -> None:
    folder, language, megabytes, seconds, threads = sys.argv[1:]
    limit(int(megabytes), int(seconds), int(threads))
    stay_offline()
    try:
        recording = sys.stdin.buffer.read(MAX_BYTES + 1)
        say(write_down(samples_of(recording), Path(folder), language, int(threads)))
    except ProblemError as problem:
        say({"problem": str(problem)})
    except MemoryError:
        say({"problem": "too-hard"})


if __name__ == "__main__":
    main()
