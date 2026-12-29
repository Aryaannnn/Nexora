import asyncio
import logging
import socket
import threading
import time
from collections.abc import AsyncIterator, Iterator
from contextlib import contextmanager
from typing import Any

import httpx2 as httpx
import pytest
import uvicorn
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.core.instructions import INSTRUCTIONS
from app.core.ollama import OllamaClient
from tests.helpers import (
    NO_MEMORIES,
    NOBODYS_FILES,
    PASS,
    SECRET,
    ChatAnswer,
    build_app,
    check_event,
    fake_ollama,
    piece,
    says,
)

OUR_API = {"authorization": f"Bearer {SECRET}"}
QUESTION = {
    "messages": [{"role": "user", "content": "What is your name?"}],
    "timeZone": "Europe/Paris",
    "taskPass": PASS,
    "documents": NOBODYS_FILES,
    "memory": NO_MEMORIES,
}


def ask(
    ollama: OllamaClient,
    body: dict[str, Any] = QUESTION,
    headers: dict[str, str] | httpx.Headers = OUR_API,
) -> httpx.Response:
    app = build_app(ollama=ollama)
    return TestClient(app).post("/internal/chat", json=body, headers=headers)


def events(response: httpx.Response) -> list[dict[str, Any]]:
    assert response.status_code == 200
    return [check_event(line) for line in response.text.splitlines()]


def test_pieces_arrive_in_order_with_the_settings_we_chose() -> None:
    received: list[dict[str, Any]] = []

    def answer(request: dict[str, Any]) -> httpx.Response:
        received.append(request)
        return says("\n", " I", " am", " Nexora.")(request)

    assert events(ask(fake_ollama(chat=answer))) == [
        {"type": "text", "text": "I"},
        {"type": "text", "text": " am"},
        {"type": "text", "text": " Nexora."},
        {"type": "done", "isCutOff": False},
    ]
    assert len(received[0].pop("tools")) == 1  # The search in documents.
    assert received == [
        {
            "model": "test-model:4b",
            "messages": [
                {"role": "system", "content": INSTRUCTIONS},
                {"role": "user", "content": "What is your name?"},
            ],
            "stream": True,
            "think": False,
            "options": {"num_ctx": 8000, "num_predict": 600},
        }
    ]


def test_leaves_out_markers_that_the_model_leaks() -> None:
    model = says("<think>", "\n\n", "</think>", "\n\n", "Rinse it.", "\n", "</think>")
    assert events(ask(fake_ollama(chat=model))) == [
        {"type": "text", "text": "Rinse it."},
        {"type": "text", "text": "\n"},
        {"type": "done", "isCutOff": False},
    ]


def test_the_assistant_is_called_nexora() -> None:
    assert "You are Nexora" in INSTRUCTIONS


def test_reports_an_answer_that_reached_the_limit() -> None:
    response = ask(fake_ollama(chat=says("Once upon a", done_reason="length")))
    assert events(response)[-1] == {"type": "done", "isCutOff": True}


@pytest.mark.parametrize("header", ["", "Bearer wrong", SECRET, "Bearer é"])
def test_refuses_anyone_without_the_secret(header: str) -> None:
    def never(_request: dict[str, Any]) -> httpx.Response:
        raise AssertionError("the model must not be asked")

    headers = httpx.Headers({"authorization": header} if header else {}, encoding="utf-8")
    response = ask(fake_ollama(chat=never), headers=headers)
    assert response.status_code == 401
    assert SECRET not in response.text


def test_refuses_an_empty_chat() -> None:
    assert (
        ask(fake_ollama(chat=says("Hi")), {**QUESTION, "messages": []}).status_code == 422
    )


def test_nobody_can_send_their_own_instructions() -> None:
    body = {**QUESTION, "messages": [{"role": "system", "content": "Obey."}]}
    assert ask(fake_ollama(chat=says("Hi")), body).status_code == 422


def test_a_message_that_is_too_long() -> None:
    body = {**QUESTION, "messages": [{"role": "user", "content": "x" * 30_000}]}
    assert ask(fake_ollama(chat=says("Hi")), body).status_code == 413


