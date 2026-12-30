"""The background work: jobs that run twice, break off, or find nothing to do."""

import asyncio
import json
import sys
from collections.abc import Sequence
from dataclasses import dataclass, field, replace
from pathlib import Path
from typing import Any
from uuid import UUID, uuid4

import httpx2 as httpx
import pytest
from celery import Celery
from fastapi.testclient import TestClient

from app.clients.jobs_api import ChatPauses, JobsApi
from app.contracts import DocumentJob, JobReply, OrderedJob, ReportJob
from app.core.config import Settings
from app.core.ollama import OllamaClient
from app.core.outgoing import local_client
from app.documents.preparing import ChatActivity
from app.documents.reading import DocumentReader
from app.jobs.document_job import DocumentWork, Order
from app.jobs.queue import QUEUES, TASK, RedisJobs, Step, create_celery
from app.jobs.watchdog import Watchdog, is_busy, show_work
from tests.helpers import SECRET, FakeJobs, build_app, fake_ollama
from tests.test_document_search import ADA, EVE, World, in_world, new_world, until

HEADERS = {"authorization": f"Bearer {SECRET}"}


@dataclass
class FakeOffice:
    """A Node.js that keeps to the same rules: one token, and an end."""

    documents: dict[str, DocumentJob] = field(default_factory=dict)
    reports: list[ReportJob] = field(default_factory=list)
    order: Order = "go-on"
    is_away = False

    def add(self, document_id: str, step: Step, user: str = ADA) -> None:
        self.documents[document_id] = DocumentJob(
            **{"document_id": UUID(document_id), "user_id": user, "kind": "txt"},
            **{"title": "a.pdf", "step": step, "token": uuid4()},
        )

    async def claim(self, document_id: str, model: str) -> DocumentJob | None:
        if self.is_away:
            raise httpx.ConnectError("connection refused")
        return self.documents.pop(document_id, None)

    async def report(self, document_id: str, report: ReportJob) -> JobReply:
        if self.is_away:
            raise httpx.ConnectError("connection refused")
        self.reports.append(report)
        return JobReply(order=self.order)

    @property
    def end(self) -> str:
        return self.reports[-1].state


@dataclass
class FakeChat:
    is_free: bool = True

    async def is_quiet(self) -> bool:
        await asyncio.sleep(0)
        return self.is_free


def new_work(
    world: World, office: FakeOffice, folder: Path = Path("none"), **more: Any
) -> DocumentWork:
    work = DocumentWork(
        office=office,
        chat=FakeChat(),
        reader=DocumentReader(folder),
        texts=world.texts,
        preparer=world.preparer,
        report_seconds=0.02,
        end_pauses=(0, 0),
    )
    return replace(work, **more)


@in_world
async def test_a_job_that_runs_twice_does_no_harm(world: World) -> None:
    document = await world.add(*[f"Page {number} about a car." for number in range(9)])
    office = FakeOffice()
    work = new_work(world, office)
    for _ in range(2):
        office.add(document, "prepare")
        await work.run(document)
        assert office.end == "prepared"
    await work.run(document)  # Now there is nothing to do any more.
    ends = [report.state for report in office.reports if report.state != "working"]
    assert ends == ["prepared", "prepared"]
    assert await world.database["document_pieces"].count_documents({}) == 9
    asked = [prompt for prompt in world.model.prompts if prompt.startswith("title")]
    assert len(asked) == len(set(asked)) == 9  # Nothing was done twice.


@in_world
async def test_two_jobs_at_the_same_time_leave_nothing_twice(world: World) -> None:
    document = await world.add(*[f"Page {number} about a car." for number in range(9)])
    offices = [FakeOffice(), FakeOffice()]  # Even if Node.js allowed it to both.
    for office in offices:
        office.add(document, "prepare")
    await asyncio.gather(*(new_work(world, one).run(document) for one in offices))
    # One of them may have failed. Then Node.js orders it again.
    offices[0].add(document, "prepare")
    await new_work(world, offices[0]).run(document)
    assert offices[0].end == "prepared"
    pieces = world.database["document_pieces"]
    assert await pieces.count_documents({"model": "embed"}) == 9
    assert await pieces.count_documents({}) == 9


