"""Makes documents searchable, a few pieces at a time. The worker decides when."""

import asyncio
import time
from collections.abc import Generator
from contextlib import contextmanager

from app.documents.embeddings import Embedder
from app.documents.piece_store import Job, PieceStore
from app.documents.pieces import cut
from app.documents.texts import DocumentTexts

# One step takes one to five seconds, depending on how busy the computer is. That is the
# longest a chat may have to share the computer with it.
PIECES_AT_ONCE = 4
PAGES_AT_ONCE = 20


class ChatActivity:
    """Knows whether an answer is being written. Chat always goes first."""

    def __init__(self, rest_seconds: float = 3) -> None:
        self._answers = 0
        self._rest_seconds = rest_seconds
        self._last_end = float("-inf")
        self._is_idle = asyncio.Event()
        self._is_idle.set()

    @property
    def is_answering(self) -> bool:
        return self._answers > 0

    @contextmanager
    def answer(self) -> Generator[None]:
        self._answers += 1
        self._is_idle.clear()
        try:
            yield
        finally:
            self._answers -= 1
            self._last_end = time.monotonic()
            if not self.is_answering:
                self._is_idle.set()

    async def quiet(self) -> None:
        """Waits until no answer is running, and a little longer for the next message."""
        while True:
            await self._is_idle.wait()
            seconds_left = self._last_end + self._rest_seconds - time.monotonic()
            if seconds_left <= 0:
                return
            await asyncio.sleep(seconds_left)


class Preparer:
    """Every step is saved. So a restart loses at most the few pieces that the model was
    working on.
    """

    def __init__(
        self, store: PieceStore, texts: DocumentTexts, embedder: Embedder
    ) -> None:
        self._store = store
        self._texts = texts
        self._embedder = embedder

    @property
    def model(self) -> str:
        return self._embedder.model

    async def delete(self, user_id: str, document_id: str) -> None:
        """Removes everything that we know about a document."""
        await self._store.delete(user_id, document_id)
        await self._texts.delete(user_id, document_id)

    async def step(self, user_id: str, document_id: str, title: str) -> bool:
        """Does a small part of the work. Returns False if there is nothing left."""
        job = await self._store.find(user_id, document_id)
        if job is None:
            page = await self._texts.find(user_id, document_id, first=1, limit=1)
            if page.total == 0:
                return False  # Deleted in the meantime.
            await self._store.add(user_id, document_id, title)
            return True
        if job.is_done:
            return False
        if not job.is_cut:
            await self._cut(job)
            return True
        pieces = await self._store.without_embedding(job, PIECES_AT_ONCE)
        if not pieces:
            await self._store.finish(job)
            return False
        vectors = await self._embedder.pieces(job.title, [one.text for one in pieces])
        await self._store.save_embeddings(job, pieces, vectors)
        return True

    async def _cut(self, job: Job) -> None:
        await self._store.clear(job)  # A restart may have left half of them.
        total = 0
        first_page = 1
        while True:
            text = await self._texts.find(
                job.user_id, job.document_id, first_page, PAGES_AT_ONCE
            )
            pieces = [(page.number, one) for page in text.pages for one in cut(page.text)]
            if pieces:
                await self._store.add_pieces(job, pieces, first=total)
            total += len(pieces)
            first_page += PAGES_AT_ONCE
            if first_page > text.total:
                break
        await self._store.finish_cutting(job, total)
