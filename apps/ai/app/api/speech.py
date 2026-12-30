import asyncio
import logging
import time
from collections.abc import AsyncGenerator
from contextlib import aclosing
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import StreamingResponse

from app.api.our_api import only_our_api
from app.contracts import HeardSpeech, ReadAloud, VoiceDone, VoiceFailed, VoiceSound
from app.speech.listening import Heard, Language, Listener
from app.speech.speaking import Speaker
from app.speech.transcribe import MAX_BYTES

logger = logging.getLogger("app.speech")

LOOK_SECONDS = 0.3
# The program of an answer that was just stopped needs a moment to end.
WAIT_SECONDS = 3


def speech_router(listener: Listener, speaker: Speaker, secret: str) -> APIRouter:
    router = APIRouter(
        prefix="/internal/speech",
        tags=["internal"],
        dependencies=[Depends(only_our_api(secret))],
    )
    # One at a time: each needs several processor cores and much memory.
    turn = asyncio.Lock()
    voice = asyncio.Lock()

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

    @router.put("/ready", status_code=204)
    async def get_ready() -> None:
        """Voice mode listens now. The program loads its model while the person speaks."""
        await listener.prepare()

    @router.delete("/ready", status_code=204)
    async def rest() -> None:
        """Voice mode was closed, so the memory is free again."""
        await listener.spare.release()

    @router.post("/aloud")
    async def read_aloud(answer: ReadAloud) -> StreamingResponse:
        """Says an answer: one VoiceEvent per line, and one line for each sentence."""
        return StreamingResponse(say(answer), media_type="application/x-ndjson")

    async def say(answer: ReadAloud) -> AsyncGenerator[str]:
        started_at = time.perf_counter()

        def elapsed_ms() -> int:
            return round((time.perf_counter() - started_at) * 1000)

        try:
            await asyncio.wait_for(voice.acquire(), WAIT_SECONDS)
        except TimeoutError:
            yield line(VoiceFailed(type="failed", reason="busy"))
            return
        first_sound_ms: int | None = None
        # Stays "stopped" if Node.js hangs up. aclosing() then ends the program.
        outcome = "stopped"
        try:
            async with aclosing(speaker.speak(answer.sentences)) as events:
                async for event in events:
                    if not isinstance(event, VoiceSound):
                        outcome = getattr(event, "reason", event.type)
                    elif first_sound_ms is None:
                        first_sound_ms = elapsed_ms()
                    yield line(event)
        finally:
            voice.release()
            # Never a word of it. Only how much, how long, and whether it worked.
            fields = {
                "sentences": len(answer.sentences),
                "outcome": outcome,
                "firstSoundMs": first_sound_ms,
                "durationMs": elapsed_ms(),
            }
            logger.info("answer read aloud", extra={"fields": fields})

    return router


def line(event: VoiceSound | VoiceDone | VoiceFailed) -> str:
    return event.model_dump_json() + "\n"
