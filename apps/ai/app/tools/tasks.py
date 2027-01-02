"""The three task tools. There is no tool to delete a task, on purpose."""

from datetime import date
from typing import Annotated, Literal

import httpx2 as httpx
from pydantic import BaseModel, BeforeValidator, Field, StringConstraints, ValidationError

from app.clients.tasks_api import TasksApi
from app.contracts import ToolAddTask, ToolCompleteTask, ToolListTasks, ToolTasks
from app.contracts.generated.tool_tasks import ToolReminder, ToolTask
from app.tools.base import Arguments, Tool, ToolContext, ToolError
from app.tools.dates import DAYS, find_day

WHICH_ONE = "Nothing was changed. Ask the user which of these tasks they mean."
RESULTS = {
    "added": "The task was added.",
    "already-added": "This task is already in the list. It was not added again.",
    "updated": "The task was already in the list. It now has these details.",
    "completed": "The task is now done.",
    "already-completed": "This task was done already.",
    "unclear": WHICH_ONE,
    "not-found": "Nothing was changed. No open task has this title. If one of these "
    "tasks is clearly the same, use the tool again with its exact title. If not, ask "
    "the user.",
    "reminder-set": "The reminder is set.",
    "reminder-changed": "The reminder of this task was changed.",
    "reminder-already-set": "This was set already. Nothing was set again.",
    "past": "Nothing was set: this time is over already. Ask the user for another time.",
    "too-many": "Nothing was changed. The limit is reached: 5 changes in one answer, "
    "or 500 open tasks.",
}
# For the card in the chat.
WHICH = {
    **{"today": "Due today", "upcoming": "Upcoming"},
    **{"open": "All open", "done": "Finished"},
}


def empty_if_missing(value: object) -> object:
    """Small models send null, or "none", for something that the person did not say."""
    if value is None:
        return ""
    text = value.strip() if isinstance(value, str) else value
    return "" if text in ("none", "None", "null") else text


def small_letters(value: object) -> object:
    value = empty_if_missing(value)
    return value.lower() if isinstance(value, str) else value


Title = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)
]
Day = Annotated[str, BeforeValidator(empty_if_missing)]


class ListTasksArguments(Arguments):
    which: Annotated[
        Literal["today", "upcoming", "open", "done"],
        BeforeValidator(small_letters),
        Field(
            description="today: due today or late. upcoming: later or without a date. "
            "open: everything that is not done. done: finished."
        ),
    ]


class AddTaskArguments(Arguments):
    title: Annotated[
        Title, Field(description="What to do, without the day: Call the bank")
    ]
    due: Annotated[
        Day,
        Field(
            max_length=40,
            description="The day in the user's words, in English: tomorrow, Friday, "
            "31 December. Never work out the date. Leave it out if there is none.",
        ),
    ] = ""
    priority: Annotated[
        Literal["", "low", "medium", "high"],
        BeforeValidator(small_letters),
        Field(description="Only if the user says how important it is."),
    ] = ""


class CompleteTaskArguments(Arguments):
    title: Annotated[Title, Field(description="The task, in the user's words: bank")]
    due: Annotated[
        Day,
        Field(
            max_length=40,
            description="Only if the user names the day of the task: Friday",
        ),
    ] = ""


class ListTasks(Tool[ListTasksArguments]):
    name = "list_tasks"
    description = "Reads the user's own tasks. Use it when they ask what they have to do."
    arguments = ListTasksArguments

    def __init__(self, api: TasksApi) -> None:
        self._api = api

    def describe(self, arguments: ListTasksArguments) -> str:
        return WHICH[arguments.which]

    async def run(
        self, arguments: ListTasksArguments, context: ToolContext
    ) -> dict[str, object]:
        today = context.today
        request = ToolListTasks(which=arguments.which, today=today.isoformat())
        found = await ask(self._api, "list", request, context)
        return {
            "today": in_words(today, today),
            "number_of_tasks": found.total,
            "tasks": [line(task, today) for task in found.tasks],
        }


class AddTask(Tool[AddTaskArguments]):
    name = "add_task"
    description = (
        "Adds one task to the user's list. Use it only when the user asks you to add or "
        "remember something. Never use it for your own ideas."
    )
    arguments = AddTaskArguments
    works_after_reading = False

    def __init__(self, api: TasksApi) -> None:
        self._api = api

    def describe(self, arguments: AddTaskArguments) -> str:
        return arguments.title

    async def run(
        self, arguments: AddTaskArguments, context: ToolContext
    ) -> dict[str, object]:
        due = day_called(arguments.due, context.today)
        if due and due < context.today:
            raise ToolError(
                "Nothing was added: this date is in the past. Ask the user for the day."
            )
        request = ToolAddTask(
            tool_id=context.tool_number,
            title=arguments.title,
            due=due.isoformat() if due else None,
            priority=arguments.priority or None,
        )
        return report(await ask(self._api, "add", request, context), context.today)


class CompleteTask(Tool[CompleteTaskArguments]):
    name = "complete_task"
    description = (
        "Marks one of the user's tasks as done. Use it only when the user says that they "
        "finished it, or asks you to tick it off. It finds the task by its title."
    )
    arguments = CompleteTaskArguments
    works_after_reading = False

    def __init__(self, api: TasksApi) -> None:
        self._api = api

    def describe(self, arguments: CompleteTaskArguments) -> str:
        return arguments.title

    async def run(
        self, arguments: CompleteTaskArguments, context: ToolContext
    ) -> dict[str, object]:
        due = day_called(arguments.due, context.today)
        request = ToolCompleteTask(
            tool_id=context.tool_number,
            title=arguments.title,
            due=due.isoformat() if due else None,
        )
        return report(await ask(self._api, "complete", request, context), context.today)


async def ask(
    api: TasksApi, action: str, request: BaseModel, context: ToolContext
) -> ToolTasks:
    try:
        return await api.send(action, request, context.task_pass)
    except (httpx.HTTPError, ValidationError) as error:
        # The request may have arrived although its answer did not.
        raise ToolError(
            "The tasks cannot be reached now. Tell the user to look at the Tasks page."
        ) from error


def day_called(text: str, today: date) -> date | None:
    if not text:
        return None
    if day := find_day(text, today):
        return day
    raise ToolError(
        "Nothing was changed: this is not clearly one day. Ask the user for the day."
    )


def report(answer: ToolTasks, today: date) -> dict[str, object]:
    return {
        "result": RESULTS.get(answer.outcome, answer.outcome),
        "tasks": [line(task, today) for task in answer.tasks],
    }


def line(task: ToolTask, today: date) -> str:
    due = (
        f"due {in_words(date.fromisoformat(task.due), today)}" if task.due else "no date"
    )
    if task.reminder:
        due += f", reminder {reminder_in_words(task.reminder, today)}"
    return f"{task.title} ({due}, {task.priority} priority)"


def reminder_in_words(reminder: ToolReminder, today: date) -> str:
    day = in_words(date.fromisoformat(reminder.day), today)
    if not reminder.weekdays:
        return f"{day} at {reminder.time}"
    names = [DAYS[weekday.root - 1].capitalize() for weekday in reminder.weekdays]
    repeat = "day" if len(names) == len(DAYS) else " and ".join(names)
    return f"every {repeat} at {reminder.time}, next time {day}"


def in_words(day: date, today: date) -> str:
    near = {-1: "yesterday, ", 0: "today, ", 1: "tomorrow, "}.get((day - today).days, "")
    late = ", late" if day < today else ""
    return f"{near}{day:%A} {day.isoformat()}{late}"
