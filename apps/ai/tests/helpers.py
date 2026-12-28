import json
from collections.abc import Callable
from typing import Any

import httpx2 as httpx
from fastapi import FastAPI

from app.core.health import Dependency
from app.core.ollama import OllamaClient
from app.main import create_app

SECRET = "only-for-tests-" * 3  # noqa: S105 - not a real secret

ChatAnswer = Callable[[dict[str, Any]], httpx.Response]


def piece(text: str, **more: object) -> bytes:
    """One line of an answer, in Ollama's format."""
    message = {"role": "assistant", "content": text}
    return json.dumps({"message": message, "done": False, **more}).encode() + b"\n"


def says(*texts: str, done_reason: str = "stop") -> ChatAnswer:
    """A model that always gives this answer, in these pieces."""
    end = piece("", done=True, done_reason=done_reason)
    body = b"".join([*map(piece, texts), end])
    return lambda _request: httpx.Response(200, content=body)


def fake_ollama(
    *models: str, running: bool = True, chat: ChatAnswer | None = None
) -> OllamaClient:
    """An Ollama that lives inside the test. No network and no download needed."""

    def answer(request: httpx.Request) -> httpx.Response:
        if not running:
            raise httpx.ConnectError("connection refused", request=request)
        if request.url.path == "/api/version":
            return httpx.Response(200, json={"version": "0.0.0"})
        if request.url.path == "/api/tags":
            return httpx.Response(200, json={"models": [{"name": m} for m in models]})
        if request.url.path == "/api/chat" and chat:
            return chat(json.loads(request.content))
        return httpx.Response(404)

    transport = httpx.MockTransport(answer)
    return OllamaClient(httpx.AsyncClient(transport=transport, base_url="http://ollama"))


def build_app(
    *dependencies: Dependency,
    ollama: OllamaClient | None = None,
    chat_model: str = "test-model:4b",
) -> FastAPI:
    return create_app(
        list(dependencies),
        ollama or fake_ollama("test-model:4b"),
        chat_model,
        service_secret=SECRET,
    )
