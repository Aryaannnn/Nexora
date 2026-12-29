import logging
import time

import httpx2 as httpx
from fastapi import APIRouter, Depends, HTTPException

from app.api.our_api import only_our_api
from app.contracts import EmbedMemories, MemoryEmbeddings
from app.core.ollama import BrokenAnswerError, ModelNotDownloadedError
from app.documents.embeddings import Embedder

logger = logging.getLogger("app.memories")


def memories_router(embedder: Embedder, secret: str) -> APIRouter:
    router = APIRouter(
        prefix="/internal/memories",
        tags=["internal"],
        dependencies=[Depends(only_our_api(secret))],
    )

    @router.post("/embed")
    async def embed(request: EmbedMemories) -> MemoryEmbeddings:
        """Turns memories into numbers. Nothing is kept here: Node.js owns them."""
        started_at = time.perf_counter()
        try:
            question = await embedder.question(request.question)
            texts: list[list[float]] = []
            if request.texts:
                texts = (await embedder.pieces("", request.texts)).tolist()
        except (ModelNotDownloadedError, BrokenAnswerError, httpx.HTTPError) as error:
            raise HTTPException(503, "The search model does not work now.") from error
        # Never a text: what people save about themselves must not end up in a log.
        fields = {
            "texts": len(request.texts),
            "durationMs": round((time.perf_counter() - started_at) * 1000),
        }
        logger.info("memories embedded", extra={"fields": fields})
        return MemoryEmbeddings(
            model=embedder.model,
            question=question.tolist(),
            texts=texts,
        )

    return router