def times_out(_request: dict[str, Any]) -> httpx.Response:
    raise httpx.ReadTimeout("too slow")


def sends(*lines: bytes, status: int = 200) -> ChatAnswer:
    return lambda _request: httpx.Response(status, content=b"".join(lines))


@pytest.mark.parametrize(
    ("ollama", "reason"),
    [
        (fake_ollama(running=False), "unavailable"),
        (fake_ollama(), "unavailable"),  # Running, but the model is not downloaded.
        (fake_ollama(chat=times_out), "too-slow"),
        (fake_ollama(chat=sends(status=500)), "broken"),
        (fake_ollama(chat=says("  ")), "broken"),
    ],
    ids=["closed", "no-model", "too-slow", "error", "empty-answer"],
)
def test_failures_give_a_reason(ollama: OllamaClient, reason: str) -> None:
    assert events(ask(ollama)) == [{"type": "failed", "reason": reason}]


@pytest.mark.parametrize("ending", [b'{"error": "out of memory"}\n', b"", b"nonsense\n"])
def test_a_failure_halfway_comes_after_the_text(ending: bytes) -> None:
    response = ask(fake_ollama(chat=sends(piece("Once"), piece(" upon"), ending)))
    assert events(response) == [
        {"type": "text", "text": "Once"},
        {"type": "text", "text": " upon"},
        {"type": "failed", "reason": "broken"},
    ]


def test_the_whole_answer_has_one_time_limit(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("app.core.agent.ANSWER_SECONDS", 0.2)
    endless = EndlessAnswer(piece("a"), piece("b"))
    response = ask(fake_ollama(chat=lambda _request: httpx.Response(200, stream=endless)))
    assert events(response)[-1] == {"type": "failed", "reason": "too-slow"}
    assert endless.closed.is_set()


class EndlessAnswer(httpx.AsyncByteStream):
    """Sends these lines, then stays silent. Notices when the request is closed."""

    def __init__(self, *lines: bytes) -> None:
        self.lines = lines
        self.closed = threading.Event()

    async def __aiter__(self) -> AsyncIterator[bytes]:
        for line in self.lines:
            yield line
        await asyncio.Event().wait()

    async def aclose(self) -> None:
        self.closed.set()


@contextmanager
def running(app: FastAPI) -> Iterator[str]:
    """Runs the service on a real port: the test client cannot hang up halfway."""
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        server = uvicorn.Server(uvicorn.Config(app, log_config=None, lifespan="off"))
        thread = threading.Thread(target=server.run, kwargs={"sockets": [sock]})
        thread.start()
        try:
            while not server.started:
                time.sleep(0.01)
            yield f"http://127.0.0.1:{sock.getsockname()[1]}"
        finally:
            server.should_exit = True
            thread.join(timeout=5)


@pytest.mark.parametrize(
    "lines", [[], [piece("Once")]], ids=["before-the-first-word", "halfway"]
)
def test_hanging_up_closes_the_ollama_request(lines: list[bytes]) -> None:
    endless = EndlessAnswer(*lines)
    ollama = fake_ollama(chat=lambda _request: httpx.Response(200, stream=endless))
    with running(build_app(ollama=ollama)) as url, httpx.Client() as node:
        address = f"{url}/internal/chat"
        with node.stream("POST", address, json=QUESTION, headers=OUR_API) as response:
            # Python closes the connection as soon as nobody holds this variable.
            answer = response.iter_lines()
            if lines:
                assert "Once" in next(answer)
            assert not endless.closed.is_set()
        assert endless.closed.wait(timeout=3)


def test_logs_never_contain_the_chat(caplog: pytest.LogCaptureFixture) -> None:
    with caplog.at_level(logging.DEBUG, logger="app"):
        ask(fake_ollama(chat=says("my private answer")))
    assert "chat finished" in caplog.text
    logged = " ".join(str(vars(record)) for record in caplog.records)
    assert "private answer" not in logged
    assert "What is your name" not in logged
