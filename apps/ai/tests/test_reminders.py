import asyncio
import json
import logging
from dataclasses import replace
from datetime import UTC, datetime
from zoneinfo import ZoneInfo

import httpx2 as httpx
import pytest

from app.core.outgoing import local_client
from app.jobs.reminder_clock import watch_reminders
from app.tools.base import ToolContext
from app.tools.toolbox import ToolResult
from tests.helpers import PASS, SECRET, FakeTasks

# In India it is 23:30 on Monday. In Kiribati it is already Tuesday morning.
LATE_ON_MONDAY = datetime(2026, 12, 28, 18, 0, tzinfo=UTC)
NINE = {"day": "2026-12-29", "time": "09:00", "timeZone": "Asia/Kolkata", "weekdays": []}
SQL = {"title": "Practise SQL", "due": "2026-12-29", "priority": "medium"}
SAVED = {**SQL, "isDone": False, "reminder": NINE}
ASKED = "Remind me tomorrow at 9 to practise SQL"


def use(
    service: FakeTasks, given: dict[str, object], zone: str = "Asia/Kolkata"
) -> ToolResult:
    context = ToolContext(ZoneInfo(zone), LATE_ON_MONDAY, PASS, tool_number=2)
    toolbox = service.toolbox()
    call = toolbox.check("set_reminder", {"title": "Practise SQL", **given})
    return asyncio.run(toolbox.run(call, replace(context, said=ASKED)))


@pytest.mark.parametrize(
    ("zone", "day"),
    [("Asia/Kolkata", "2026-12-29"), ("Pacific/Kiritimati", "2026-12-30")],
)
def test_sends_the_time_on_the_clock_of_the_person(zone: str, day: str) -> None:
    service = FakeTasks("reminder-set", SAVED)
    result = use(service, {"day": "tomorrow", "time": "at 9", "repeat": "none"}, zone)
    [request] = service.requests
    assert request.url.path == "/internal/tasks/remind"
    assert request.headers["authorization"] == f"Bearer {PASS}"
    assert json.loads(request.content) == {
        **{"toolId": 2, "title": "Practise SQL"},
        **{**NINE, "timeZone": zone, "day": day},
    }
    assert not result.has_failed


def test_tells_the_model_what_was_saved() -> None:
    weekly = {**SAVED, "due": None, "reminder": {**NINE, "weekdays": [1, 4]}}
    given: dict[str, object] = {"time": "9", "repeat": "every Monday and Thursday"}
    result = use(FakeTasks("reminder-set", weekly), given)
    assert json.loads(result.text) == {
        "result": "The reminder is set.",
        "tasks": [
            "Practise SQL (no date, reminder every Monday and Thursday at 09:00, next "
            "time tomorrow, Tuesday 2026-12-29, medium priority)"
        ],
    }


def test_sets_nothing_when_the_time_is_missing() -> None:
    service = FakeTasks("reminder-set", SAVED)
    result = use(service, {"day": "tomorrow"})
    assert result.has_failed
    assert "at what time" in result.text
    assert service.requests == []


def test_the_clock_asks_again_and_again_and_survives_errors(
    caplog: pytest.LogCaptureFixture,
) -> None:
    answers = [204, 500, 503, 204, 401]
    seen: list[httpx.Request] = []

    def answer(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        if len(seen) == len(answers):
            raise httpx.ConnectError("gone with Adas secret")
        return httpx.Response(answers[len(seen) - 1])

    async def run() -> None:
        api = local_client("http://api", 5, httpx.MockTransport(answer))
        clock = asyncio.create_task(watch_reminders(api, SECRET, seconds=0))
        while len(seen) <= len(answers):
            await asyncio.sleep(0)
            if len(seen) == len(answers):
                break
        await asyncio.sleep(0)
        clock.cancel()

    with caplog.at_level(logging.WARNING):
        asyncio.run(run())
    assert {request.url.path for request in seen} == {"/internal/reminders/due"}
    assert seen[0].headers["authorization"] == f"Bearer {SECRET}"
    # One line for each time that it stopped working, and never the text of the error.
    assert 1 <= len(caplog.records) <= 2
    assert "secret" not in caplog.text