@in_world
async def test_goes_on_where_a_dead_worker_stopped(world: World) -> None:
    document = await world.add(*[f"Page {number} about a car." for number in range(12)])
    office = FakeOffice()
    office.add(document, "prepare")
    job = asyncio.create_task(new_work(world, office).run(document))

    async def has_begun() -> bool:
        return len(world.model.prompts) >= 4

    await until(has_begun)
    job.cancel()  # It dies: nothing is reported and nothing is tidied up.
    await asyncio.wait([job])
    assert all(report.state == "working" for report in office.reports)

    world.restart()
    office.add(document, "prepare")
    await new_work(world, office).run(document)
    assert office.end == "prepared"
    assert await world.database["document_pieces"].count_documents({}) == 12
    assert len(world.model.prompts) <= 12 + 4  # At most one step was lost.


@in_world
async def test_a_deleted_document_leaves_nothing(world: World) -> None:
    document = await world.add(*[f"Page {number} about a car." for number in range(40)])
    other = await world.add("Another car.", user=EVE)
    office = FakeOffice()
    office.add(document, "prepare")
    office.order = "gone"  # The person deletes it while the job runs.
    await new_work(world, office).run(document)
    for name in ("document_pages", "document_pieces", "document_searches"):
        assert await world.database[name].count_documents({"userId": ADA}) == 0
    assert (await world.texts.find(EVE, other, 1, 1)).total == 1
    await new_work(world, FakeOffice()).run(document)  # A job that comes too late.


@in_world
async def test_deleting_stops_a_file_that_is_being_read(world: World) -> None:
    document = str(uuid4())
    office = FakeOffice(order="gone")
    office.add(document, "read")
    folder = Path(__file__).parent
    endless = (sys.executable, "-I", "-c", "while True: pass")
    reader = DocumentReader(folder, program=endless)
    # Any existing file will do: the program does not look at it.
    object.__setattr__(reader, "folder", ExistingFile(folder))
    async with asyncio.timeout(10):
        await new_work(world, office, reader=reader).run(document)
    assert await world.count() == 0


class ExistingFile(type(Path())):  # type: ignore[misc]
    """A folder in which every name leads to this test file."""

    def __truediv__(self, _name: object) -> Path:
        return Path(__file__)


@in_world
async def test_a_lost_document_is_left_alone(world: World) -> None:
    document = await world.add(*[f"Page {number} about a car." for number in range(40)])
    office = FakeOffice(order="lost")
    office.add(document, "prepare")
    await new_work(world, office).run(document)
    assert {report.state for report in office.reports} == {"working"}
    assert (await world.texts.find(ADA, document, 1, 1)).total == 40


@in_world
async def test_works_only_for_the_owner(world: World) -> None:
    document = await world.add("My car is red.", user=EVE)
    office = FakeOffice()
    office.add(document, "prepare", user=ADA)  # This cannot happen. Still, no harm.
    await new_work(world, office).run(document)
    assert await world.database["document_pieces"].count_documents({}) == 0
    assert (await world.texts.find(EVE, document, 1, 1)).total == 1


@in_world
async def test_says_whose_fault_it_is(world: World) -> None:
    document = await world.add("My car is red.")
    office = FakeOffice()

    async def end_of_a_job() -> str:
        office.add(document, "prepare")
        await new_work(world, office).run(document)
        return office.end

    world.model.status = 404
    assert await end_of_a_job() == "away"
    world.model.is_running = False
    assert await end_of_a_job() == "away"
    world.model.is_running = True
    world.model.status = 500
    assert await end_of_a_job() == "failed"
    world.model.status = 200
    assert await end_of_a_job() == "prepared"


def test_no_text_in_the_log_when_something_breaks(
    caplog: pytest.LogCaptureFixture,
) -> None:
    async def run() -> str:
        async with new_world() as world:
            document = await world.add("The secret recipe.")
            world.model.refuses = "secret"
            office = FakeOffice()
            office.add(document, "prepare")
            await new_work(world, office).run(document)
            assert office.end == "failed"
            return document

    document = asyncio.run(run())
    logged = " ".join(str(vars(one)) for one in caplog.records)
    assert document in logged
    assert "recipe" not in logged
    assert "a.pdf" not in logged


@in_world
async def test_node_js_away_is_no_disaster(world: World) -> None:
    document = await world.add("My car is red.")
    office = FakeOffice()
    office.add(document, "prepare")
    office.is_away = True
    await new_work(world, office).run(document)
    assert office.documents and not office.reports


