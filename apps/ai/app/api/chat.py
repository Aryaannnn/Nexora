import logging
import secrets
import time
from typing import Annotated

import httpx2 as httpx
from fastapi import APIRouter, Depends, Header, HTTPException

from app.contracts import ChatReply, ChatRequest
from app.core.chat_history import MessageTooLongError, recent_messages
from app.core.instructions import INSTRUCTIONS
from app.core.ollama import EmptyAnswerError, ModelNotDownloadedError, OllamaClient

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
    async def chat(request: ChatRequest) -> ChatReply:
        """Answers the last message of a chat."""
        started_at = time.perf_counter()
        try:
            messages = recent_messages(request.messages)
            answer = await ollama.chat(chat_model, INSTRUCTIONS, messages)
        except MessageTooLongError as error:
            raise HTTPException(413, "The message is too long.") from error
        except (TimeoutError, httpx.TimeoutException) as error:
            raise HTTPException(504, "The model took too long.") from error
        except (httpx.TransportError, ModelNotDownloadedError) as error:
            logger.warning("model not available", exc_info=error)
            raise HTTPException(503, "The model is not available.") from error
        except (httpx.HTTPStatusError, EmptyAnswerError) as error:
            logger.warning("model failed", exc_info=error)
            raise HTTPException(502, "The model gave no usable answer.") from error

        # Counts and times only. What people write must never end up in a log.
        fields = {
            "messagesReceived": len(request.messages),
            "messagesUsed": len(messages),
            "isCutOff": answer.is_cut_off,
            "durationMs": round((time.perf_counter() - started_at) * 1000),
        }
        logger.info("chat answered", extra={"fields": fields})
        return ChatReply(content=answer.text, is_cut_off=answer.is_cut_off)

    return router
