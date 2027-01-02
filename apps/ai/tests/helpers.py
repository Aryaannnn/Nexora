import json
from collections.abc import Callable, Sequence
from pathlib import Path
from typing import Any

import httpx2 as httpx
from fastapi import FastAPI
from jsonschema import Draft202012Validator
from pymongo import AsyncMongoClient
from redis import ConnectionError as RedisConnectionError

from app.clients.tasks_api import TasksApi
from app.contracts import DocumentPage, DocumentText, OrderedJob
from app.core.health import Dependency
from app.core.ollama import OllamaClient
from app.core.outgoing import internet_client, local_client
from app.documents.piece_store import MongoPieces, PieceStore
from app.documents.texts import DocumentTexts
from app.jobs.queue import Jobs
from app.main import create_app
from app.speech.listening import Listener
from app.speech.speaking import Speaker
from app.tools.reminders import SetReminder
from app.tools.tasks import AddTask, CompleteTask, ListTasks
from app.tools.toolbox import Toolbox

SECRET = "only-for-tests-" * 3  # noqa: S105 - not a real secret
PASS = "a-signed-pass-for-tests"  # noqa: S105 - not a real pass


NOBODYS_FILES = {
    **{"userId": "a" * 24, "documentId": None, "mustSearch": False},
    **{"files": 0, "unfinished": None},
}


NO_MEMORIES = {
    **{"given": [], "isComplete": True},
    **{"mustSuggest": False, "isForgetting": False},
}


class FakeTexts:
    """A database that lives inside the test. The real one has the same rules."""

    def __init__(self) -> None:
        self.saved: dict[tuple[str, str], list[str]] = {}

    async def save(self, user_id: str, document_id: str, pages: list[str]) -> None:
        self.saved[user_id, document_id] = pages

    async def find(
        self, user_id: str, document_id: str, first: int, limit: int
    ) -> DocumentText:
        all_pages = self.saved.get((user_id, document_id), [])
        numbered = [
            DocumentPage(number=number, text=text)
            for number, text in enumerate(all_pages, 1)
        ]
        shown = numbered[first - 1 : first - 1 + limit]
        return DocumentText(total=len(all_pages), pages=shown)

    async def delete(self, user_id: str, document_id: str) -> None:
        self.saved.pop((user_id, document_id), None)


class FakeJobs:
    """A queue that lives inside the test."""

    def __init__(self) -> None:
        self.ordered: list[tuple[str, str]] = []
        self.is_running = True
        self.is_worker_running = True

    async def ping(self) -> object:
        if not self.is_running:
            raise RedisConnectionError("connection refused")
        return True

    async def waiting(self) -> int:
        await self.ping()
        return len(self.ordered)

    async def has_worker(self) -> bool:
        await self.ping()
        return self.is_worker_running

    async def order(self, jobs: Sequence[OrderedJob]) -> None:
        await self.ping()
        self.ordered += [(str(job.document_id), job.step) for job in jobs]


class NoPieces(MongoPieces):
    """For tests that are not about searching. They need no database."""

    def __init__(self) -> None:
        super().__init__(AsyncMongoClient(connect=False)["not_used_test"], "embed")

    async def prepare(self) -> None:
        pass

    async def delete(self, user_id: str, document_id: str) -> None:
        pass


ChatAnswer = Callable[[dict[str, Any]], httpx.Response]


SCHEMAS = Path(__file__).resolve().parents[3] / "packages" / "contracts" / "schemas"


def check_event(written: str) -> dict[str, Any]:
    """Node.js refuses an event that does not follow the shared contract, so we do too."""
    schema = json.loads((SCHEMAS / "chat-event.schema.json").read_text("utf-8"))
    event: dict[str, Any] = json.loads(written)
    Draft202012Validator(schema).validate(event)
    return event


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
    *models: str,
    running: bool = True,
    chat: ChatAnswer | None = None,
    embed: ChatAnswer | None = None,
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
        if request.url.path == "/api/embed" and embed:
            return embed(json.loads(request.content))
        return httpx.Response(404, json={"error": "model not found"})

    transport = httpx.MockTransport(answer)
    return OllamaClient(local_client("http://ollama", 5, transport))


