import pytest
from pydantic import ValidationError

from app.core.config import Settings, WorkerSettings


@pytest.fixture(autouse=True)
def service_secret(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AI_SERVICE_SECRET", "x" * 32)
    monkeypatch.setenv("REDIS_PASSWORD", "y" * 32)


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
        ("OLLAMA_EMBEDDING_MODEL", "some-model:cloud"),
    ],
)
def test_remote_and_paid_models_are_refused(
    monkeypatch: pytest.MonkeyPatch, name: str, value: str
) -> None:
    monkeypatch.setenv("MONGODB_URI", "mongodb://localhost")
    monkeypatch.setenv(name, value)
    with pytest.raises(ValidationError, match=name.lower()):
        Settings()


@pytest.mark.parametrize("value", [None, "", "hunter2"])
def test_a_missing_or_short_service_secret_stops_startup(
    monkeypatch: pytest.MonkeyPatch, value: str | None
) -> None:
    monkeypatch.setenv("MONGODB_URI", "mongodb://localhost")
    if value is None:
        monkeypatch.delenv("AI_SERVICE_SECRET")
    else:
        monkeypatch.setenv("AI_SERVICE_SECRET", value)
    with pytest.raises(ValidationError, match="ai_service_secret") as error:
        Settings()
    assert "hunter2" not in str(error.value)


@pytest.mark.parametrize(
    "value", ["https://api", "http://example.com:4000", "http://api.example.com"]
)
def test_tasks_never_go_to_another_computer(
    monkeypatch: pytest.MonkeyPatch, value: str
) -> None:
    monkeypatch.setenv("MONGODB_URI", "mongodb://localhost")
    monkeypatch.setenv("API_URL", "http://api:4000")
    assert Settings().api_url == "http://api:4000"
    monkeypatch.setenv("API_URL", value)
    with pytest.raises(ValidationError, match="api_url"):
        Settings()


@pytest.mark.parametrize("value", [None, "", "hunter2"])
def test_a_missing_or_short_redis_password_stops_startup(
    monkeypatch: pytest.MonkeyPatch, value: str | None
) -> None:
    monkeypatch.setenv("MONGODB_URI", "mongodb://localhost")
    monkeypatch.delenv("REDIS_PASSWORD")
    if value is not None:
        monkeypatch.setenv("REDIS_PASSWORD", value)
    with pytest.raises(ValidationError, match="redis_password") as error:
        Settings()
    assert "hunter2" not in str(error.value)


@pytest.mark.parametrize(
    ("name", "value"),
    [
        ("REDIS_URL", "redis://redis.example.com:6379/0"),
        ("REDIS_URL", "redis://:hunter2@redis:6379/0"),
        ("REDIS_URL", "http://redis:6379"),
        ("AI_SERVICE_URL", "http://ai.example.com:8000"),
    ],
)
def test_the_worker_stays_on_this_computer(
    monkeypatch: pytest.MonkeyPatch, name: str, value: str
) -> None:
    monkeypatch.setenv("MONGODB_URI", "mongodb://localhost")
    monkeypatch.setenv(name, value)
    with pytest.raises(ValidationError, match=name.lower()):
        WorkerSettings()


def test_the_redis_password_is_not_printed(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("MONGODB_URI", "mongodb://localhost")
    monkeypatch.setenv("REDIS_PASSWORD", "a/b@c" + "z" * 32)
    settings = Settings()
    assert "zzz" not in repr(settings) + repr(settings.redis_address)
    address = settings.redis_address.get_secret_value()
    assert address == f"redis://:a%2Fb%40c{'z' * 32}@localhost:6379/0"
