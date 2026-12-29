import asyncio
import json
from collections.abc import AsyncGenerator, Sequence
from dataclasses import dataclass

import httpx2 as httpx

from app.core import record

# How much text the model can see at once: instructions, chat and its own answer.
CONTEXT_TOKENS = 8000
# About 450 words. On a computer without a graphics card, writing this much takes about
# two minutes, and reading a long chat takes most of the rest of the time limit.
ANSWER_TOKENS = 600
READ_SECONDS = 280
# Four pieces take up to five seconds. Loading the model first, on a busy computer, can
# take much longer.
EMBED_SECONDS = 60
# Marks where a model's thinking begins and ends. Small models sometimes write one even
# with thinking turned off. Each marker is one token, so it is never cut in two.
THINKING_MARKERS = ("<think>", "</think>")


# One message in Ollama's own format.
type OllamaMessage = dict[str, object]


class ModelNotDownloadedError(Exception):
    """Ollama is running, but it does not have the model we need."""


class BrokenAnswerError(Exception):
    """The model stopped halfway, or finished without writing anything."""


@dataclass(frozen=True)
class Ending:
    """Comes after the last piece of an answer."""

    is_cut_off: bool
    # Ollama shows a tool request only when it is complete. If one gets cut off, Ollama
    # says nothing about it, so we notice it by the missing text.
    has_hidden_text: bool = False


@dataclass(frozen=True)
class ToolRequest:
    """The model asks for a tool. Nothing about it has been checked yet."""

    name: str
    arguments: object

    def as_message(self) -> dict[str, object]:
        return {"function": {"name": self.name, "arguments": self.arguments}}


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

    async def embed(self, model: str, texts: Sequence[str]) -> object:
        """Asks for one embedding for each text. The caller checks the answer."""
        response = await self._http.post(
            "/api/embed",
            # Kept in memory for only two minutes, because the chat model needs the room.
            json={"model": model, "input": list(texts), "keep_alive": "2m"},
            timeout=httpx.Timeout(EMBED_SECONDS, connect=5),
        )
        if response.status_code == httpx.codes.NOT_FOUND:
            raise ModelNotDownloadedError(f"Run: ollama pull {model}")
        response.raise_for_status()
        try:
            return response.json()["embeddings"]
        except (ValueError, KeyError, TypeError) as error:
            raise BrokenAnswerError("the answer has no embeddings") from error

    async def chat(
        self,
        model: str,
        messages: Sequence[OllamaMessage],
        tools: Sequence[dict[str, object]],
        deadline: float,
        max_tokens: int = ANSWER_TOKENS,
    ) -> AsyncGenerator[str | ToolRequest | Ending]:
        """Yields the model's answer piece by piece, and an Ending after the last one.

        Closing this generator early closes the request, and that makes Ollama stop.
        """
        # The deadline covers a whole answer, which may need several calls. It surrounds
        # only the waiting: a timeout must not stay open while the caller works.
        request = self._http.build_request(
            "POST",
            "/api/chat",
            json={
                "model": model,
                "messages": list(messages),
                **({"tools": list(tools)} if tools else {}),
                "stream": True,
                "think": False,  # Thinking gives better answers, but far too slowly.
                "options": {"num_ctx": CONTEXT_TOKENS, "num_predict": max_tokens},
            },
            timeout=httpx.Timeout(READ_SECONDS, connect=5),
        )
        record.now().model_calls += 1
        is_remote = False
        async with asyncio.timeout_at(deadline):
            response = await self._http.send(request, stream=True)
        try:
            if response.status_code == httpx.codes.NOT_FOUND:
                raise ModelNotDownloadedError(f"Run: ollama pull {model}")
            response.raise_for_status()

            has_text = False
            bytes_shown = 0
            lines = response.aiter_lines()  # One JSON object per line.
            while True:
                async with asyncio.timeout_at(deadline):
                    line = await anext(lines, None)
                if line is None:
                    raise BrokenAnswerError("the answer ended too early")
                reply = json.loads(line)
                if not is_remote and (
                    reply.get("remote_host") or reply.get("remote_model")
                ):
                    # A cloud model under a local name. Ollama itself sent the chat away.
                    is_remote = True
                    record.now().sending("ollama-cloud", "chat")
                if "error" in reply:
                    raise BrokenAnswerError(str(reply["error"]))

                text = str(reply["message"].get("content") or "")
                bytes_shown += len(text.encode())
                for marker in THINKING_MARKERS:
                    text = text.replace(marker, "")
                if not has_text:
                    text = text.lstrip()  # Models often begin with an empty line.
                if text:
                    has_text = True
                    yield text
                for call in reply["message"].get("tool_calls") or []:
                    wanted = call["function"]
                    yield ToolRequest(str(wanted["name"]), wanted.get("arguments"))
                if reply["done"]:
                    yield Ending(
                        is_cut_off=reply.get("done_reason") == "length",
                        # Ordinary text has several bytes for each token.
                        has_hidden_text=bytes_shown < reply.get("eval_count", 0),
                    )
                    return
        finally:
            await response.aclose()


def _with_tag(name: str) -> str:
    """Ollama treats "some-model" as "some-model:latest"."""
    return name if ":" in name else f"{name}:latest"
