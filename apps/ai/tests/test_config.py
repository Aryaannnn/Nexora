import pytest
from pydantic import ValidationError

from app.core.config import Settings


def test_secret_is_not_printed(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("MONGODB_URI", "mongodb://user:hunter2@localhost")
    monkeypatch.setenv("LOG_LEVEL", "warn")
    settings = Settings()
    assert "hunter2" not in repr(settings)
    assert settings.log_level == "warning"


def test_missing_database_uri_stops_startup(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("MONGODB_URI", raising=False)
    with pytest.raises(ValidationError, match="mongodb_uri"):
        Settings()


@pytest.mark.parametrize(
    ("name", "value"),
    [
        ("OLLAMA_URL", "https://ollama.com"),
        ("OLLAMA_URL", "http://localhost.example.com:11434"),
        ("OLLAMA_CHAT_MODEL", "gpt-oss:120b-cloud"),
        ("OLLAMA_CHAT_MODEL", "some-model:cloud"),
    ],
)
def test_remote_and_paid_models_are_refused(
    monkeypatch: pytest.MonkeyPatch, name: str, value: str
) -> None:
    monkeypatch.setenv("MONGODB_URI", "mongodb://localhost")
    monkeypatch.setenv(name, value)
    with pytest.raises(ValidationError, match=name.lower()):
        Settings()
