import asyncio
import json
import logging
from datetime import UTC, datetime
from typing import Any
from zoneinfo import ZoneInfo

import httpx2 as httpx
import pytest
from fastapi.testclient import TestClient

from app.tools.base import ToolContext
from app.tools.toolbox import ToolResult, WrongCallError
from tests.helpers import (
    NO_MEMORIES,
    NOBODYS_FILES,
    PASS,
    SECRET,
    ChatAnswer,
    FakeTasks,
    Script,
    build_app,
    fake_ollama,
    says,
    wants,
)

# In India it is 23:30 on Monday. In Kiribati it is already Tuesday morning.
LATE_ON_MONDAY = datetime(2026, 12, 28, 18, 0, tzinfo=UTC)
MILK = {"title": "Buy milk", "due": None, "priority": "medium", "isDone": False}


def context(zone: str = "Asia/Kolkata", now: datetime = LATE_ON_MONDAY) -> ToolContext:
    return ToolContext(ZoneInfo(zone), asked_at=now, task_pass=PASS, tool_number=3)


def use(
    service: FakeTasks,
    name: str,
    given: dict[str, object],
    where: ToolContext | None = None,
) -> ToolResult:
    toolbox = service.toolbox()
    call = toolbox.check(name, given)
    return asyncio.run(toolbox.run(call, where or context()))


def test_adds_a_task_with_the_pass_and_without_a_user() -> None:
    service = FakeTasks("added", MILK)
    given: dict[str, object] = {
        "title": " Buy milk ",
        "due": "tomorrow",
        "priority": "High",
    }
    result = use(service, "add_task", given)
    [request] = service.requests
    assert request.url.path == "/internal/tasks/add"
    assert request.headers["authorization"] == f"Bearer {PASS}"
    assert json.loads(request.content) == {
        **{"toolId": 3, "title": "Buy milk", "due": "2026-12-29", "priority": "high"},
    }
    assert not result.has_failed
    assert "The task was added." in result.text


@pytest.mark.parametrize(
    "missing", [{}, {"due": None, "priority": None}, {"due": "none"}]
)
def test_a_date_and_a_priority_are_optional(missing: dict[str, object]) -> None:
    service = FakeTasks("added", MILK)
    use(service, "add_task", {"title": "Buy milk", **missing})
    sent = json.loads(service.requests[0].content)
    assert (sent["due"], sent["priority"]) == (None, None)


@pytest.mark.parametrize(
    ("zone", "minute", "tomorrow"),
    [
        ("Asia/Kolkata", datetime(2026, 12, 28, 18, 29, tzinfo=UTC), "2026-12-29"),
        ("Asia/Kolkata", datetime(2026, 12, 28, 18, 30, tzinfo=UTC), "2026-12-30"),
        ("Pacific/Kiritimati", LATE_ON_MONDAY, "2026-12-30"),
        ("America/Los_Angeles", datetime(2026, 12, 29, 7, 59, tzinfo=UTC), "2026-12-29"),
        ("America/Los_Angeles", datetime(2026, 12, 29, 8, 0, tzinfo=UTC), "2026-12-30"),
    ],
)
def test_tomorrow_follows_the_browser_around_midnight(
    zone: str, minute: datetime, tomorrow: str
) -> None:
    service = FakeTasks("added", MILK)
    given: dict[str, object] = {"title": "Buy milk", "due": "tomorrow"}
    use(service, "add_task", given, context(zone, minute))
    assert json.loads(service.requests[0].content)["due"] == tomorrow


@pytest.mark.parametrize("due", ["yesterday", "2024-05-01", "next week", "soon"])
def test_does_not_add_a_task_for_an_unclear_or_past_day(due: str) -> None:
    service = FakeTasks("added", MILK)
    result = use(service, "add_task", {"title": "Buy milk", "due": due})
    assert result.has_failed
    assert "Ask the user for the day" in result.text
    assert service.requests == []


