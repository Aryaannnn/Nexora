"""The pieces of the documents and their embeddings. Only this service uses them."""

from collections.abc import AsyncGenerator, Iterable, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any, Protocol

import numpy as np
from pymongo import ASCENDING, TEXT, UpdateOne
from pymongo.asynchronous.database import AsyncDatabase

from app.contracts import PreparingDocument
from app.documents.embeddings import Vectors

MAX_FAILURES = 3
ROWS_AT_ONCE = 1000  # 3 MB of embeddings. More would only need more memory.


@dataclass(frozen=True)
class Job:
    """A document that is not fully prepared yet. It carries its owner along."""

    user_id: str
    document_id: str
    title: str
    is_cut: bool


@dataclass(frozen=True)
class Piece:
    id: str
    document_id: str
    page: int
    text: str


class PieceStore(Protocol):
    # For the background work, which serves everybody.
    async def prepare(self) -> None: ...
    async def add(self, user_id: str, document_id: str, title: str) -> None: ...
    async def next_job(self) -> Job | None: ...
    async def clear(self, job: Job) -> None: ...
    async def add_pieces(
        self, job: Job, pieces: Sequence[tuple[int, str]], first: int
    ) -> None: ...
    async def finish_cutting(self, job: Job, total: int) -> None: ...
    async def without_embedding(self, job: Job, limit: int) -> list[Piece]: ...
    async def save_embeddings(
        self, job: Job, pieces: Sequence[Piece], vectors: Vectors
    ) -> None: ...
    async def finish(self, job: Job) -> None: ...
    async def count_failure(self, job: Job) -> None: ...

    # For requests. Each needs the user's ID, so forgetting the owner is impossible.
    async def progress(self, user_id: str) -> list[PreparingDocument]: ...
    async def delete(self, user_id: str, document_id: str) -> None: ...
    def embeddings(
        self, user_id: str, document_id: str | None = None
    ) -> AsyncGenerator[tuple[list[str], Vectors]]: ...
    async def with_words(
        self, user_id: str, words: str, limit: int, document_id: str | None = None
    ) -> list[str]: ...
    async def titles(self, user_id: str, ids: Iterable[str]) -> dict[str, str]: ...
    async def load(self, user_id: str, ids: Iterable[str]) -> dict[str, Piece]: ...


