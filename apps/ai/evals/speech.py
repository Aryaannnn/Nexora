"""Measures speech models with real voices: time, memory and mistakes.

The recordings are from FLEURS (https://huggingface.co/datasets/google/fleurs, CC BY 4.0).
They are not part of Nexora. To repeat it, download `test.tsv` and `audio/test.tar.gz` for
en_us and hi_in as /speech/fleurs/<language>/{test.tsv,audio.tar.gz}, and put the models
to compare into /speech/models/<name>. From the main folder of the project:

    docker compose run --rm --no-deps -v ./apps/ai/evals:/srv/evals:ro \\
        -v <your folder>:/speech:ro ai python -m evals.speech base

A mistake is a word that is wrong, missing or too much. Punctuation and capital letters do
not count.
"""

import asyncio
import csv
import io
import resource
import statistics
import sys
import tarfile
import time
import unicodedata
import wave
from pathlib import Path
from typing import get_args

import av
import numpy as np

from app.speech.listening import Language, Listener

ROOT = Path("/speech")
SENTENCES = 15
FOLDERS = {"en": "en_us", "hi": "hi_in"}


def words(text: str) -> list[str]:
    """Keeps the vowel signs of Hindi, which are not letters for Python."""
    kept = "".join(
        " " if unicodedata.category(one)[0] in "PSZC" else one
        for one in unicodedata.normalize("NFKC", text).lower()
    )
    return kept.split()


def mistakes(right: list[str], heard: list[str]) -> int:
    row = list(range(len(heard) + 1))
    for at, word in enumerate(right, 1):
        before, row[0] = row[0], at
        for place, other in enumerate(heard, 1):
            changed = before + (word != other)
            before = row[place]
            row[place] = min(row[place] + 1, row[place - 1] + 1, changed)
    return row[-1]


def as_our_format(data: bytes) -> bytes:
    """The same 16 kHz, mono, 16 bit that the browser sends."""
    with av.open(io.BytesIO(data), "r") as sound:
        change = av.AudioResampler(format="s16", layout="mono", rate=16_000)
        pieces = [
            part.to_ndarray().reshape(-1)
            for frame in [*sound.decode(audio=0), None]
            for part in change.resample(frame)
        ]
    out = io.BytesIO()
    with wave.open(out, "wb") as file:
        file.setnchannels(1)
        file.setsampwidth(2)
        file.setframerate(16_000)
        file.writeframes(np.concatenate(pieces).astype("<i2").tobytes())
    return out.getvalue()


def recordings(language: str) -> list[tuple[str, bytes]]:
    """The first sentences of the test set, each from one speaker only."""
    folder = ROOT / "fleurs" / FOLDERS[language]
    wanted: dict[str, str] = {}
    seen: set[str] = set()
    with (folder / "test.tsv").open(encoding="utf-8", newline="") as table:
        for number, name, _raw, text, *_ in csv.reader(
            table, delimiter="\t", quoting=csv.QUOTE_NONE
        ):
            if number not in seen and len(wanted) < SENTENCES:
                seen.add(number)
                wanted[name] = text
    found: dict[str, bytes] = {}
    with tarfile.open(folder / "audio.tar.gz") as archive:
        for member in archive:
            name = Path(member.name).name
            if name in wanted and (file := archive.extractfile(member)):
                found[name] = as_our_format(file.read())
            if len(found) == len(wanted):
                break
    return [(text, found[name]) for name, text in wanted.items()]


async def measure(model: str, language: str, setting: Language, shows: bool) -> None:
    listener = Listener(ROOT / "models" / model)
    wrong = total = in_other_language = failed = 0
    times: list[float] = []
    seconds = 0.0
    for right, sound in recordings(language):
        started_at = time.perf_counter()
        heard = await listener.listen(sound, setting)
        times.append(time.perf_counter() - started_at)
        seconds += (len(sound) - 44) / 32_000
        failed += heard.problem is not None
        in_other_language += heard.problem is None and heard.language != language
        expected = words(right)
        count = mistakes(expected, words(heard.text))
        wrong += count
        total += len(expected)
        if shows:
            print(f"  {count}/{len(expected)}  said:  {right}")
            print(f"        heard: {heard.text or heard.problem}")
    memory = resource.getrusage(resource.RUSAGE_CHILDREN).ru_maxrss / 1024
    print(
        f"{model:6} {language} {setting:5} mistakes {wrong / total:6.1%}  "
        f"time {statistics.median(times):5.1f} s, longest {max(times):5.1f} s, "
        f"for {seconds / len(times):.0f} s of speech  memory {memory:5.0f} MB  "
        f"wrong language {in_other_language}, failed {failed}",
        flush=True,
    )


async def main() -> None:
    shows = "show" in sys.argv
    settings = [one for one in get_args(Language) if one in sys.argv]
    for model in (one for one in sys.argv[1:] if (ROOT / "models" / one).is_dir()):
        for language in FOLDERS:
            if settings and language not in settings:
                continue
            await measure(model, language, language, shows)  # type: ignore[arg-type]
            if not shows:
                await measure(model, language, "auto", shows)


if __name__ == "__main__":
    asyncio.run(main())
