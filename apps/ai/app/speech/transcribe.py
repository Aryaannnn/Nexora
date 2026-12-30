"""Writes down what is said in one recording. Runs as a program of its own.

The recording comes in through stdin and stays in memory. This program cannot write
files, gets no secrets, and opens no connections. The system stops it when it uses too
much memory or time. Everything that it had in memory is gone when it ends. It is started
by listening.py, and answers with one line of JSON.

It must not import anything from `app`: it is started without that folder.
"""

import io
import json
import re
import sys
import wave
from pathlib import Path
from typing import Any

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


def limit(megabytes: int, seconds: int, threads: int) -> None:
    try:
        import resource
    except ImportError:
        return  # Windows without Docker. There, only listening.py limits the time.
    memory = megabytes * 1024 * 1024
    resource.setrlimit(resource.RLIMIT_AS, (memory, memory))
    # The system adds up the time of all threads.
    resource.setrlimit(resource.RLIMIT_CPU, (seconds * threads, seconds * threads))
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    resource.setrlimit(resource.RLIMIT_FSIZE, (0, 0))  # The recording is never saved.


def stay_offline() -> None:
    """The model is in a folder. If a library wants to go online, it fails.

    Our environment switches off the reports that onnxruntime sends to Microsoft. This
    makes sure of it, for that library and for all others.
    """
    if sys.platform == "linux":
        forbid_sockets()

    def refuse(event: str, _details: tuple[object, ...]) -> None:
        if event in {"socket.connect", "socket.getaddrinfo", "socket.sendto"}:
            raise PermissionError("This program must not open connections.")

    sys.addaudithook(refuse)


def forbid_sockets() -> None:
    """Linux itself refuses every new socket, also to code that is not Python.

    This is a "seccomp" filter: a few steps that Linux runs before each system call. It
    cannot be removed again, and it also counts for all threads that start later.
    """
    import ctypes
    import platform
    import struct

    # Each kind of processor has its own number for the system call "socket".
    processor, socket_call = {
        "x86_64": (0xC000003E, 41),
        "aarch64": (0xC00000B7, 198),
    }[platform.machine()]
    load, equal, at_least, answer = 0x20, 0x15, 0x35, 0x06
    allow, refuse = 0x7FFF0000, 0x00050000 | 13  # 13 is "permission denied".
    steps = [
        (load, 0, 0, 4),  # Which processor?
        (equal, 0, 5, processor),
        (load, 0, 0, 0),  # Which system call?
        (equal, 3, 0, socket_call),
        (equal, 2, 0, 425),  # io_uring can open connections too.
        (at_least, 1, 0, 0x40000000),  # A second set of numbers for the same calls.
        (answer, 0, 0, allow),
        (answer, 0, 0, refuse),
    ]
    code = ctypes.create_string_buffer(b"".join(struct.pack("HBBI", *s) for s in steps))
    pointer = ctypes.cast(code, ctypes.c_void_p).value
    program = ctypes.create_string_buffer(struct.pack("HP", len(steps), pointer))
    system = ctypes.CDLL(None, use_errno=True)
    no_new_rights, filter_calls, with_steps = 38, 22, 2
    if system.prctl(no_new_rights, 1, 0, 0, 0) or system.prctl(
        filter_calls, with_steps, program, 0, 0
    ):
        raise OSError(ctypes.get_errno(), "The network could not be switched off.")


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
