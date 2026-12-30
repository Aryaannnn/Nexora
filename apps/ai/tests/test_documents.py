import asyncio
import io
import sys
import time
from pathlib import Path
from typing import Any
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from pypdf import PdfWriter

from app.documents.extract import MAX_LETTERS, clean
from app.documents.reading import DocumentReader, Reading, understand
from tests.helpers import SECRET, FakeTexts, build_app

ADA = "a" * 24
EVE = "e" * 24
HEADERS = {"authorization": f"Bearer {SECRET}"}


def pdf(*texts: str, more: bytes = b"") -> bytes:
    """A small but real PDF, with one page for each text."""
    count = len(texts)
    kids = " ".join(f"{4 + 2 * index} 0 R" for index in range(count))
    objects = [
        b"<</Type/Catalog/Pages 2 0 R>>",
        f"<</Type/Pages/Count {count}/Kids[{kids}]>>".encode(),
        b"<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>",
    ]
    for index, text in enumerate(texts):
        drawing = f"BT /F1 12 Tf 50 700 Td ({text}) Tj ET".encode() if text else b""
        drawing += more
        objects.append(
            b"<</Type/Page/Parent 2 0 R/MediaBox[0 0 600 800]"
            b"/Resources<</Font<</F1 3 0 R>>>>/Contents %d 0 R>>" % (5 + 2 * index)
        )
        objects.append(b"<</Length %d>>stream\n%s\nendstream" % (len(drawing), drawing))
    file, places = b"%PDF-1.4\n", []
    for number, body in enumerate(objects, 1):
        places.append(len(file))
        file += b"%d 0 obj%s endobj\n" % (number, body)
    table = b"".join(b"%010d 00000 n \n" % place for place in places)
    return file + (
        b"xref\n0 %d\n0000000000 65535 f \n%strailer<</Size %d/Root 1 0 R>>\n"
        b"startxref\n%d\n%%%%EOF" % (len(objects) + 1, table, len(objects) + 1, len(file))
    )


def locked_pdf() -> bytes:
    writer = PdfWriter(clone_from=io.BytesIO(pdf("Secret")))
    writer.encrypt("hunter2", algorithm="RC4-128")
    output = io.BytesIO()
    writer.write(output)
    return output.getvalue()


def read(tmp_path: Path, content: bytes, kind: str = "pdf", **limits: Any) -> Reading:
    """Reads it with the real program, in its own process."""
    document_id = str(uuid4())
    (tmp_path / document_id).write_bytes(content)
    return asyncio.run(DocumentReader(tmp_path, **limits).read(document_id, kind))


def test_keeps_the_page_of_every_text(tmp_path: Path) -> None:
    result = read(tmp_path, pdf("First page", "", "Third page"))
    assert result == Reading(["First page", "", "Third page"])


@pytest.mark.parametrize(
    ("content", "problem"),
    [
        (pdf("", ""), "scanned"),
        (locked_pdf(), "locked"),
        (b"%PDF-1.7\nthis is not a pdf at all", "damaged"),
        (pdf("Hello")[:60], "damaged"),
        (pdf(*["x"] * 301), "too-many-pages"),
    ],
)
def test_says_why_a_pdf_cannot_be_read(
    tmp_path: Path, content: bytes, problem: str
) -> None:
    assert read(tmp_path, content) == Reading(problem=problem)  # type: ignore[arg-type]


def test_reads_300_pages(tmp_path: Path) -> None:
    pages = [f"Page {number}" for number in range(1, 301)]
    assert read(tmp_path, pdf(*pages)).pages == pages


def test_cuts_a_text_file_into_numbered_parts(tmp_path: Path) -> None:
    lines = [f"Line {number} says नमस्ते" for number in range(1000)]
    result = read(tmp_path, "\ufeff".encode() + "\r\n".join(lines).encode(), "txt")
    assert len(result.pages) > 5
    assert max(map(len, result.pages)) <= 3000
    assert "\n".join(result.pages).splitlines() == lines


