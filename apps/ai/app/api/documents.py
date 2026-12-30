import logging
import time
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Header, Query

from app.api.our_api import only_our_api
from app.contracts import (
    DocumentSteps,
    DocumentText,
    FoundPiece,
    FoundPieces,
    SearchDocuments,
)
from app.documents.piece_store import PieceStore
from app.documents.preparing import ChatActivity, Preparer
from app.documents.search import DocumentSearch
from app.documents.texts import DocumentTexts

logger = logging.getLogger("app.documents")

PAGES_AT_ONCE = 20
# Node.js has read it from its own record. It never comes from the browser.
UserId = Annotated[str, Header(alias="x-user-id", pattern=r"^[0-9a-f]{24}$")]


def documents_router(
    texts: DocumentTexts,
    preparer: Preparer,
    pieces: PieceStore,
    search: DocumentSearch,
    activity: ChatActivity,
    embedding_model: str,
    secret: str,
) -> APIRouter:
    router = APIRouter(
        prefix="/internal/documents",
        tags=["internal"],
        dependencies=[Depends(only_our_api(secret))],
    )

    @router.get("/progress")
    async def progress(user_id: UserId) -> DocumentSteps:
        """Chat asks this before every answer, so it must not wait for the queue."""
        return DocumentSteps(
            model=embedding_model,
            is_paused=activity.is_answering,
            documents=await pieces.progress(user_id),
        )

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
        """Node.js asks for this again if the worker still had the document."""
        await preparer.delete(user_id, str(document_id))

    return router
