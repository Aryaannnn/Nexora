"""Makes documents searchable in the background, a few pieces at a time."""

import asyncio
import logging
import time
from collections.abc import Generator
from contextlib import contextmanager

import httpx2 as httpx

from app.contracts import SearchProgress
from app.core.ollama import BrokenAnswerError, ModelNotDownloadedError
from app.documents.embeddings import Embedder
from app.documents.piece_store import Job, PieceStore
from app.documents.pieces import cut
from app.documents.search import SearchProblem
from app.documents.texts import DocumentTexts

logger = logging.getLogger("app.preparing")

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
    """The waiting list is in MongoDB, and every step is saved. So a restart loses at most
    the few pieces that the model was working on. This works with one copy of the service.
    """

    def __init__(
        self,
        store: PieceStore,
        texts: DocumentTexts,
        embedder: Embedder,
        activity: ChatActivity,
        retry_seconds: float = 15,
    ) -> None:
        self._store = store
        self._texts = texts
        self._embedder = embedder
        self._activity = activity
        self._retry_seconds = retry_seconds
        self._news = asyncio.Event()
        self._problem: SearchProblem | None = None
        # Cutting adds pieces, and deleting removes them. Never both at once.
        self._changing = asyncio.Lock()

    async def add(self, user_id: str, document_id: str, title: str) -> None:
        async with self._changing:
            page = await self._texts.find(user_id, document_id, first=1, limit=1)
            if page.total == 0:
                return  # Deleted in the meantime.
            await self._store.add(user_id, document_id, title)
        self._news.set()

    async def delete(self, user_id: str, document_id: str) -> None:
        """Removes everything this service knows about a document."""
        async with self._changing:
            await self._store.delete(user_id, document_id)
            await self._texts.delete(user_id, document_id)

    async def progress(self, user_id: str) -> SearchProgress:
        documents = await self._store.progress(user_id)
        return SearchProgress(
            problem=self._problem if documents else None,
            model=self._embedder.model,
            is_paused=self._activity.is_answering,
            documents=documents,
        )

    async def run(self) -> None:
        """Works until it is cancelled."""
        is_prepared = False
        while True:
            self._news.clear()
            pause = 0.0
            try:
                if not is_prepared:
                    await self._store.prepare()
                    is_prepared = True
                if not await self.step():
                    pause = 60
                self._problem = None
            except ModelNotDownloadedError:
                self._problem = "model-missing"
                pause = self._retry_seconds
            except httpx.ConnectError:
                self._problem = "ollama-down"
                pause = self._retry_seconds
            except Exception as error:
                logger.warning("preparing failed, trying again", exc_info=error)
                pause = self._retry_seconds
            if pause:
                await self._rest(pause)

    async def _rest(self, seconds: float) -> None:
        try:
            async with asyncio.timeout(seconds):
                await self._news.wait()
        except TimeoutError:
            pass

    async def step(self) -> bool:
        """Does a small part of the work. Returns False if there was nothing to do."""
        await self._activity.quiet()
        job = await self._store.next_job()
        if job is None:
            return False
        if not job.is_cut:
            await self._cut(job)
            return True
        pieces = await self._store.without_embedding(job, PIECES_AT_ONCE)
        if not pieces:
            await self._store.finish(job)
            logger.info(
                "document prepared", extra={"fields": {"documentId": job.document_id}}
            )
            return True
        try:
            vectors = await self._embedder.pieces(job.title, [one.text for one in pieces])
        except (httpx.HTTPStatusError, BrokenAnswerError):
            # Perhaps it is this document. The others go first now, so that one bad file
            # never holds up the rest.
            await self._store.count_failure(job)
            raise
        await self._store.save_embeddings(job, pieces, vectors)
        return True

    async def _cut(self, job: Job) -> None:
        async with self._changing:
            await self._store.clear(job)  # A restart may have left half of them.
            total = 0
            first_page = 1
            while True:
                text = await self._texts.find(
                    job.user_id, job.document_id, first_page, PAGES_AT_ONCE
                )
                pieces = [
                    (page.number, one) for page in text.pages for one in cut(page.text)
                ]
                if pieces:
                    await self._store.add_pieces(job, pieces, first=total)
                total += len(pieces)
                first_page += PAGES_AT_ONCE
                if first_page > text.total:
                    break
            await self._store.finish_cutting(job, total)
