"""The tool that sets a reminder. Our code works out the time, never the model."""

from typing import Annotated

from pydantic import BeforeValidator, Field

from app.clients.tasks_api import TasksApi
from app.contracts import ToolSetReminder
from app.contracts.generated.tool_set_reminder import Weekday
from app.tools.base import Arguments, Tool, ToolContext
from app.tools.tasks import Title, ask, empty_if_missing, report
from app.tools.times import find_when


def words(value: object) -> object:
    value = empty_if_missing(value)
    return "" if value in ("never", "no", "Never", "No") else value


Words = Annotated[str, BeforeValidator(words)]


class SetReminderArguments(Arguments):
    title: Annotated[
        Title, Field(description="What to do, without day and time: Practise SQL")
    ]
    day: Annotated[
        Words,
        Field(
            max_length=60,
            description="The day in the user's words, in English: tomorrow, Friday, "
            "3 May. Never work out the date. Leave it out if they did not say it.",
        ),
    ] = ""
    time: Annotated[
        Words,
        Field(
            max_length=60,
            description="The time in the user's words, in English: 9, 6 pm, half past "
            "8 in the evening, in 20 minutes. Never choose a time. Leave it out if they "
            "did not say it.",
        ),
    ] = ""
    repeat: Annotated[
        Words,
        Field(
            max_length=80,
            description="Only if the user wants it again and again: every day, every "
            "Monday and Thursday",
        ),
    ] = ""


class SetReminder(Tool[SetReminderArguments]):
    name = "set_reminder"
    description = (
        "Reminds the user of something at a time, once or repeatedly. It also adds the "
        "task, so never use add_task for the same thing. Use it when the user asks to be "
        "reminded."
    )
    arguments = SetReminderArguments
    works_after_reading = False

    def __init__(self, api: TasksApi) -> None:
        self._api = api

    def describe(self, arguments: SetReminderArguments) -> str:
        return arguments.title

    async def run(
        self, arguments: SetReminderArguments, context: ToolContext
    ) -> dict[str, object]:
        when = find_when(
            f"{arguments.day} {arguments.time}",
            arguments.repeat,
            context.asked_at.astimezone(context.time_zone),
            context.said,
        )
        request = ToolSetReminder(
            tool_id=context.tool_number,
            title=arguments.title,
            day=when.day.isoformat(),
            time=f"{when.time:%H:%M}",
            time_zone=str(context.time_zone),
            weekdays=[Weekday(number) for number in when.weekdays],
        )
        return report(await ask(self._api, "remind", request, context), context.today)
