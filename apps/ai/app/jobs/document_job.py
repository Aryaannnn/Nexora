"""What the worker does with one document. It knows nothing about Celery or Redis.

MongoDB remembers every step. So a job can run twice, stop in the middle or get lost:
the next one goes on where this one ended.
"""

import asyncio
import logging
import time
from dataclasses import dataclass
from typing import Literal, Protocol

import httpx2 as httpx

from app.contracts import DocumentJob, JobReply, ReadResult, ReportJob
from app.core.ollama import ModelNotDownloadedError
from app.documents.preparing import Preparer
from app.documents.reading import DocumentReader
from app.documents.texts import DocumentTexts

logger = logging.getLogger("app.jobs")

type State = Literal["working", "read", "prepared", "paused", "failed", "away"]
type Order = Literal["go-on", "pause", "gone", "lost"]


class Office(Protocol):
    """Node.js, which owns the records of the documents."""

    async def claim(self, document_id: str, model: str) -> DocumentJob | None: ...
    async def report(self, document_id: str, report: ReportJob) -> JobReply: ...


class Chat(Protocol):
    async def is_quiet(self) -> bool: ...


@dataclass(frozen=True)
class Outcome:
    state: State
    result: ReadResult | None = None


@dataclass(frozen=True)
class DocumentWork:
    office: Office
    chat: Chat
    reader: DocumentReader
    texts: DocumentTexts
    preparer: Preparer
    # After this much work, a big file lets the next one go first.
    slice_seconds: float = 60
    # Node.js keeps a document for us for 60 seconds, so this has many chances.
    report_seconds: float = 3
    # The end of a job is worth more than one try.
    end_pauses: tuple[float, ...] = (0, 1, 3)

    async def run(self, document_id: str) -> None:
        model = self.preparer.model
        try:
            job = await self.office.claim(document_id, model)
        except httpx.HTTPError as error:
            # Node.js orders the job again when it is back.
            log("job not begun", document_id, error)
            return
        if job is None:
            return
        started_at = time.perf_counter()
        turn = Turn(self, job)
        outcome = await turn.work()
        if turn.order == "gone":
            await self._forget(job)
        if turn.order == "lost":
            return
        reply = await self._end(turn, outcome)
        if reply == "gone" and turn.order != "gone":
            await self._forget(job)
        # Never the name or the text: they must not end up in a log.
        fields = {
            "documentId": document_id,
            "step": job.step,
            "outcome": "deleted" if "gone" in (reply, turn.order) else outcome.state,
            "durationMs": round((time.perf_counter() - started_at) * 1000),
        }
        logger.info("job ended", extra={"fields": fields})

    async def _end(self, turn: "Turn", outcome: Outcome) -> Order | None:
        for pause in self.end_pauses:
            await asyncio.sleep(pause)
            try:
                return await turn.report(outcome.state, outcome.result)
            except httpx.HTTPError as error:
                log("end of a job not reported", str(turn.job.document_id), error)
        return None  # The time runs out in Node.js, and it orders the job again.

    async def _forget(self, job: DocumentJob) -> None:
        """We may have saved something after Node.js had everything removed."""
        try:
            await self.preparer.delete(job.user_id, str(job.document_id))
        except Exception as error:
            log("deleted document not cleaned", str(job.document_id), error)


class Turn:
    """One job, from taking the document to giving it back."""

    def __init__(self, parts: DocumentWork, job: DocumentJob) -> None:
        self.job = job
        self.order: Order = "go-on"
        self._parts = parts
        self._has_progress = False

    async def work(self) -> Outcome:
        work = asyncio.create_task(
            self._read() if self.job.step == "read" else self._prepare()
        )
        keep = asyncio.create_task(self._keep(work))
        try:
            return await work
        except asyncio.CancelledError:
            if self.order in ("gone", "lost"):
                return Outcome("paused")
            raise
        except (ModelNotDownloadedError, httpx.ConnectError):
            return Outcome("away")
        except Exception as error:
            log("job failed", str(self.job.document_id), error)
            return Outcome("failed")
        finally:
            keep.cancel()
            await asyncio.wait([keep])

    async def report(self, state: State, result: ReadResult | None = None) -> Order:
        report = ReportJob(
            token=self.job.token,
            state=state,
            has_progress=self._has_progress,
            model=self._parts.preparer.model,
            result=result,
        )
        reply = await self._parts.office.report(str(self.job.document_id), report)
        return reply.order

    async def _keep(self, work: asyncio.Task[Outcome]) -> None:
        """Tells Node.js that we are still here, and hears what has changed."""
        while True:
            await asyncio.sleep(self._parts.report_seconds)
            try:
                self.order = await self.report("working")
            except httpx.HTTPError:
                continue  # Node.js is being restarted, perhaps.
            if self.order in ("gone", "lost"):
                work.cancel()  # This also ends the program that reads a file.
                return

    async def _read(self) -> Outcome:
        document_id = str(self.job.document_id)
        reading = await self._parts.reader.read(document_id, self.job.kind)
        if reading.problem is None:
            await self._parts.texts.save(self.job.user_id, document_id, reading.pages)
        result = ReadResult(
            problem=reading.problem,
            page_count=len(reading.pages),
            empty_pages=sum(not page for page in reading.pages),
        )
        return Outcome("read", result)

    async def _prepare(self) -> Outcome:
        worked = 0.0
        while worked < self._parts.slice_seconds:
            # Chat goes first: no step begins while an answer is being written.
            while not await self._parts.chat.is_quiet():
                if self.order == "pause":
                    return Outcome("paused")
                await asyncio.sleep(0.2)
            if self.order == "pause":
                break
            started_at = time.monotonic()
            job = self.job
            document_id = str(job.document_id)
            if not await self._parts.preparer.step(job.user_id, document_id, job.title):
                return Outcome("prepared")
            self._has_progress = True
            worked += time.monotonic() - started_at
        return Outcome("paused")


def log(message: str, document_id: str, error: Exception) -> None:
    # Only the kind of the error: the message of a database can contain the text itself.
    fields = {"documentId": document_id, "error": type(error).__name__}
    logger.warning(message, extra={"fields": fields})
