import asyncio
import logging
import time
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Header, HTTPException, Query

from app.api.our_api import only_our_api
from app.contracts import (
    DocumentText,
    FoundPiece,
    FoundPieces,
    PrepareDocument,
    ReadDocument,
    ReadResult,
    SearchDocuments,
    SearchProgress,
)
from app.documents.preparing import Preparer
from app.documents.reading import DocumentReader
from app.documents.search import DocumentSearch
from app.documents.texts import DocumentTexts

logger = logging.getLogger("app.documents")

PAGES_AT_ONCE = 20
# Node.js has read it from its own record. It never comes from the browser.
UserId = Annotated[str, Header(alias="x-user-id", pattern=r"^[0-9a-f]{24}$")]


def documents_router(
    reader: DocumentReader,
    texts: DocumentTexts,
    preparer: Preparer,
    search: DocumentSearch,
    embedding_model: str,
    secret: str,
) -> APIRouter:
    router = APIRouter(
        prefix="/internal/documents",
        tags=["internal"],
        dependencies=[Depends(only_our_api(secret))],
    )
    # One file at a time: the model needs the computer too.
    turn = asyncio.Lock()
    running: dict[str, asyncio.Task[ReadResult]] = {}

    async def stop(document_id: str) -> None:
        if task := running.get(document_id):
            task.cancel()
            await asyncio.wait([task])

    def forget(document_id: str, task: asyncio.Task[ReadResult]) -> None:
        if running.get(document_id) is task:
            del running[document_id]

    @router.post("/read")
    async def read(request: ReadDocument) -> ReadResult:
        """Answers when the text is saved, or when it is clear why it cannot be read."""
        document_id = str(request.document_id)
        await stop(document_id)  # Left from a Node.js that was restarted.
        task = asyncio.create_task(read_and_save(request))
        running[document_id] = task
        task.add_done_callback(lambda _task: forget(document_id, task))
        await asyncio.wait([task])  # If Node.js hangs up, the work itself goes on.
        if task.cancelled():
            raise HTTPException(409, "Reading was stopped.")
        return task.result()

    async def read_and_save(request: ReadDocument) -> ReadResult:
        async with turn:
            started_at = time.perf_counter()
            document_id = str(request.document_id)
            reading = await reader.read(document_id, request.kind)
            if reading.problem is None:
                await texts.save(request.user_id, document_id, reading.pages)
            # Never the text or the name: what people upload must not end up in a log.
            fields = {
                "documentId": document_id,
                "problem": reading.problem,
                "pages": len(reading.pages),
                "durationMs": round((time.perf_counter() - started_at) * 1000),
            }
            logger.info("document read", extra={"fields": fields})
            return ReadResult(
                problem=reading.problem,
                page_count=len(reading.pages),
                empty_pages=sum(not page for page in reading.pages),
            )

    @router.post("/prepare", status_code=204)
    async def prepare(request: PrepareDocument) -> None:
        """Puts a document on the waiting list. Asking twice changes nothing."""
        await preparer.add(request.user_id, str(request.document_id), request.title)

    @router.get("/progress")
    async def progress(user_id: UserId) -> SearchProgress:
        return await preparer.progress(user_id)

    @router.post("/search")
    async def find(request: SearchDocuments, user_id: UserId) -> FoundPieces:
        started_at = time.perf_counter()
        found = await search.find(user_id, request.question)
        # Never the question or a text: what people look for must not end up in a log.
        fields = {
            "results": len(found.pieces),
            "problem": found.problem,
            "durationMs": round((time.perf_counter() - started_at) * 1000),
        }
        logger.info("documents searched", extra={"fields": fields})
        return FoundPieces(
            problem=found.problem,
            model=embedding_model,
            pieces=[
                FoundPiece(
                    document_id=UUID(one.document_id), page=one.page, text=one.text
                )
                for one in found.pieces
            ],
        )

    @router.get("/{document_id}/text")
    async def text(
        document_id: UUID, user_id: UserId, first: Annotated[int, Query(ge=1)] = 1
    ) -> DocumentText:
        return await texts.find(user_id, str(document_id), first, PAGES_AT_ONCE)

    @router.delete("/{document_id}", status_code=204)
    async def delete(document_id: UUID, user_id: UserId) -> None:
        """Stops the reading first. Otherwise the text could be saved afterwards."""
        await stop(str(document_id))
        await preparer.delete(user_id, str(document_id))

    return router