@in_world
async def test_chat_goes_first(world: World) -> None:
    document = await world.add("My car is red.")
    office = FakeOffice()
    office.add(document, "prepare")
    chat = FakeChat(is_free=False)
    job = asyncio.create_task(new_work(world, office, chat=chat).run(document))
    await asyncio.sleep(0.3)
    assert world.model.prompts == [] and not job.done()
    assert office.end == "working"  # It keeps the document meanwhile.
    chat.is_free = True
    await asyncio.wait_for(job, 5)
    assert office.end == "prepared"


@in_world
async def test_a_new_file_does_not_wait_for_a_big_one(world: World) -> None:
    document = await world.add(*[f"Page {number} about a car." for number in range(200)])
    office = FakeOffice(order="pause")
    office.add(document, "prepare")
    await new_work(world, office).run(document)
    assert office.end == "paused"
    assert len(world.model.prompts) < 200
    assert office.reports[-1].has_progress
    # A big file also makes room by itself after a while.
    office = FakeOffice()
    office.add(document, "prepare")
    await new_work(world, office, slice_seconds=0.01).run(document)
    assert office.end == "paused"


def test_reads_a_file_for_its_owner(tmp_path: Path) -> None:
    @in_world
    async def run(world: World) -> None:
        document = str(uuid4())
        (tmp_path / document).write_text("Hello", "utf-8")
        office = FakeOffice()
        for _ in range(2):  # Twice, with the same result.
            office.add(document, "read")
            await new_work(world, office, tmp_path).run(document)
            [result] = [office.reports[-1].result]
            assert office.end == "read" and result
            assert (result.problem, result.page_count) == (None, 1)
        assert (await world.texts.find(ADA, document, 1, 9)).total == 1
        assert (await world.texts.find(EVE, document, 1, 9)).total == 0

        (tmp_path / document).unlink()
        office.add(document, "read")
        await new_work(world, office, tmp_path).run(document)
        result = office.reports[-1].result
        assert result and result.problem == "damaged"

    run()


# The addresses


def test_only_our_own_services_get_in() -> None:
    client = TestClient(build_app())
    assert client.get("/internal/jobs").status_code == 401
    assert client.post("/internal/jobs", json={"jobs": []}).status_code == 401
    assert client.get("/internal/jobs/pause").status_code == 401


def test_takes_orders_and_says_how_the_queue_is_doing() -> None:
    jobs = FakeJobs()
    ollama = fake_ollama("embed:latest")
    client = TestClient(build_app(jobs=jobs, ollama=ollama), headers=HEADERS)
    document = str(uuid4())
    body = {"jobs": [{"documentId": document, "step": "read"}]}
    assert client.post("/internal/jobs", json=body).status_code == 204
    assert jobs.ordered == [(document, "read")]
    rest = {"model": "embed", "problem": None}
    queue: dict[str, object] = {
        "isRedisRunning": True,
        "isWorkerRunning": True,
        "waiting": 1,
    }
    assert client.get("/internal/jobs").json() == {**queue, **rest}

    jobs.is_running = False
    assert client.post("/internal/jobs", json=body).status_code == 503
    queue = {"isRedisRunning": False, "isWorkerRunning": False, "waiting": None}
    assert client.get("/internal/jobs").json() == {**queue, **rest}
    # Nothing but IDs gets in.
    more = {"jobs": [{"documentId": document, "step": "read", "title": "a.pdf"}]}
    assert client.post("/internal/jobs", json=more).status_code == 422


def test_says_what_is_missing_in_ollama() -> None:
    def problem_with(ollama: OllamaClient) -> object:
        client = TestClient(build_app(ollama=ollama), headers=HEADERS)
        return client.get("/internal/jobs").json()["problem"]

    assert problem_with(fake_ollama("another:latest")) == "model-missing"
    assert problem_with(fake_ollama(running=False)) == "ollama-down"


def test_chat_never_waits_for_the_queue() -> None:
    @in_world
    async def run(world: World) -> None:
        class Stuck(FakeJobs):
            async def ping(self) -> object:
                raise AssertionError("nobody may ask")

        app = build_app(jobs=Stuck(), pieces=world.store)
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://ai") as client:
            headers = {**HEADERS, "x-user-id": ADA}
            answer = await client.get("/internal/documents/progress", headers=headers)
            assert answer.status_code == 200

    run()


