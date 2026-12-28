import httpx2 as httpx
from fastapi import FastAPI

from app.core.health import Dependency
from app.core.ollama import OllamaClient
from app.main import create_app


def fake_ollama(*models: str, running: bool = True) -> OllamaClient:
    """An Ollama that lives inside the test. No network and no download needed."""

    def answer(request: httpx.Request) -> httpx.Response:
        if not running:
            raise httpx.ConnectError("connection refused", request=request)
        if request.url.path == "/api/version":
            return httpx.Response(200, json={"version": "0.0.0"})
        if request.url.path == "/api/tags":
            return httpx.Response(200, json={"models": [{"name": m} for m in models]})
        return httpx.Response(404)

    transport = httpx.MockTransport(answer)
    return OllamaClient(httpx.AsyncClient(transport=transport, base_url="http://ollama"))


def build_app(
    *dependencies: Dependency,
    ollama: OllamaClient | None = None,
    chat_model: str = "test-model:4b",
) -> FastAPI:
    return create_app(
        list(dependencies), ollama or fake_ollama("test-model:4b"), chat_model
    )