class MongoPieces:
    """Every embedding is saved together with the name of the model that made it.

    Embeddings of different models cannot be compared. So a search uses only those of the
    current model, and a document that was prepared with another one is prepared again.
    """

    def __init__(self, database: AsyncDatabase[dict[str, Any]], model: str) -> None:
        self._pieces = database["document_pieces"]
        self._documents = database["document_searches"]
        self._model = model

    async def prepare(self) -> None:
        """Creates the indexes, and gives documents that failed a new chance."""
        await self._pieces.create_index(
            [("userId", ASCENDING), ("documentId", ASCENDING), ("model", ASCENDING)]
        )
        await self._pieces.create_index([("userId", ASCENDING), ("model", ASCENDING)])
        # MongoDB's own word search. The user's ID comes first, so it looks only at that
        # part of the index. "run" also finds "running", by the rules of English.
        await self._pieces.create_index(
            [("userId", ASCENDING), ("text", TEXT)],
            default_language="english",
            language_override="noSuchField",
        )
        await self._documents.create_index(
            [("failures", ASCENDING), ("addedAt", ASCENDING)]
        )
        await self._documents.create_index([("userId", ASCENDING)])
        await self._documents.update_many(
            {"failures": {"$gt": 0}}, {"$set": {"failures": 0}}
        )

    async def add(self, user_id: str, document_id: str, title: str) -> None:
        """Adding the same document again changes nothing."""
        new = {"title": title, "isCut": False, "total": None, "model": None}
        await self._documents.update_one(
            {"_id": document_id, "userId": user_id},
            {"$setOnInsert": {**new, "failures": 0, "addedAt": datetime.now(UTC)}},
            upsert=True,
        )

    async def next_job(self) -> Job | None:
        found = await self._documents.find_one(
            {"failures": {"$lt": MAX_FAILURES}, "model": {"$ne": self._model}},
            sort=[("failures", ASCENDING), ("addedAt", ASCENDING)],
        )
        if found is None:
            return None
        return Job(found["userId"], found["_id"], found["title"], found["isCut"])

    async def clear(self, job: Job) -> None:
        await self._pieces.delete_many(_pieces_of(job))

    async def add_pieces(
        self, job: Job, pieces: Sequence[tuple[int, str]], first: int
    ) -> None:
        await self._pieces.insert_many(
            {
                **{"_id": f"{job.document_id}:{number:06}", **_pieces_of(job)},
                **{"page": page, "text": text, "model": None, "embedding": None},
            }
            for number, (page, text) in enumerate(pieces, first)
        )

    async def finish_cutting(self, job: Job, total: int) -> None:
        change = {"$set": {"isCut": True, "total": total}}
        await self._documents.update_one(_record_of(job), change)

    async def without_embedding(self, job: Job, limit: int) -> list[Piece]:
        rows = self._pieces.find({**_pieces_of(job), "model": {"$ne": self._model}})
        found = await rows.sort("_id", ASCENDING).limit(limit).to_list()
        return [_to_piece(row) for row in found]

    async def save_embeddings(
        self, job: Job, pieces: Sequence[Piece], vectors: Vectors
    ) -> None:
        # Changes pieces and never adds one. So nothing comes back if the document was
        # deleted while the model was working.
        await self._pieces.bulk_write(
            [
                UpdateOne(
                    {"_id": piece.id, **_pieces_of(job)},
                    {"$set": {"model": self._model, "embedding": vector.tobytes()}},
                )
                for piece, vector in zip(pieces, vectors, strict=True)
            ]
        )

    async def finish(self, job: Job) -> None:
        change = {"$set": {"model": self._model, "failures": 0}}
        await self._documents.update_one(_record_of(job), change)

    async def count_failure(self, job: Job) -> None:
        await self._documents.update_one(_record_of(job), {"$inc": {"failures": 1}})

    async def progress(self, user_id: str) -> list[PreparingDocument]:
        unfinished = {"userId": user_id, "model": {"$ne": self._model}}
        result: list[PreparingDocument] = []
        async for row in self._documents.find(unfinished).sort("addedAt", ASCENDING):
            done = await self._pieces.count_documents(
                {"userId": user_id, "documentId": row["_id"], "model": self._model}
            )
            result.append(
                PreparingDocument(
                    document_id=row["_id"],
                    done=done,
                    total=row["total"],
                    has_failed=row["failures"] >= MAX_FAILURES,
                )
            )
        return result

    async def delete(self, user_id: str, document_id: str) -> None:
        await self._documents.delete_one({"_id": document_id, "userId": user_id})
        await self._pieces.delete_many({"userId": user_id, "documentId": document_id})

    async def embeddings(
        self, user_id: str, document_id: str | None = None
    ) -> AsyncGenerator[tuple[list[str], Vectors]]:
        """All embeddings of one person, or of one of their files.

        They come a few at a time, so memory use stays small.
        """
        rows = self._pieces.find(
            {**_files_of(user_id, document_id), "model": self._model},
            {"embedding": True},
            batch_size=ROWS_AT_ONCE,
        )
        async with rows:
            while found := await rows.to_list(ROWS_AT_ONCE):
                numbers = b"".join(row["embedding"] for row in found)
                vectors = np.frombuffer(numbers, dtype=np.float32)
                yield [row["_id"] for row in found], vectors.reshape(len(found), -1)

    async def with_words(
        self, user_id: str, words: str, limit: int, document_id: str | None = None
    ) -> list[str]:
        """Pieces with at least one of the words, the best ones first."""
        score = {"$meta": "textScore"}
        rows = self._pieces.find(
            {**_files_of(user_id, document_id), "$text": {"$search": words}},
            {"score": score},
        )
        found = await rows.sort([("score", score)]).limit(limit).to_list()
        return [row["_id"] for row in found]

    async def load(self, user_id: str, ids: Iterable[str]) -> dict[str, Piece]:
        wanted = {"userId": user_id, "_id": {"$in": list(ids)}}
        found = await self._pieces.find(wanted, {"embedding": False}).to_list()
        return {row["_id"]: _to_piece(row) for row in found}

    async def titles(self, user_id: str, ids: Iterable[str]) -> dict[str, str]:
        wanted = {"userId": user_id, "_id": {"$in": list(ids)}}
        found = await self._documents.find(wanted, {"title": True}).to_list()
        return {row["_id"]: row["title"] for row in found}


def _files_of(user_id: str, document_id: str | None) -> dict[str, str]:
    """The filter for one file, or for all files. It always includes the owner."""
    return {"userId": user_id, **({"documentId": document_id} if document_id else {})}


def _record_of(job: Job) -> dict[str, str]:
    return {"_id": job.document_id, "userId": job.user_id}


def _pieces_of(job: Job) -> dict[str, str]:
    return {"userId": job.user_id, "documentId": job.document_id}


def _to_piece(row: dict[str, Any]) -> Piece:
    return Piece(row["_id"], row["documentId"], row["page"], row["text"])
