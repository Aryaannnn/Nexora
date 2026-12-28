"""Shows a study plan on a card. Only the user can turn it into tasks, with a button."""

from datetime import timedelta
from typing import Annotated

from pydantic import BaseModel, BeforeValidator, ConfigDict, Field

from app.contracts import ChatPlan, ChatStep
from app.tools.base import Arguments, Card, Tool, ToolContext, ToolError
from app.tools.dates import find_day
from app.tools.tasks import empty_if_missing

TITLE_LETTERS = 120


def shorten(value: object) -> object:
    """A long title is no reason to let the model write the whole plan again."""
    if not isinstance(value, str):
        return value
    text = " ".join(value.split())
    return (
        text if len(text) <= TITLE_LETTERS else f"{text[: TITLE_LETTERS - 1].rstrip()}…"
    )


ShortText = Annotated[str, BeforeValidator(shorten), Field(min_length=1)]


class Step(BaseModel):
    model_config = ConfigDict(extra="forbid")

    day: Annotated[int, Field(ge=1, le=366, description="1 is the start day")]
    title: Annotated[ShortText, Field(description="What to do, at most 10 words")]


class MakeStudyPlanArguments(Arguments):
    goal: Annotated[ShortText, Field(description="What the user wants to learn")]
    start: Annotated[
        str,
        BeforeValidator(empty_if_missing),
        Field(
            max_length=40,
            description="The start day in the user's words, in English: tomorrow, "
            "Monday. Never work out the date. Leave it out if they did not say it.",
        ),
    ] = ""
    steps: Annotated[
        list[Step],
        Field(
            min_length=1, max_length=10, description="At most 10 steps, in order of days"
        ),
    ]


class MakeStudyPlan(Tool[MakeStudyPlanArguments]):
    name = "make_study_plan"
    description = (
        "Shows a study plan with a date for each step. The user can edit it and add it "
        "to their tasks with a button. Use it when they want a study or learning plan, "
        "or a change to one. Adds nothing by itself."
    )
    arguments = MakeStudyPlanArguments

    def describe(self, arguments: MakeStudyPlanArguments) -> str:
        return arguments.goal

    async def run(self, arguments: MakeStudyPlanArguments, context: ToolContext) -> Card:
        start = find_day(arguments.start or "today", context.today)
        if not start or start < context.today:
            raise ToolError(
                "No plan was made: the start is not clearly one day from today on. "
                "Ask the user for the start day."
            )
        steps = [
            ChatStep(
                title=step.title,
                due=(start + timedelta(days=step.day - 1)).isoformat(),
            )
            for step in sorted(arguments.steps, key=lambda step: step.day)
        ]
        return Card(
            ChatPlan(goal=arguments.goal, steps=steps),
            "The plan is on a card. It is not in the user's tasks. Only the user can add "
            "it, with a button on the card.",
        )
