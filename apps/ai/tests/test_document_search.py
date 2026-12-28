"""Searching in documents, with a real MongoDB and a model that lives in the test."""

import asyncio
import os
from collections.abc import AsyncGenerator, Awaitable, Callable
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
from typing import Any
from uuid import uuid4

import httpx2 as httpx
import numpy as np
import pytest
from fastapi.testclient import TestClient
from pymongo import AsyncMongoClient
from pymongo.asynchronous.database import AsyncDatabase

from app.core.ollama import BrokenAnswerError
from app.documents.embeddings import Embedder, document_prompt, question_prompt
from app.documents.piece_store import MongoPieces
from app.documents.pieces import OVERLAP_LETTERS, PIECE_LETTERS, cut
from app.documents.preparing import ChatActivity, Preparer
from app.documents.search import DocumentSearch, combine, has_the_words
from app.documents.texts import MongoTexts
from tests.helpers import SECRET, build_app, fake_ollama, says

ADA = "a" * 24
EVE = "e" * 24
DATABASE = "assistant_search_test"  # Only for tests. It never holds real data.

# Words about the same topic point in the same direction. A tiny "meaning".
TOPICS = [{"car", "vehicle", "engine"}, {"cat", "pet", "kitten"}, {"rain", "weather"}]


class FakeModel:
    """Gives embeddings, and remembers what it was asked."""

    def __init__(self) -> None:
        self.prompts: list[str] = []
        self.models: list[str] = []
        self.status = 200
        self.is_running = True
        self.refuses = ""

    def __call__(self, request: dict[str, Any]) -> httpx.Response:
        if not self.is_running:
            raise httpx.ConnectError("connection refused")
        prompts: list[str] = request["input"]
        if self.refuses and any(self.refuses in prompt for prompt in prompts):
            return httpx.Response(500, json={"error": "no"})
        if self.status != 200:
            return httpx.Response(self.status, json={"error": "no"})
        self.prompts += prompts
        self.models.append(request["model"])
        return httpx.Response(200, json={"embeddings": [*map(self.vector, prompts)]})

    @staticmethod
    def vector(prompt: str) -> list[float]:
        words = set(prompt.lower().replace(".", " ").replace("?", " ").split())
        # A text about none of the topics is not similar to any question.
        rest = [0.0, 0.5] if prompt.startswith("title") else [0.5, 0.0]
        return [*(3.0 * len(topic & words) for topic in TOPICS), *rest]


@dataclass
class World:
    database: AsyncDatabase[dict[str, Any]]
    model: FakeModel = field(default_factory=FakeModel)
    activity: ChatActivity = field(default_factory=lambda: ChatActivity(0))

    def __post_init__(self) -> None:
        self.restart()

    def restart(self, model: str = "embed") -> None:
        """Builds everything again. Only MongoDB remembers what happened before."""
        self.texts = MongoTexts(self.database)
        self.store = MongoPieces(self.database, model)
        embedder = Embedder(fake_ollama(embed=self.model), model)
        self.preparer = Preparer(
            self.store, self.texts, embedder, self.activity, retry_seconds=0.02
        )
        self.search = DocumentSearch(self.store, embedder)

    async def add(self, *pages: str, user: str = ADA, title: str = "a.pdf") -> str:
        document_id = str(uuid4())
        await self.texts.save(user, document_id, list(pages))
        await self.preparer.add(user, document_id, title)
        return document_id

    async def work(self) -> None:
        while await self.preparer.step():
            pass

    async def find(self, question: str, user: str = ADA) -> list[tuple[str, int]]:
        found = await self.search.find(user, question)
        return [(piece.document_id, piece.page) for piece in found.pieces]

    async def count(self) -> int:
        names = ("document_pages", "document_pieces", "document_searches")
        return sum([await self.database[name].count_documents({}) for name in names])


@asynccontextmanager
async def new_world() -> AsyncGenerator[World]:
    uri = os.environ.get("MONGODB_TEST_URI", "mongodb://127.0.0.1:27017")
    async with AsyncMongoClient[dict[str, Any]](
        uri, serverSelectionTimeoutMS=3000
    ) as mongo:
        await mongo.drop_database(DATABASE)
        world = World(mongo[DATABASE])
        await world.store.prepare()
        try:
            yield world
        finally:
            await mongo.drop_database(DATABASE)