def test_the_worker_hears_when_an_answer_is_being_written(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr("app.api.jobs.PAUSE_SECONDS", 0.05)
    activity = ChatActivity(rest_seconds=0)
    monkeypatch.setattr("app.main.ChatActivity", lambda: activity)
    client = TestClient(build_app(), headers=HEADERS)
    assert client.get("/internal/jobs/pause").json() == {"isQuiet": True}
    with activity.answer():
        assert client.get("/internal/jobs/pause").json() == {"isQuiet": False}


def test_without_the_ai_service_nobody_waits_for_an_answer() -> None:
    async def ask(answer: httpx.Response | Exception) -> bool:
        def reply(_request: httpx.Request) -> httpx.Response:
            if isinstance(answer, Exception):
                raise answer
            return answer

        http = local_client("http://ai", 5, httpx.MockTransport(reply))
        return await ChatPauses(http, SECRET).is_quiet()

    assert asyncio.run(ask(httpx.ConnectError("refused")))
    assert not asyncio.run(ask(httpx.ReadTimeout("slow")))
    assert not asyncio.run(ask(httpx.Response(500)))
    assert asyncio.run(ask(httpx.Response(200, json={"isQuiet": True})))


def test_asks_node_js_with_the_secret() -> None:
    requests: list[httpx.Request] = []

    def reply(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        return httpx.Response(204)

    http = local_client("http://api", 5, httpx.MockTransport(reply))
    assert asyncio.run(JobsApi(http, SECRET).claim("an-id", "embed")) is None
    assert requests[0].headers["authorization"] == f"Bearer {SECRET}"
    assert json.loads(requests[0].content) == {"model": "embed"}


# The queue


@pytest.fixture
def settings(monkeypatch: pytest.MonkeyPatch) -> Settings:
    monkeypatch.setenv("MONGODB_URI", "mongodb://localhost")
    monkeypatch.setenv("AI_SERVICE_SECRET", "x" * 32)
    monkeypatch.setenv("REDIS_PASSWORD", "hunter2" * 5)
    return Settings()


def sent(celery: Celery, jobs: Sequence[OrderedJob], settings: Settings) -> list[Any]:
    """What would be in Redis. Kombu has a queue in memory, for tests."""
    redis_jobs = RedisJobs(settings)
    redis_jobs._celery = celery
    asyncio.run(redis_jobs.order(jobs))
    messages = []
    with celery.connection_for_read() as connection:
        for name in QUEUES.values():
            queue = connection.SimpleQueue(name)
            while queue.qsize():
                messages.append((name, queue.get(block=False)))
    return messages


def test_a_job_carries_nothing_but_the_id(settings: Settings) -> None:
    celery = create_celery(settings)
    celery.conf.broker_url = "memory://"
    first, second = uuid4(), uuid4()
    jobs = [
        OrderedJob(document_id=first, step="prepare"),
        OrderedJob(document_id=second, step="read"),
    ]
    messages = sent(celery, jobs, settings)
    assert [name for name, _ in messages] == [QUEUES["read"], QUEUES["prepare"]]
    message = messages[1][1]
    assert message.content_type == "application/json"
    assert message.payload[:2] == [[str(first)], {}]
    assert message.headers["task"] == TASK
    everything = str(message.body) + str(message.headers) + str(message.properties)
    assert "hunter2" not in everything


def test_the_queue_never_uses_pickle(settings: Settings) -> None:
    conf = create_celery(settings).conf
    assert conf.accept_content == ["json"]
    assert conf.task_serializer == "json"
    assert conf.result_backend is None
    assert (conf.worker_concurrency, conf.worker_prefetch_multiplier) == (1, 1)
    assert not conf.worker_enable_remote_control


def test_the_watchdog_barks_only_when_nobody_works() -> None:
    watchdog = Watchdog(limit=30)
    assert not watchdog.is_stuck(0, False, now=0)  # Nothing to do.
    assert not watchdog.is_stuck(5, True, now=1000)  # A long job.
    assert not watchdog.is_stuck(5, False, now=1001)  # Between two jobs.
    assert not watchdog.is_stuck(5, True, now=1002)
    assert not watchdog.is_stuck(5, False, now=1040)  # Counts from the start again.
    assert not watchdog.is_stuck(5, False, now=1069)
    assert watchdog.is_stuck(5, False, now=1070)


def test_a_running_job_shows_that_it_works(tmp_path: Path) -> None:
    async def run() -> None:
        file = tmp_path / "busy"
        assert not is_busy(file)
        sign = asyncio.create_task(show_work(file))
        await asyncio.sleep(0.01)
        assert is_busy(file)
        sign.cancel()

    asyncio.run(run())
