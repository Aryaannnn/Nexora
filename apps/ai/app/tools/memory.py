"""Suggests a memory on a card. Only the user can save it, with a button."""

from typing import Annotated, Literal

import httpx2 as httpx
from pydantic import BeforeValidator, Field

from app.clients.memories_api import MemoriesApi
from app.contracts import ToolSuggestMemory
from app.tools.base import Arguments, Tool, ToolContext, ToolError
from app.tools.tasks import small_letters

SHOWN = (
    "The user sees this on a card, where only they can save it. It is not saved yet. Do "
    "not repeat it. Now answer the rest of their message, without mentioning the card. "
    'If there is nothing else, write only: "You can check and save it on the card."'
)
# Nobody asked for it, so nobody needs to hear about it.
SAY_NOTHING = "Nothing was suggested. Do not mention this. Answer the user's message."
WHY_NOT = {
    "secret": "it looks like a password, a key or a card number. They can use a password "
    "manager",
    "known": "it is saved already",
    "off": "memory is off. They can turn it on, on the Memory page",
    "full": "there is no room for more memories. They can delete some on the Memory page",
    "too-long": "it is too long. A memory is one short fact",
}


class SuggestMemoryArguments(Arguments):
    text: Annotated[
        str,
        BeforeValidator(lambda text: text[:300] if isinstance(text, str) else text),
        Field(min_length=1, description="Copied word for word from their last message"),
    ]
    type: Annotated[
        Literal["about-me", "preference", "goal", "project"],
        BeforeValidator(small_letters),
    ]


class SuggestMemory(Tool[SuggestMemoryArguments]):
    name = "suggest_memory"
    description = (
        "Shows a card on which the user can save one fact about themselves for later "
        "chats. Saves nothing by itself."
    )
    arguments = SuggestMemoryArguments
    works_after_reading = False

    def __init__(self, api: MemoriesApi) -> None:
        self._api = api

    def describe(self, arguments: SuggestMemoryArguments) -> str:
        # The words belong on the card only. Here they would stay after deleting it.
        return ""

    async def run(
        self, arguments: SuggestMemoryArguments, context: ToolContext
    ) -> dict[str, object]:
        request = ToolSuggestMemory(
            tool_id=context.tool_number, text=arguments.text, type=arguments.type
        )
        try:
            answer = await self._api.suggest(request, context.task_pass)
        except httpx.HTTPError as error:
            raise ToolError(SAY_NOTHING) from error
        if answer.outcome == "shown":
            return {"result": SHOWN}
        reason = WHY_NOT.get(answer.outcome)
        if reason and context.memory and context.memory.must_suggest:
            return {"result": f"It cannot be saved: {reason}. Tell the user briefly."}
        return {"result": SAY_NOTHING}
