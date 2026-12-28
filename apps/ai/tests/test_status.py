from fastapi.testclient import TestClient

from app.core.ollama import OllamaClient
from tests.helpers import build_app, fake_ollama


def status_of(ollama: OllamaClient, chat_model: str = "test-model:4b") -> dict[str, str]:
    """Returns the checks as {"ollama": "up", ...}."""
    app = build_app(ollama=ollama, chat_model=chat_model)
    response = TestClient(app).get("/internal/status")
    assert response.status_code == 200
    return {check["name"]: check["status"] for check in response.json()["checks"]}


def test_everything_works() -> None:
    checks = status_of(fake_ollama("test-model:4b", "embed:latest"))
    assert checks == {"ollama": "up", "chat-model": "up", "embedding-model": "up"}


def test_ollama_runs_but_the_model_is_missing() -> None:
    # A different size of the same model does not count.
    checks = status_of(fake_ollama("test-model:9b"))
    assert checks == {"ollama": "up", "chat-model": "down", "embedding-model": "down"}


def test_model_is_not_reported_when_ollama_is_closed() -> None:
    assert status_of(fake_ollama(running=False)) == {"ollama": "down"}


def test_a_name_without_a_tag_means_latest() -> None:
    checks = status_of(fake_ollama("test-model:latest"), chat_model="test-model")
    assert checks["chat-model"] == "up"


def test_service_stays_ready_when_ollama_is_closed() -> None:
    app = build_app(ollama=fake_ollama(running=False))
    assert TestClient(app).get("/health/ready").status_code == 200
