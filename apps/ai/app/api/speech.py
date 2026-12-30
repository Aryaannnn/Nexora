import asyncio
import logging
import time
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, Request

from app.api.our_api import only_our_api
from app.contracts import HeardSpeech
from app.speech.listening import Heard, Language, Listener
from app.speech.transcribe import MAX_BYTES

logger = logging.getLogger("app.speech")

LOOK_SECONDS = 0.3


def speech_router(listener: Listener, secret: str) -> APIRouter:
    router = APIRouter(
        prefix="/internal/speech",
        tags=["internal"],
        dependencies=[Depends(only_our_api(secret))],
    )
    # One at a time: each needs several processor cores and much memory.
    turn = asyncio.Lock()

    async def listen(recording: bytes, language: Language) -> Heard:
        async with turn:
            started_at = time.perf_counter()
            heard = await listener.listen(recording, language)
        # Never a word of it, not even the language. Only whether it worked.
        fields = {
            "bytes": len(recording),
            "problem": heard.problem,
            "durationMs": round((time.perf_counter() - started_at) * 1000),
        }
        logger.info("speech written down", extra={"fields": fields})
        return heard

    @router.post("")
    async def transcribe(
        request: Request, language: Annotated[Language, Query()]
    ) -> HeardSpeech:
        """The recording is only in memory, here and in the program that listens to it."""
        if request.headers.get("content-type") != "audio/wav":
            raise HTTPException(415, "This is not a recording.")
        recording = bytearray()
        async for piece in request.stream():
            recording += piece
            if len(recording) > MAX_BYTES:
                raise HTTPException(413, "The recording is too long.")

        work = asyncio.create_task(listen(bytes(recording), language))
        try:
            while not (await asyncio.wait([work], timeout=LOOK_SECONDS))[0]:
                if await request.is_disconnected():  # The person pressed Cancel.
                    raise HTTPException(499, "Nobody is waiting any more.")
            heard = work.result()
        finally:
            if not work.done():
                work.cancel()
                await asyncio.wait([work])
        return HeardSpeech(
            text=heard.text, language=heard.language, problem=heard.problem
        )

    return router
