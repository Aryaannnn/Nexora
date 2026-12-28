"""Reads the text of one file. Runs as a program of its own, never inside the service.

A file from outside can be broken on purpose. So this program gets no secrets and no
database, and the system stops it when it uses too much memory or time. It is started by
reading.py, writes one line of JSON for each page, and ends with a line that says how it
went. If that last line is missing, something went wrong.

It must not import anything from `app`: it is started without that folder.
"""

import json
import re
import sys
from collections.abc import Iterator
from pathlib import Path

MAX_PAGES = 300
MAX_LETTERS = 2_000_000
PART_LETTERS = 3000

# Characters that mean nothing in a text, except for tabs and line ends. PDFium puts
# U+FFFE or U+0002 where a word was split at the end of a line.
JUNK = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\ufffe\uffff\ud800-\udfff]")


class ProblemError(Exception):
    """A reason that the person can understand. The words are in the web app."""


def limit(megabytes: int, seconds: int) -> None:
    try:
        import resource
    except ImportError:
        return  # Windows without Docker. There, only reading.py limits the time.
    memory = megabytes * 1024 * 1024
    resource.setrlimit(resource.RLIMIT_AS, (memory, memory))
    resource.setrlimit(resource.RLIMIT_CPU, (seconds, seconds))
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    resource.setrlimit(resource.RLIMIT_FSIZE, (0, 0))  # It has no reason to write files.


def clean(text: str) -> str:
    return JUNK.sub("", text.replace("\r\n", "\n").replace("\r", "\n")).strip()


def pages_of_pdf(path: Path) -> Iterator[str]:
    # Here and not above, so that the memory limit is set before PDFium is loaded.
    import pypdfium2
    from pypdfium2.raw import FPDF_ERR_PASSWORD

    try:
        pdf = pypdfium2.PdfDocument(path)
        count = len(pdf)
        if count > MAX_PAGES:
            raise ProblemError("too-many-pages")
        if count == 0:
            raise ProblemError("damaged")
        for index in range(count):
            page = pdf[index]
            text = page.get_textpage()
            yield clean(text.get_text_bounded())
            text.close()
            page.close()
    except pypdfium2.PdfiumError as error:
        is_locked = error.err_code == FPDF_ERR_PASSWORD
        raise ProblemError("locked" if is_locked else "damaged") from error


def parts_of_text(path: Path) -> Iterator[str]:
    try:
        text = clean(path.read_text("utf-8-sig"))
    except UnicodeDecodeError as error:
        raise ProblemError("damaged") from error
    while text:
        # Cut at an empty line, a line end or a space, if there is one near the end.
        cut = len(text)
        if cut > PART_LETTERS:
            ends = (text.rfind(end, PART_LETTERS // 2, PART_LETTERS) for end in "\n ")
            paragraph = text.rfind("\n\n", PART_LETTERS // 2, PART_LETTERS)
            cut = next((end for end in (paragraph, *ends) if end > 0), PART_LETTERS)
        yield text[:cut].rstrip()
        text = text[cut:].lstrip("\n")


def read(path: Path, kind: str) -> None:
    letters = 0
    for text in pages_of_pdf(path) if kind == "pdf" else parts_of_text(path):
        letters += len(text)
        if letters > MAX_LETTERS:
            raise ProblemError("too-much-text")
        say({"text": text})
    if letters == 0:
        raise ProblemError("scanned" if kind == "pdf" else "empty")
    say({"problem": None})


def say(line: dict[str, str | None]) -> None:
    sys.stdout.buffer.write(json.dumps(line).encode() + b"\n")


def main() -> None:
    path, kind, megabytes, seconds = sys.argv[1:]
    limit(int(megabytes), int(seconds))
    try:
        read(Path(path), kind)
    except ProblemError as problem:
        say({"problem": str(problem)})
    except MemoryError:
        say({"problem": "too-hard"})


if __name__ == "__main__":
    main()