def build_app(
    *dependencies: Dependency,
    ollama: OllamaClient | None = None,
    chat_model: str = "test-model:4b",
    toolbox: Toolbox | None = None,
    texts: DocumentTexts | None = None,
    pieces: PieceStore | None = None,
    listener: Listener | None = None,
    speaker: Speaker | None = None,
    jobs: Jobs | None = None,
) -> FastAPI:
    return create_app(
        list(dependencies),
        ollama or fake_ollama("test-model:4b"),
        chat_model,
        toolbox or Toolbox([]),
        service_secret=SECRET,
        texts=texts or FakeTexts(),
        pieces=pieces or NoPieces(),
        embedding_model="embed",
        listener=listener or Listener(Path("no-such-folder")),
        speaker=speaker or Speaker(Path("no-such-folder")),
        jobs=jobs or FakeJobs(),
    )


def wants(*calls: tuple[str, object], text: str = "") -> ChatAnswer:
    """A model that asks for these tools."""
    asked = [{"function": {"name": name, "arguments": given}} for name, given in calls]
    message = {"role": "assistant", "content": text, "tool_calls": asked}
    body = json.dumps({"message": message, "done": False}).encode() + b"\n"
    end = piece("", done=True, done_reason="stop")
    return lambda _request: httpx.Response(200, content=body + end)


class Script:
    """A model that gives these answers one after another, and remembers each request."""

    def __init__(self, *answers: ChatAnswer) -> None:
        self.answers = list(answers)
        self.requests: list[dict[str, Any]] = []

    def __call__(self, request: dict[str, Any]) -> httpx.Response:
        self.requests.append(request)
        # The last answer repeats, for a model that never stops asking.
        answer = self.answers.pop(0) if len(self.answers) > 1 else self.answers[0]
        return answer(request)


PARIS = {
    **{"name": "Paris", "admin1": "Île-de-France Region", "country": "France"},
    **{"country_code": "FR", "latitude": 48.85, "longitude": 2.35, "population": 1},
}
PARIS_IN_TEXAS = {
    **{"name": "Paris", "admin1": "Texas", "country": "United States"},
    **{"country_code": "US", "latitude": 33.66, "longitude": -95.56},
}
FORECAST = {
    "current": {
        **{"time": "2026-12-28T17:30", "temperature_2m": 11.5, "weather_code": 61},
        **{"apparent_temperature": 9.0, "precipitation": 0.2, "wind_speed_10m": 14.0},
    },
    "daily": {
        "time": ["2026-12-28", "2026-12-29"],
        "weather_code": [61, None],
        "temperature_2m_min": [7.1, 5.0],
        "temperature_2m_max": [12.3, 9.9],
        "precipitation_probability_max": [80, 10],
    },
}


class FakeWeather:
    """An Open-Meteo that lives inside the test, and remembers what was sent to it."""

    def __init__(self, *places: dict[str, Any], status: int = 200) -> None:
        self.places = places
        self.status = status
        self.requests: list[httpx.Request] = []
        self.http = internet_client(10, httpx.MockTransport(self.answer))

    def answer(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        if request.url.host == "geocoding-api.open-meteo.com":
            body = {"results": self.places} if self.places else {}
            return httpx.Response(self.status, json=body)
        return httpx.Response(self.status, json=FORECAST)


class FakeTasks:
    """A Node.js that always gives this answer, and remembers what was sent to it."""

    def __init__(self, outcome: str, *tasks: dict[str, Any], status: int = 200) -> None:
        self.body = {"outcome": outcome, "total": len(tasks), "tasks": tasks}
        self.status = status
        self.requests: list[httpx.Request] = []

    def answer(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        return httpx.Response(self.status, json=self.body)

    def toolbox(self) -> Toolbox:
        transport = httpx.MockTransport(self.answer)
        api = TasksApi(local_client("http://api", 5, transport))
        return Toolbox(
            [ListTasks(api), AddTask(api), CompleteTask(api), SetReminder(api)]
        )
