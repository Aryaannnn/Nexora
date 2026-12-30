from pathlib import Path
from typing import Literal
from urllib.parse import quote, urlsplit

from pydantic import Field, SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

# Names that always mean "this computer". Inside Docker, localhost is the container
# itself, and host.docker.internal is the computer that runs it.
LOCAL_HOSTS = {"localhost", "127.0.0.1", "::1", "host.docker.internal"}


# The name of our own API inside Docker.
API_HOSTS = LOCAL_HOSTS | {"api"}
REDIS_HOSTS = LOCAL_HOSTS | {"redis"}


class Settings(BaseSettings):
    """Every setting this service needs, read from environment variables.

    The field `mongodb_uri` is filled from MONGODB_URI, and so on. A missing or
    malformed value stops the service at startup.
    """

    # Startup errors name the setting but leave out its value: it may be a secret.
    model_config = SettingsConfigDict(hide_input_in_errors=True)

    log_level: Literal["debug", "info", "warning", "error"] = "info"
    # SecretStr prints as ********, so the password cannot leak through a log line.
    mongodb_uri: SecretStr
    mongodb_database: str = Field(default="assistant", min_length=1)
    # Node.js sends this with each chat request. No default: a known secret is no secret.
    ai_service_secret: SecretStr = Field(min_length=32)
    # Where Node.js is. The task tools ask it to read and change tasks.
    api_url: str = "http://localhost:4000"
    # The queue for background work. The password is separate, so it is easy to hide.
    redis_url: str = "redis://localhost:6379/0"
    redis_password: SecretStr = Field(min_length=32)
    # The speech model. A command puts it there once, and this service only reads it.
    speech_model_dir: Path = Path("../../data/speech-model")
    # The voice that reads answers aloud. It comes the same way.
    voice_model_dir: Path = Path("../../data/voice-model")
    ollama_url: str = "http://localhost:11434"
    ollama_chat_model: str = Field(default="qwen3.5:4b", min_length=1)
    ollama_embedding_model: str = Field(default="embeddinggemma", min_length=1)

    @property
    def redis_address(self) -> SecretStr:
        """The address with the password in it."""
        password = quote(self.redis_password.get_secret_value(), safe="")
        return SecretStr(self.redis_url.replace("://", f"://:{password}@", 1))

    @field_validator("log_level", mode="before")
    @classmethod
    def accept_node_level_names(cls, value: str) -> str:
        # Both services share LOG_LEVEL, and Node.js says "warn".
        return {"warn": "warning", "fatal": "error", "trace": "debug"}.get(value, value)

    @field_validator("mongodb_uri")
    @classmethod
    def check_uri(cls, value: SecretStr) -> SecretStr:
        if not value.get_secret_value().startswith(("mongodb://", "mongodb+srv://")):
            raise ValueError("must be a MongoDB URI")
        return value

    @field_validator("api_url")
    @classmethod
    def only_our_own_api(cls, value: str) -> str:
        # Tasks and passes are sent here, so it must never be a server on the internet.
        url = urlsplit(value)
        if url.scheme != "http" or url.hostname not in API_HOSTS:
            raise ValueError("the API must run on this computer")
        return value

    @field_validator("redis_url")
    @classmethod
    def only_our_own_redis(cls, value: str) -> str:
        url = urlsplit(value)
        if url.scheme != "redis" or url.hostname not in REDIS_HOSTS or "@" in value:
            raise ValueError("Redis must run on this computer, without a password here")
        return value

    # The next two checks protect the zero budget. They stop the service from using a
    # remote or paid model because of a wrong setting.

    @field_validator("ollama_url")
    @classmethod
    def only_this_computer(cls, value: str) -> str:
        url = urlsplit(value)
        if url.scheme != "http" or url.hostname not in LOCAL_HOSTS:
            raise ValueError("Ollama must run on this computer")
        return value

    @field_validator("ollama_chat_model", "ollama_embedding_model")
    @classmethod
    def no_cloud_models(cls, value: str) -> str:
        # Ollama's paid models have names such as "model:cloud" or "model:120b-cloud".
        if value.lower().endswith("cloud"):
            raise ValueError("cloud models cost money; choose a downloaded model")
        return value


class WorkerSettings(Settings):
    """What only the worker needs."""

    # Where the AI service is. The worker asks it whether an answer is being written.
    ai_service_url: str = "http://localhost:8000"
    # The files that people upload. Node.js writes them, and the worker only reads.
    documents_dir: Path = Path("../../data/documents")

    @field_validator("ai_service_url")
    @classmethod
    def only_our_own_service(cls, value: str) -> str:
        url = urlsplit(value)
        if url.scheme != "http" or url.hostname not in LOCAL_HOSTS | {"ai"}:
            raise ValueError("the AI service must run on this computer")
        return value