@pytest.mark.parametrize(
    ("content", "problem"),
    [
        (b" \n ", "empty"),
        (b"\xff\xfe\x00", "damaged"),
        (b"x" * (MAX_LETTERS + 1), "too-much-text"),
    ],
)
def test_says_why_a_text_cannot_be_read(
    tmp_path: Path, content: bytes, problem: str
) -> None:
    assert read(tmp_path, content, "md") == Reading(problem=problem)  # type: ignore[arg-type]


def test_a_missing_file_is_not_a_crash(tmp_path: Path) -> None:
    result = asyncio.run(DocumentReader(tmp_path).read(str(uuid4()), "pdf"))
    assert result.problem == "damaged"


def other_program(tmp_path: Path, code: str) -> dict[str, Any]:
    return {"program": (sys.executable, "-I", "-c", code)}


def test_stops_a_file_that_never_ends(tmp_path: Path) -> None:
    started_at = time.monotonic()
    endless = other_program(tmp_path, "while True: pass")
    assert read(tmp_path, b"x", **endless, seconds=0.5).problem == "too-hard"
    assert time.monotonic() - started_at < 5


def test_stops_a_program_that_never_stops_writing(tmp_path: Path) -> None:
    started_at = time.monotonic()
    noisy = other_program(tmp_path, "while True: print('x' * 9999)")
    assert read(tmp_path, b"x", **noisy, seconds=60).problem == "too-hard"
    assert time.monotonic() - started_at < 20  # At once, not when the time is up.


@pytest.mark.skipif(sys.platform == "win32", reason="Windows has no such limit")
def test_limits_the_memory(tmp_path: Path) -> None:
    big = b"word " * 390_000
    assert read(tmp_path, big, "txt").problem is None
    assert read(tmp_path, big * 10, "txt", megabytes=40).problem == "too-hard"


def test_the_program_gets_no_secrets(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("AI_SERVICE_SECRET", "hunter2")
    code = (
        "import os, json; print(json.dumps({'text': str(dict(os.environ))}));"
        "print('{\"problem\": null}')"
    )
    [text] = read(tmp_path, b"x", **other_program(tmp_path, code)).pages
    assert "hunter2" not in text


@pytest.mark.parametrize(
    "output",
    [b"", b'{"text": "a"}\n{"tex', b'{"text": "a"}\n', b'{"problem": "nonsense"}', b"[]"],
)
def test_half_an_output_is_never_ready(output: bytes) -> None:
    assert understand(output) == Reading(problem="too-hard")


def test_removes_characters_without_meaning() -> None:
    assert clean("a\x00b\ufffec\r\nd\te\ud800 ") == "abc\nd\te"


# From here on: the addresses that Node.js uses.


def test_gives_the_text_to_its_owner_only() -> None:
    texts = FakeTexts()
    document_id = str(uuid4())
    texts.saved[ADA, document_id] = ["One", "", "Three"]
    client = TestClient(build_app(texts=texts), headers=HEADERS)
    address = f"/internal/documents/{document_id}"
    mine = client.get(f"{address}/text?first=2", headers={"x-user-id": ADA}).json()
    assert mine == {
        "total": 3,
        "pages": [{"number": 2, "text": ""}, {"number": 3, "text": "Three"}],
    }
    eve = {"x-user-id": EVE}
    assert client.get(f"{address}/text", headers=eve).json() == {"total": 0, "pages": []}
    assert client.delete(address, headers=eve).status_code == 204
    assert texts.saved
    assert client.delete(address, headers={"x-user-id": ADA}).status_code == 204
    assert not texts.saved


def test_only_our_api_gets_in() -> None:
    client = TestClient(build_app())
    address = f"/internal/documents/{uuid4()}"
    user = {"x-user-id": ADA}
    assert client.get(f"{address}/text", headers=user).status_code == 401
    assert client.delete(address, headers=user).status_code == 401
