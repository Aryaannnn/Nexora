import logging
import secrets
import time
from collections.abc import AsyncGenerator
from contextlib import aclosing
from typing import Annotated, Literal

import httpx2 as httpx
from fastapi import APIRouter, Depends, Header, HTTPException
from fastapi.responses import StreamingResponse

from app.contracts import ChatDone, ChatFailed, ChatRequest, ChatText, ChatTurn
from app.core.chat_history import MessageTooLongError, recent_messages
from app.core.instructions import INSTRUCTIONS
from app.core.ollama import Ending, ModelNotDownloadedError, OllamaClient

logger = logging.getLogger("app.chat")


def chat_router(ollama: OllamaClient, chat_model: str, secret: str) -> APIRouter:
    def require_our_api(authorization: Annotated[str, Header()] = "") -> None:
        """Lets only Node.js in. It has already checked who the user is."""
        # An ordinary comparison stops at the first difference, and that timing leaks.
        expected = f"Bearer {secret}"
        if not secrets.compare_digest(authorization.encode(), expected.encode()):
            raise HTTPException(401, "This address is only for our own API.")

    router = APIRouter(prefix="/internal", tags=["internal"])

    @router.post("/chat", dependencies=[Depends(require_our_api)])
    async def chat(request: ChatRequest) -> StreamingResponse:
        """Answers the last message of a chat, piece by piece: one ChatEvent per line."""
        try:
            messages = recent_messages(request.messages)
        except MessageTooLongError as error:
            raise HTTPException(413, "The message is too long.") from error
        return StreamingResponse(
            answer(messages, received=len(request.messages)),
            media_type="application/x-ndjson",
        )

    async def answer(messages: list[ChatTurn], received: int) -> AsyncGenerator[str]:
        started_at = time.perf_counter()
        first_text_ms: int | None = None
        # Stays "stopped" if Node.js hangs up. This function then ends at a `yield` or an
        # `await`, and aclosing() closes the request to Ollama.
        outcome = "stopped"

        def elapsed_ms() -> int:
            return round((time.perf_counter() - started_at) * 1000)

        try:
            async with aclosing(ollama.chat(chat_model, INSTRUCTIONS, messages)) as parts:
                async for part in parts:
                    if isinstance(part, Ending):
                        outcome = "done"
                        yield line(ChatDone(type="done", is_cut_off=part.is_cut_off))
                    else:
                        if first_text_ms is None:
                            first_text_ms = elapsed_ms()
                        yield line(ChatText(type="text", text=part))
        except Exception as error:  # Too late for a status code, so say it in the stream.
            outcome = "failed"
            logger.warning("model failed", exc_info=error)
            yield line(ChatFailed(type="failed", reason=reason_for(error)))
        finally:
            # Counts and times only. What people write must never end up in a log.
            fields = {
                "outcome": outcome,
                "messagesReceived": received,
                "messagesUsed": len(messages),
                "firstTextMs": first_text_ms,
                "durationMs": elapsed_ms(),
            }
            logger.info("chat finished", extra={"fields": fields})

    return router


def line(event: ChatText | ChatDone | ChatFailed) -> str:
    return event.model_dump_json(by_alias=True) + "\n"


def reason_for(error: Exception) -> Literal["unavailable", "too-slow", "broken"]:
    match error:
        case TimeoutError() | httpx.TimeoutException():
            return "too-slow"
        case httpx.ConnectError() | ModelNotDownloadedError():
            return "unavailable"
        case _:
            return "broken"
