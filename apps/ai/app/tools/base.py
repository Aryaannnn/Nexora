from abc import ABC, abstractmethod
from dataclasses import dataclass
from typing import Literal
from zoneinfo import ZoneInfo

from pydantic import BaseModel, ConfigDict

ToolName = Literal["calculate", "current_time", "weather"]


class ToolError(Exception):
    """The tool could not do it. The model reads this text, so keep it safe to share."""


class Arguments(BaseModel):
    """What a tool needs. The model fills it in, so everything is checked."""

    model_config = ConfigDict(extra="forbid")


@dataclass(frozen=True)
class ToolContext:
    """What a tool may know about the person. It never includes the chat."""

    time_zone: ZoneInfo


class Tool[A: Arguments](ABC):
    """Something the model can ask for. Tools look things up and change nothing."""

    name: ToolName
    description: str  # The model chooses a tool by reading this.
    arguments: type[A]

    @abstractmethod
    def describe(self, arguments: A) -> str:
        """What the tool was given, in a few words, for the card in the chat."""

    @abstractmethod
    async def run(self, arguments: A, context: ToolContext) -> dict[str, object]:
        """Does the work. Raises ToolError if it cannot."""