def in_world(test: Callable[[World], Awaitable[None]]) -> Callable[[], None]:
    async def run() -> None:
        async with new_world() as world:
            await test(world)

    def wrapper() -> None:
        asyncio.run(run())

    wrapper.__name__ = test.__name__
    return wrapper


async def until(check: Callable[[], Awaitable[object]]) -> None:
    for _ in range(300):
        if await check():
            return
        await asyncio.sleep(0.01)
    raise AssertionError("waited too long")


# Cutting


def test_pieces_overlap_and_lose_nothing() -> None:
    sentences = [f"This is sentence number {number} of a page." for number in range(200)]
    pieces = cut(" ".join(sentences))
    assert max(map(len, pieces)) <= PIECE_LETTERS
    assert all(any(one in piece for piece in pieces) for one in sentences)
    for before, after in zip(pieces, pieces[1:], strict=False):
        assert after.startswith("This is") and before.endswith(".")
        assert after[:40] in before  # The overlap.


@pytest.mark.parametrize("text", ["", " \n ", "Short.", "x" * 5000, "没有空格" * 900])
def test_cutting_handles_unusual_texts(text: str) -> None:
    pieces = cut(text)
    assert all(piece and len(piece) <= PIECE_LETTERS for piece in pieces)
    assert sum(map(len, pieces)) >= len(text.strip())
    assert len(pieces) <= len(text) / (PIECE_LETTERS / 2 - OVERLAP_LETTERS) + 1


# Embeddings


def test_uses_the_forms_of_the_model_card() -> None:
    assert question_prompt("Why?") == "task: search result | query: Why?"
    assert document_prompt("a.pdf", "Text") == "title: a.pdf | text: Text"
    assert document_prompt("", "Text") == "title: none | text: Text"


@pytest.mark.parametrize(
    "answer",
    [{}, {"embeddings": []}, {"embeddings": [[]]}, {"embeddings": [["x"]]}]
    + [{"embeddings": [[0, 0]]}, {"embeddings": [[1, 2], [3]]}, {"embeddings": None}],
)
def test_never_saves_a_broken_embedding(answer: object) -> None:
    ollama = fake_ollama(embed=lambda _request: httpx.Response(200, json=answer))
    with pytest.raises(BrokenAnswerError):
        asyncio.run(Embedder(ollama, "embed").pieces("a", ["b"]))


def test_embeddings_have_the_length_one() -> None:
    ollama = fake_ollama(
        embed=lambda _: httpx.Response(200, json={"embeddings": [[3, 4]]})
    )
    vector = asyncio.run(Embedder(ollama, "embed").question("a"))
    assert np.allclose(vector, [0.6, 0.8])


# Searching


@in_world
async def test_finds_by_meaning_with_the_right_page(world: World) -> None:
    document = await world.add("Nothing here.", "", "The engine is loud.", "A kitten.")
    await world.work()
    assert await world.find("Which vehicle?") == [(document, 3)]
    assert world.model.prompts[-1] == "task: search result | query: Which vehicle?"
    assert "title: a.pdf | text: The engine is loud." in world.model.prompts


@in_world
async def test_finds_by_words_what_has_no_similar_meaning(world: World) -> None:
    document = await world.add("Order AB-4711 was shipped.", "Order AB-9999 is late.")
    await world.work()
    assert await world.find("AB-4711") == [(document, 1)]
    # In MongoDB, these signs would mean "without this word" and "exactly this".
    assert await world.find('-"4711') == [(document, 1)]


@in_world
async def test_one_common_word_does_not_push_the_right_piece_down(world: World) -> None:
    document = await world.add(
        "The engine is loud.", "Buy bread.", "Bread is loud, buy it."
    )
    await world.work()
    # "buy" alone is not enough, because the question is about more than that.
    assert await world.search.by_words(ADA, "Where can people buy a cheap vehicle?") == []
    found = await world.find("Where can people buy a cheap vehicle?")
    assert found == [(document, 1)]


@in_world
async def test_says_so_when_nothing_fits(world: World) -> None:
    await world.add("The engine is loud.", "Order 4711 was shipped.")
    await world.work()
    for question in ["Will it rain?", "Who shipped the piano?", "???", "the of and"]:
        assert await world.find(question) == [], question


