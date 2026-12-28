import logging
import secrets
import time
from collections.abc import AsyncGenerator
from contextlib import aclosing
from datetime import UTC, datetime
from typing import Annotated, Literal
from zoneinfo import ZoneInfo

import httpx2 as httpx
from fastapi import APIRouter, Depends, Header, HTTPException
from fastapi.responses import StreamingResponse

from app.contracts import ChatDone, ChatFailed, ChatRequest, ChatText, ChatTool, ChatTurn
from app.core.agent import answer_with_tools
from app.core.chat_history import MessageTooLongError, recent_messages
from app.core.ollama import Ending, ModelNotDownloadedError, OllamaClient
from app.tools.base import ToolContext
from app.tools.toolbox import Toolbox

logger = logging.getLogger("app.chat")


def chat_router(
    ollama: OllamaClient, chat_model: str, toolbox: Toolbox, secret: str
) -> APIRouter:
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
        context = ToolContext(
            time_zone=zone_called(request.time_zone),
            asked_at=datetime.now(UTC),
            task_pass=request.task_pass,
        )
        try:
            messages = recent_messages(request.messages)
        except MessageTooLongError as error:
            raise HTTPException(413, "The message is too long.") from error
        return StreamingResponse(
            answer(messages, context, received=len(request.messages)),
            media_type="application/x-ndjson",
        )

    async def answer(
        messages: list[ChatTurn], context: ToolContext, received: int
    ) -> AsyncGenerator[str]:
        started_at = time.perf_counter()
        first_text_ms: int | None = None
        tools: list[str] = []
        # Stays "stopped" if Node.js hangs up. This function then ends at a `yield` or an
        # `await`, and aclosing() closes the request to Ollama.
        outcome = "stopped"

        def elapsed_ms() -> int:
            return round((time.perf_counter() - started_at) * 1000)

        try:
            work = answer_with_tools(ollama, chat_model, messages, toolbox, context)
            async with aclosing(work) as parts:
                async for part in parts:
                    match part:
                        case Ending(is_cut_off=is_cut_off):
                            outcome = "done"
                            yield line(ChatDone(type="done", is_cut_off=is_cut_off))
                        case ChatTool():
                            if part.status != "running":
                                tools.append(f"{part.name} {part.status}")
                            yield line(part)
                        case str():
                            if first_text_ms is None:
                                first_text_ms = elapsed_ms()
                            yield line(ChatText(type="text", text=part))
        except Exception as error:  # Too late for a status code, so say it in the stream.
            outcome = "failed"
            logger.warning("model failed", exc_info=error)
            yield line(ChatFailed(type="failed", reason=reason_for(error)))
        finally:
            # Names, counts and times only. What people write, or what a tool was given,
            # must never end up in a log.
            fields = {
                "outcome": outcome,
                "messagesReceived": received,
                "messagesUsed": len(messages),
                "tools": tools,
                "firstTextMs": first_text_ms,
                "durationMs": elapsed_ms(),
            }
            logger.info("chat finished", extra={"fields": fields})

    return router


def zone_called(name: str) -> ZoneInfo:
    try:
        return ZoneInfo(name)
    except (ValueError, KeyError, OSError) as error:  # What it raises for a wrong name.
        raise HTTPException(422, "This time zone does not exist.") from error


def line(event: ChatText | ChatTool | ChatDone | ChatFailed) -> str:
    return event.model_dump_json(by_alias=True, exclude_none=True) + "\n"


def reason_for(error: Exception) -> Literal["unavailable", "too-slow", "broken"]:
    match error:
        case TimeoutError() | httpx.TimeoutException():
            return "too-slow"
        case httpx.ConnectError() | ModelNotDownloadedError():
            return "unavailable"
        case _:
            return "broken"
