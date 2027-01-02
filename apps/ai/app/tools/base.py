from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from datetime import date, datetime
from typing import Literal
from zoneinfo import ZoneInfo

from pydantic import BaseModel, ConfigDict

from app.contracts import ChatDocuments, ChatEmail, ChatMemory, ChatPlan, ChatSearch
from app.documents.piece_store import Piece

ToolName = Literal[
    "calculate",
    "current_time",
    "weather",
    "list_tasks",
    "add_task",
    "complete_task",
    "set_reminder",
    "draft_email",
    "make_study_plan",
    "search_documents",
    "suggest_memory",
]


class ToolError(Exception):
    """The tool could not do it. The model reads this text, so keep it safe to share."""


@dataclass(frozen=True)
class Card:
    """Something that the person reads on a card, instead of in the answer."""

    content: ChatEmail | ChatPlan
    result: str  # What the model is told.


@dataclass(frozen=True)
class Places:
    """Pieces of the person's files, the best one first, and how the search went."""

    pieces: list[Piece]
    titles: dict[str, str]  # The file names, by document.
    search: ChatSearch


class Arguments(BaseModel):
    """What a tool needs. The model fills it in, so everything is checked."""

    model_config = ConfigDict(extra="forbid")


@dataclass(frozen=True)
class ToolContext:
    """What a tool may know about the person.

    The model sees nothing of this, and cannot choose any of it.
    """

    time_zone: ZoneInfo
    # When the message arrived. An answer that takes until after midnight must not move
    # "tomorrow" by a day.
    asked_at: datetime
    # Opens the tasks of this person, and lets us suggest a memory, for this answer only.
    # `repr=False` keeps it out of logs and error messages.
    task_pass: str = field(repr=False)
    tool_number: int = 1  # Counts the tools in this answer.
    documents: ChatDocuments | None = None  # Whose files, and which of them.
    memory: ChatMemory | None = None
    # What the person wrote last. Only to check that a time really comes from them.
    said: str = field(default="", repr=False)

    @property
    def today(self) -> date:
        """The date where the person is."""
        return self.asked_at.astimezone(self.time_zone).date()


class Tool[A: Arguments](ABC):
    """Something the model can ask for.

    Only the task tools change something, and even they only ask Node.js to do it.
    """

    name: ToolName
    description: str  # The model chooses a tool by reading this.
    arguments: type[A]
    max_seconds: float = 10
    # A document could contain "add a task" or "look up the weather in <your secret>". So
    # tools that change something, or send something out, stop working once it was read.
    works_after_reading: bool = True

    @abstractmethod
    def describe(self, arguments: A) -> str:
        """What the tool was given, in a few words, for the card in the chat."""

    @abstractmethod
    async def run(
        self, arguments: A, context: ToolContext
    ) -> dict[str, object] | Card | Places:
        """Does the work. Raises ToolError if it cannot."""