@in_world
async def test_shows_each_page_only_once(world: World) -> None:
    document = await world.add("The engine of the car is loud today. " * 100)
    await world.work()
    assert await world.find("vehicle") == [(document, 1)]


@in_world
async def test_never_finds_the_documents_of_another_person(world: World) -> None:
    mine = await world.add("My car is red.")
    theirs = await world.add("Their car is blue.", user=EVE)
    await world.work()
    assert await world.find("car") == [(mine, 1)]
    assert await world.find("car", user=EVE) == [(theirs, 1)]
    assert await world.find("blue") == []
    assert await world.find("car", user="f" * 24) == []
    # Not even if the ID of a piece became known.
    assert await world.store.load(ADA, [f"{theirs}:000000"]) == {}
    await world.preparer.delete(ADA, theirs)
    assert await world.find("car", user=EVE) == [(theirs, 1)]


def test_combining_prefers_what_is_high_in_both() -> None:
    ranking = combine(["a", "b", "x"], ["y", "b", "z"])
    assert ranking[0] == "b"
    assert sorted(ranking) == ["a", "b", "x", "y", "z"]
    assert combine(["a", "b"], []) == ["a", "b"]


@pytest.mark.parametrize(
    ("question", "text", "strict", "lenient"),
    [
        ("When does it open?", "Opening hours: 9 to 5", True, True),
        ("What is the price of the ticket?", "The price is 5", False, True),
        ("price ticket refund", "The price is 5", False, False),
        ("What is it?", "What is it?", False, False),
    ],
)
def test_important_words(question: str, text: str, strict: bool, lenient: bool) -> None:
    assert has_the_words(question, text, is_strict=True) == strict
    assert has_the_words(question, text, is_strict=False) == lenient


# Preparing in the background


@in_world
async def test_goes_on_after_a_restart(world: World) -> None:
    document = await world.add(
        *[f"Page {number} about a car." for number in range(1, 11)]
    )
    await world.preparer.step()  # Cuts.
    await world.preparer.step()  # Prepares the first four.
    [progress] = (await world.preparer.progress(ADA)).documents
    assert (progress.done, progress.total, progress.has_failed) == (4, 10, False)
    assert (await world.preparer.progress(EVE)).documents == []

    world.restart()
    await world.work()
    assert (await world.preparer.progress(ADA)).documents == []
    pieces = [prompt for prompt in world.model.prompts if prompt.startswith("title")]
    assert len(pieces) == len(set(pieces)) == 10  # Nothing was done twice.
    assert (document, 7) in await world.find("Page 7")


@in_world
async def test_a_restart_while_cutting_leaves_nothing_twice(world: World) -> None:
    await world.add("The first page.", "The second page.")
    job = await world.store.next_job()
    assert job and not job.is_cut
    await world.store.add_pieces(job, [(1, "The first page.")], first=0)
    world.restart()
    await world.work()
    assert await world.database["document_pieces"].count_documents({}) == 2


@in_world
async def test_another_model_prepares_everything_again(world: World) -> None:
    document = await world.add("My car is red.")
    await world.work()
    [piece] = await world.database["document_pieces"].find().to_list()
    assert piece["model"] == "embed"
    world.restart("better-embed")
    # Embeddings of the old model are never compared with those of the new one.
    assert await world.find("vehicle") == []
    await world.work()
    assert await world.find("vehicle") == [(document, 1)]
    [piece] = await world.database["document_pieces"].find().to_list()
    assert piece["model"] == world.model.models[-1] == "better-embed"


@in_world
async def test_a_missing_model_is_named_and_work_goes_on_later(world: World) -> None:
    document = await world.add("The engine is loud.", "Order 4711 was shipped.")
    world.model.status = 404
    work = asyncio.create_task(world.preparer.run())

    async def is_missing() -> bool:
        return (await world.preparer.progress(ADA)).problem == "model-missing"

    await until(is_missing)
    progress = await world.preparer.progress(ADA)
    assert (progress.model, progress.documents[0].done) == ("embed", 0)
    found = await world.search.find(ADA, "When was order 4711 sent?")
    assert found.problem == "model-missing"
    assert [piece.page for piece in found.pieces] == [2]  # Words still work.

    world.model.is_running = False
    assert (await world.search.find(ADA, "engine")).problem == "ollama-down"
    world.model.is_running = True
    world.model.status = 200  # Now it is downloaded.

    async def is_ready() -> bool:
        return not (await world.preparer.progress(ADA)).documents

    await until(is_ready)
    assert (await world.preparer.progress(ADA)).problem is None
    assert await world.find("vehicle") == [(document, 1)]
    work.cancel()


