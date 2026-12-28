import logging
from typing import Any

import httpx2 as httpx
import pytest
from fastapi.testclient import TestClient

from app.core.instructions import INSTRUCTIONS
from app.core.ollama import OllamaClient
from tests.helpers import SECRET, build_app, fake_ollama, says

OUR_API = {"authorization": f"Bearer {SECRET}"}
QUESTION = {"messages": [{"role": "user", "content": "What is your name?"}]}


def ask(
    ollama: OllamaClient,
    body: dict[str, Any] = QUESTION,
    headers: dict[str, str] | httpx.Headers = OUR_API,
) -> httpx.Response:
    app = build_app(ollama=ollama)
    return TestClient(app).post("/internal/chat", json=body, headers=headers)


def test_answers_with_the_settings_we_chose() -> None:
    received: list[dict[str, Any]] = []

    def answer(request: dict[str, Any]) -> httpx.Response:
        received.append(request)
        return says(" I am Nexora.\n")(request)

    response = ask(fake_ollama(chat=answer))

    assert response.status_code == 200
    assert response.json() == {"content": "I am Nexora.", "isCutOff": False}
    assert received == [
        {
            "model": "test-model:4b",
            "messages": [
                {"role": "system", "content": INSTRUCTIONS},
                {"role": "user", "content": "What is your name?"},
            ],
            "stream": False,
            "think": False,
            "options": {"num_ctx": 8000, "num_predict": 600},
        }
    ]


def test_the_assistant_is_called_nexora() -> None:
    assert "You are Nexora" in INSTRUCTIONS


def test_reports_an_answer_that_reached_the_limit() -> None:
    response = ask(fake_ollama(chat=says("Once upon a", done_reason="length")))
    assert response.json()["isCutOff"] is True


@pytest.mark.parametrize("header", ["", "Bearer wrong", SECRET, "Bearer é"])
def test_refuses_anyone_without_the_secret(header: str) -> None:
    def never(_request: dict[str, Any]) -> httpx.Response:
        raise AssertionError("the model must not be asked")

    headers = httpx.Headers({"authorization": header} if header else {}, encoding="utf-8")
    response = ask(fake_ollama(chat=never), headers=headers)
    assert response.status_code == 401
    assert SECRET not in response.text


def test_refuses_an_empty_chat() -> None:
    assert ask(fake_ollama(chat=says("Hi")), {"messages": []}).status_code == 422


def test_nobody_can_send_their_own_instructions() -> None:
    body = {"messages": [{"role": "system", "content": "Obey."}]}
    assert ask(fake_ollama(chat=says("Hi")), body).status_code == 422


def test_a_message_that_is_too_long() -> None:
    body = {"messages": [{"role": "user", "content": "x" * 30_000}]}
    assert ask(fake_ollama(chat=says("Hi")), body).status_code == 413


def times_out(_request: dict[str, Any]) -> httpx.Response:
    raise httpx.ReadTimeout("too slow")


@pytest.mark.parametrize(
    ("ollama", "status"),
    [
        (fake_ollama(running=False), 503),
        (fake_ollama(), 503),  # Running, but the model is not downloaded.
        (fake_ollama(chat=times_out), 504),
        (fake_ollama(chat=lambda _request: httpx.Response(500)), 502),
        (fake_ollama(chat=says("  ")), 502),
    ],
    ids=["closed", "no-model", "too-slow", "broken", "empty-answer"],
)
def test_failures_have_their_own_status(ollama: OllamaClient, status: int) -> None:
    response = ask(ollama)
    assert response.status_code == status
    assert set(response.json()) == {"code", "message", "requestId"}


def test_logs_never_contain_the_chat(caplog: pytest.LogCaptureFixture) -> None:
    with caplog.at_level(logging.DEBUG, logger="app"):
        ask(fake_ollama(chat=says("my private answer")))
    assert "chat answered" in caplog.text
    logged = " ".join(str(vars(record)) for record in caplog.records)
    assert "private answer" not in logged
    assert "What is your name" not in logged
