import asyncio
import json
import logging
import time
from collections.abc import AsyncGenerator
from contextlib import aclosing
from datetime import UTC, datetime
from typing import Literal
from zoneinfo import ZoneInfo

import httpx2 as httpx
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse

from app.api.our_api import only_our_api
from app.contracts import (
    AnswerRecord,
    ChatDone,
    ChatFailed,
    ChatRequest,
    ChatSource,
    ChatText,
    ChatTool,
    ChatTurn,
)
from app.core import record
from app.core.agent import answer_with_tools, read_opening
from app.core.chat_history import HISTORY_TOKENS, MessageTooLongError, recent_messages
from app.core.logging import request_id_var
from app.core.memories import facts_from
from app.core.ollama import Ending, ModelNotDownloadedError, OllamaClient
from app.core.record import Record, Records
from app.documents.preparing import ChatActivity
from app.tools.base import ToolContext
from app.tools.toolbox import Toolbox

logger = logging.getLogger("app.chat")


def chat_router(
    ollama: OllamaClient,
    chat_model: str,
    toolbox: Toolbox,
    secret: str,
    activity: ChatActivity,
) -> APIRouter:
    router = APIRouter(prefix="/internal", tags=["internal"])
    records = Records()
    opening: asyncio.Task[None] | None = None

    @router.post("/chat", dependencies=[Depends(only_our_api(secret))])
    async def chat(request: ChatRequest) -> StreamingResponse:
        """Answers the last message of a chat, piece by piece: one ChatEvent per line."""
        context = ToolContext(
            time_zone=zone_called(request.time_zone),
            asked_at=datetime.now(UTC),
            task_pass=request.task_pass,
            documents=request.documents,
            memory=request.memory,
        )
        # From here on, everything that happens is written down for the receipt.
        notes = records.open(request_id_var.get() or "", chat_model)
        try:
            # Memories take their room from the oldest messages.
            extra = len(facts_from(request.memory).encode()) // 3
            messages = recent_messages(request.messages, HISTORY_TOKENS - extra)
        except MessageTooLongError as error:
            notes.ended.set()
            raise HTTPException(413, "The message is too long.") from error
        return StreamingResponse(
            answer(messages, context, notes, received=len(request.messages)),
            media_type="application/x-ndjson",
        )

    @router.post(
        "/chat/ready", status_code=204, dependencies=[Depends(only_our_api(secret))]
    )
    async def get_ready() -> None:
        """Voice mode was opened. Loads the model and lets it read its instructions."""
        nonlocal opening
        if opening is None or opening.done():
            # An answer goes first, and what the model has read for it must not be lost.
            if activity.is_answering:
                return
            opening = asyncio.create_task(read_ahead())
        # It goes on if the person does not wait, because the next one will need it.
        await asyncio.shield(opening)

    async def read_ahead() -> None:
        record.start(Record(chat_model))  # Nobody asks for this one.
        started_at = time.perf_counter()
        try:
            with activity.answer():
                await read_opening(ollama, chat_model, toolbox)
        except Exception as error:  # The first answer is slower then. That is all.
            logger.warning("getting ready failed", exc_info=error)
            return
        fields = {"durationMs": round((time.perf_counter() - started_at) * 1000)}
        logger.info("ready for a spoken chat", extra={"fields": fields})

    @router.get("/records/{request_id}", dependencies=[Depends(only_our_api(secret))])
    async def record_of(request_id: str) -> AnswerRecord:
        """What happened during the answer to this request, for its receipt."""
        if found := await records.collect(request_id):
            return found
        raise HTTPException(404, "There is no record of this request.")

    async def answer(
        messages: list[ChatTurn], context: ToolContext, notes: Record, received: int
    ) -> AsyncGenerator[str]:
        record.start(notes)
        started_at = time.perf_counter()
        first_text_ms: int | None = None
        tools: list[str] = []
        sources = 0
        # Stays "stopped" if Node.js hangs up. This function then ends at a `yield` or an
        # `await`, and aclosing() closes the request to Ollama.
        outcome = "stopped"

        def elapsed_ms() -> int:
            return round((time.perf_counter() - started_at) * 1000)

        try:
            work = answer_with_tools(ollama, chat_model, messages, toolbox, context)
            # Preparing documents pauses for as long as this block is open.
            with activity.answer():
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
                            case ChatSource():
                                sources += 1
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
                "sources": sources,
                "firstTextMs": first_text_ms,
                "durationMs": elapsed_ms(),
            }
            logger.info("chat finished", extra={"fields": fields})
            notes.ended.set()

    return router


def zone_called(name: str) -> ZoneInfo:
    try:
        return ZoneInfo(name)
    except (ValueError, KeyError, OSError) as error:  # What it raises for a wrong name.
        raise HTTPException(422, "This time zone does not exist.") from error


def line(event: ChatText | ChatTool | ChatSource | ChatDone | ChatFailed) -> str:
    """Leaves out what an event does not have, such as the draft of another tool. Inside
    a part, an empty value says something: "problem": null means that all went well.
    """
    parts = event.model_dump(mode="json", by_alias=True)
    present = {name: value for name, value in parts.items() if value is not None}
    return json.dumps(present, ensure_ascii=False, separators=(",", ":")) + "\n"


def reason_for(error: Exception) -> Literal["unavailable", "too-slow", "broken"]:
    match error:
        case TimeoutError() | httpx.TimeoutException():
            return "too-slow"
        case httpx.ConnectError() | ModelNotDownloadedError():
            return "unavailable"
        case _:
            return "broken"