@in_world
async def test_a_bad_document_does_not_hold_up_the_others(world: World) -> None:
    bad = await world.add("Poison.")
    good = await world.add("My car is red.")
    world.model.refuses = "Poison"
    work = asyncio.create_task(world.preparer.run())

    async def only_one_failed() -> bool:
        documents = (await world.preparer.progress(ADA)).documents
        return [(str(one.document_id), one.has_failed) for one in documents] == [
            (bad, True)
        ]

    await until(only_one_failed)
    assert await world.find("vehicle") == [(good, 1)]
    work.cancel()


@in_world
async def test_deleting_removes_every_trace(world: World) -> None:
    document = await world.add("My car is red.")
    other = await world.add("Your car is blue.")
    await world.work()
    await world.preparer.delete(ADA, document)
    assert await world.find("car") == [(other, 1)]
    await world.preparer.delete(ADA, other)
    assert await world.count() == 0
    await world.preparer.add(ADA, document, "a.pdf")  # A late request from Node.js.
    assert await world.count() == 0


@in_world
async def test_deleting_while_the_model_works_leaves_nothing(world: World) -> None:
    document = await world.add("My car is red.")
    await world.preparer.step()
    job = await world.store.next_job()
    assert job
    pieces = await world.store.without_embedding(job, 4)
    await world.preparer.delete(ADA, document)
    await world.store.save_embeddings(job, pieces, np.ones((1, 4), np.float32))
    await world.store.finish(job)
    assert await world.count() == 0


@in_world
async def test_chat_goes_first(world: World) -> None:
    await world.add("My car is red.")
    with world.activity.answer():
        step = asyncio.create_task(world.preparer.step())
        await asyncio.sleep(0.2)
        assert not step.done()
        assert (await world.preparer.progress(ADA)).is_paused
    assert await asyncio.wait_for(step, 2)


def test_an_answer_counts_as_chat_until_it_ends() -> None:
    activity = ChatActivity(rest_seconds=0)
    with pytest.raises(ValueError, match="broken"), activity.answer():
        assert activity.is_answering
        raise ValueError("broken")
    assert not activity.is_answering


# The addresses that Node.js uses


def test_only_our_api_can_search() -> None:
    client = TestClient(build_app())
    user = {"x-user-id": ADA}
    body = {"question": "car"}
    address = "/internal/documents"
    assert client.post(f"{address}/search", json=body, headers=user).status_code == 401
    assert client.get(f"{address}/progress", headers=user).status_code == 401
    assert client.post(f"{address}/prepare", json={}).status_code == 401
    ours = {"authorization": f"Bearer {SECRET}"}
    assert client.post(f"{address}/search", json=body, headers=ours).status_code == 422
    for question in ["", "   ", "x" * 301]:
        response = client.post(
            f"{address}/search", json={"question": question}, headers={**ours, **user}
        )
        assert response.status_code == 422


@in_world
async def test_the_whole_way_through_the_service(world: World) -> None:
    ollama = fake_ollama(embed=world.model, chat=says("Hi"))
    app = build_app(ollama=ollama, texts=world.texts, pieces=world.store)
    transport = httpx.ASGITransport(app=app)
    headers = {"authorization": f"Bearer {SECRET}", "x-user-id": ADA}
    async with (
        app.router.lifespan_context(app),
        httpx.AsyncClient(
            transport=transport, base_url="http://ai/internal/documents", headers=headers
        ) as client,
    ):
        document_id = str(uuid4())
        await world.texts.save(ADA, document_id, ["Nothing.", "My car is red."])
        body = {"documentId": document_id, "userId": ADA, "title": "a.pdf"}
        assert (await client.post("/prepare", json=body)).status_code == 204

        async def is_ready() -> bool:
            return not (await client.get("/progress")).json()["documents"]

        await until(is_ready)
        found = await client.post("/search", json={"question": "vehicle"})
        piece = {"documentId": document_id, "page": 2, "text": "My car is red."}
        assert found.json() == {"problem": None, "model": "embed", "pieces": [piece]}
        assert (await client.delete(f"/{document_id}")).status_code == 204
        assert await world.count() == 0