def test_lists_tasks_with_their_days_in_words() -> None:
    service = FakeTasks(
        "listed",
        MILK,
        {**MILK, "title": "Call the bank", "due": "2026-12-29"},
        {**MILK, "title": "Pay rent", "due": "2026-12-25"},
    )
    result = json.loads(use(service, "list_tasks", {"which": "open"}).text)
    assert json.loads(service.requests[0].content) == {
        **{"which": "open", "today": "2026-12-28"},
    }
    assert result == {
        "today": "today, Monday 2026-12-28",
        "number_of_tasks": 3,
        "tasks": [
            "Buy milk (no date, medium priority)",
            "Call the bank (due tomorrow, Tuesday 2026-12-29, medium priority)",
            "Pay rent (due Friday 2026-12-25, late, medium priority)",
        ],
    }


def test_asks_which_one_when_two_tasks_match() -> None:
    service = FakeTasks("unclear", MILK, {**MILK, "due": "2026-12-29"})
    result = use(service, "complete_task", {"title": "milk"})
    assert "Nothing was changed. Ask the user which" in result.text
    assert "tomorrow" in result.text


@pytest.mark.parametrize("status", [401, 500])
def test_explains_that_the_tasks_cannot_be_reached(status: int) -> None:
    result = use(FakeTasks("added", status=status), "add_task", {"title": "Buy milk"})
    assert result.has_failed
    assert "Tasks page" in result.text


@pytest.mark.parametrize(
    ("name", "given"),
    [
        ("delete_task", {"title": "Buy milk"}),
        ("add_task", {"title": "Buy milk", "user": "eve"}),
        ("add_task", {"title": "Buy milk", "task_pass": "mine"}),
        ("add_task", {"title": "  "}),
        ("add_task", {"title": "x" * 121}),
        ("add_task", {"title": "Buy milk", "priority": "urgent"}),
        ("complete_task", {}),
        ("list_tasks", {"which": "everyone"}),
    ],
)
def test_refuses_wrong_calls(name: str, given: dict[str, object]) -> None:
    with pytest.raises(WrongCallError):
        FakeTasks("added").toolbox().check(name, given)


def test_the_model_is_told_the_choices() -> None:
    tools: list[Any] = FakeTasks("added").toolbox().descriptions()
    functions = {tool["function"]["name"]: tool["function"] for tool in tools}
    add = functions["add_task"]
    fields = add["parameters"]
    assert fields["required"] == ["title"]
    assert fields["properties"]["priority"]["enum"] == ["low", "medium", "high"]


def ask(service: FakeTasks, *answers: ChatAnswer) -> tuple[httpx.Response, Script]:
    script = Script(*answers)
    app = build_app(ollama=fake_ollama(chat=script), toolbox=service.toolbox())
    body = {
        "messages": [{"role": "user", "content": "Add milk and bread"}],
        **{"timeZone": "Asia/Kolkata", "taskPass": PASS},
        "documents": NOBODYS_FILES,
        "memory": NO_MEMORIES,
    }
    headers = {"authorization": f"Bearer {SECRET}"}
    return TestClient(app).post("/internal/chat", json=body, headers=headers), script


def test_the_model_and_the_log_never_see_the_pass(
    caplog: pytest.LogCaptureFixture,
) -> None:
    caplog.set_level(logging.DEBUG)
    service = FakeTasks("added", MILK)
    calls = [("add_task", {"title": name}) for name in ("Buy milk", "Buy bread")]
    response, script = ask(service, wants(*calls), says("Added."))
    sent = [json.loads(request.content) for request in service.requests]
    assert [request["toolId"] for request in sent] == [1, 2]
    assert PASS not in json.dumps(script.requests)
    assert PASS not in response.text
    logs = caplog.text + "".join(str(vars(record)) for record in caplog.records)
    assert PASS not in logs
    assert "Buy milk" not in logs
    assert PASS not in repr(context())
