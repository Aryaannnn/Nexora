import asyncio
from collections.abc import Sequence
from dataclasses import dataclass

import httpx2 as httpx

from app.contracts import ChatTurn

# How much text the model can see at once: instructions, chat and its own answer.
CONTEXT_TOKENS = 8000
# About 450 words. On a computer without a graphics card, writing this much takes about
# two minutes, and reading a long chat takes most of the rest of the time limit.
ANSWER_TOKENS = 600
# Node.js waits 290 seconds for us, so we must give up first to explain what happened.
ANSWER_SECONDS = 280


class ModelNotDownloadedError(Exception):
    """Ollama is running, but it does not have the model we need."""


class EmptyAnswerError(Exception):
    """The model finished without writing anything."""


@dataclass(frozen=True)
class Answer:
    text: str
    is_cut_off: bool


class OllamaClient:
    """Talks to Ollama, the program that runs AI models on this computer.

    Nothing else in the service needs to know Ollama's addresses or message format, so
    replacing it would mean changing this file only.
    """

    def __init__(self, http: httpx.AsyncClient) -> None:
        # The HTTP client is passed in. Tests give one that never uses the network.
        self._http = http

    async def ping(self) -> None:
        """Raises an error if Ollama is not running."""
        response = await self._http.get("/api/version")
        response.raise_for_status()

    async def require_model(self, name: str) -> None:
        """Raises an error if the model has not been downloaded."""
        response = await self._http.get("/api/tags")  # Lists downloaded models.
        response.raise_for_status()
        downloaded = {model["name"] for model in response.json()["models"]}
        if _with_tag(name) not in downloaded:
            raise ModelNotDownloadedError(f"Run: ollama pull {name}")

    async def chat(
        self, model: str, instructions: str, messages: Sequence[ChatTurn]
    ) -> Answer:
        """Asks the model for the next message. Slow: this can take minutes."""
        body = {
            "model": model,
            "messages": [
                {"role": "system", "content": instructions},
                *({"role": turn.role, "content": turn.content} for turn in messages),
            ],
            "stream": False,
            "think": False,  # Thinking first gives better answers, but far too slowly.
            "options": {"num_ctx": CONTEXT_TOKENS, "num_predict": ANSWER_TOKENS},
        }
        # asyncio limits the whole answer. The client's own limit is per network step.
        async with asyncio.timeout(ANSWER_SECONDS):
            response = await self._http.post(
                "/api/chat",
                json=body,
                timeout=httpx.Timeout(ANSWER_SECONDS, connect=5),
            )
        if response.status_code == httpx.codes.NOT_FOUND:
            raise ModelNotDownloadedError(f"Run: ollama pull {model}")
        response.raise_for_status()

        reply = response.json()
        text = str(reply["message"]["content"]).strip()
        if not text:
            raise EmptyAnswerError
        return Answer(text=text, is_cut_off=reply.get("done_reason") == "length")


def _with_tag(name: str) -> str:
    """Ollama treats "some-model" as "some-model:latest"."""
    return name if ":" in name else f"{name}:latest"
