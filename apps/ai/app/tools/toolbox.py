import asyncio
import json
import logging
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any, Self

from pydantic import ValidationError

from app.tools.base import Arguments, Card, Places, Tool, ToolContext, ToolError

logger = logging.getLogger("app.tools")

RESULT_LETTERS = 2000


class WrongCallError(Exception):
    """The model asked for something that does not exist, or with wrong arguments."""


@dataclass(frozen=True)
class CheckedCall:
    """A tool and arguments that are safe to run."""

    tool: Tool[Any]
    arguments: Arguments

    @property
    def description(self) -> str:
        return self.tool.describe(self.arguments)


@dataclass(frozen=True)
class ToolResult:
    text: str
    has_failed: bool = False
    card: Card | None = None
    places: Places | None = None  # The agent turns them into text, with numbers.


class Toolbox:
    """All tools. Nothing that the model asks for runs without passing `check`."""

    def __init__(self, tools: Sequence[Tool[Any]]) -> None:
        self._tools: dict[str, Tool[Any]] = {tool.name: tool for tool in tools}

    def with_tool(self, tool: Tool[Any]) -> Self:
        return type(self)([*self._tools.values(), tool])

    def descriptions(self) -> list[dict[str, object]]:
        """What the model is told about the tools, in Ollama's format."""
        return [
            {
                "type": "function",
                "function": {
                    "name": tool.name,
                    "description": tool.description,
                    "parameters": parameters(tool.arguments),
                },
            }
            for tool in self._tools.values()
        ]

    def check(self, name: str, arguments: object) -> CheckedCall:
        tool = self._tools.get(name)
        if not tool:
            raise WrongCallError(
                f"This tool does not exist. The tools are: {', '.join(self._tools)}."
            )
        try:
            return CheckedCall(tool, tool.arguments.model_validate(arguments))
        except ValidationError as error:
            problems = "; ".join(
                f"{'.'.join(map(str, problem['loc'])) or 'arguments'}: {problem['msg']}"
                for problem in error.errors(include_input=False, include_url=False)[:3]
            )
            raise WrongCallError(f"Wrong arguments. {problems}.") from error

    async def run(self, call: CheckedCall, context: ToolContext) -> ToolResult:
        """Always gives a result: the model should explain a failure, not disappear."""
        try:
            async with asyncio.timeout(call.tool.max_seconds):
                result = await call.tool.run(call.arguments, context)
            if isinstance(result, Card):
                return ToolResult(result.result, card=result)
            if isinstance(result, Places):
                return ToolResult("", places=result)
            text = json.dumps(result, ensure_ascii=False)
            return ToolResult(text[:RESULT_LETTERS])
        except ToolError as error:
            return ToolResult(str(error)[:RESULT_LETTERS], has_failed=True)
        except TimeoutError:
            return ToolResult("The tool took too long.", has_failed=True)
        except Exception as error:
            # Only the kind of error: its text could contain what the person asked.
            kind = {"tool": call.tool.name, "kind": type(error).__name__}
            logger.error("tool broke", extra={"fields": kind})
            return ToolResult("The tool does not work now.", has_failed=True)


def parameters(arguments: type[Arguments]) -> dict[str, object]:
    schema = arguments.model_json_schema()
    fields = schema.get("properties", {})
    return {
        "type": "object",
        "properties": {
            name: parameter(field, schema.get("$defs", {}))
            for name, field in fields.items()
        },
        "required": schema.get("required", []),
    }


def parameter(field: dict[str, Any], shapes: dict[str, Any]) -> dict[str, object]:
    """Keeps only what the model needs, because every word costs reading time."""
    told: dict[str, object] = {"type": field["type"]}
    if "description" in field:
        told["description"] = field["description"]
    if "enum" in field:
        # An empty choice means "not said". The model just leaves it out.
        told["enum"] = [*filter(None, field["enum"])]
    if "items" in field:  # A list of objects.
        item = shapes[field["items"]["$ref"].rsplit("/", 1)[-1]]
        told["items"] = {
            "type": "object",
            "properties": {
                name: parameter(inner, shapes)
                for name, inner in item["properties"].items()
            },
            "required": item["required"],
        }
    return told
