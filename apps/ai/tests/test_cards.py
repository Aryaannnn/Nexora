import asyncio
import json
from datetime import UTC, datetime
from typing import Any
from zoneinfo import ZoneInfo

import httpx2 as httpx
import pytest
from fastapi.testclient import TestClient

from app.contracts import ChatEmail, ChatPlan
from app.tools.base import ToolContext
from app.tools.draft_email import DraftEmail
from app.tools.study_plan import MakeStudyPlan
from app.tools.toolbox import Toolbox, ToolResult, WrongCallError
from tests.helpers import (
    NO_MEMORIES,
    NOBODYS_FILES,
    PASS,
    SECRET,
    ChatAnswer,
    Script,
    build_app,
    fake_ollama,
    piece,
    says,
    wants,
)

TOOLS = Toolbox([DraftEmail(), MakeStudyPlan()])
MONDAY = datetime(2026, 12, 28, 12, 0, tzinfo=UTC)
EMAIL = {"subject": "Heating", "text": "Hi [name],\n\nThe heating is broken."}
STEPS = [{"day": 1, "title": "Read"}, {"day": 3, "title": "Practise"}]


def use(
    name: str,
    given: dict[str, object],
    now: datetime = MONDAY,
    zone: str = "Asia/Kolkata",
) -> ToolResult:
    context = ToolContext(ZoneInfo(zone), asked_at=now, task_pass=PASS)
    return asyncio.run(TOOLS.run(TOOLS.check(name, given), context))


def plan(**given: object) -> list[tuple[str, str]]:
    result = use("make_study_plan", {"goal": "Chess", "steps": STEPS, **given})
    assert result.card
    assert isinstance(result.card.content, ChatPlan)
    return [(step.due, step.title) for step in result.card.content.steps]


def test_makes_a_draft_and_says_that_nothing_was_sent() -> None:
    result = use("draft_email", {**EMAIL, "recipient": None})
    assert result.card
    assert result.card.content == ChatEmail(to="", **EMAIL)
    assert "Nothing was sent" in result.text


def test_a_name_is_not_an_address() -> None:
    for given, to in (("Ravi", ""), ("ravi@example.com", "ravi@example.com")):
        card = use("draft_email", {**EMAIL, "recipient": given}).card
        assert card
        assert isinstance(card.content, ChatEmail)
        assert card.content.to == to


def test_code_works_out_the_dates() -> None:
    assert plan(start="tomorrow") == [("2026-12-29", "Read"), ("2026-12-31", "Practise")]
    assert plan(start="Friday")[1] == ("2027-01-03", "Practise")
    assert plan()[0][0] == "2026-12-28"
    mixed = plan(steps=[STEPS[1], STEPS[0]])
    assert [title for _, title in mixed] == ["Read", "Practise"]


def test_the_plan_starts_on_the_day_of_the_browser() -> None:
    late = datetime(2026, 12, 28, 18, 30, tzinfo=UTC)
    given: dict[str, object] = {"goal": "Chess", "steps": STEPS, "start": "today"}
    for zone, day in (("Asia/Kolkata", "2026-12-29"), ("Europe/Paris", "2026-12-28")):
        card = use("make_study_plan", given, late, zone).card
        assert card
        assert isinstance(card.content, ChatPlan)
        assert card.content.steps[0].due == day


@pytest.mark.parametrize("start", ["yesterday", "2024-01-01", "soon", "next month"])
def test_asks_for_the_day_when_the_start_is_wrong(start: str) -> None:
    result = use("make_study_plan", {"goal": "Chess", "steps": STEPS, "start": start})
    assert result.has_failed
    assert result.card is None
    assert "Ask the user for the start day" in result.text


@pytest.mark.parametrize(
    ("name", "given"),
    [
        ("make_study_plan", {"goal": "Chess", "steps": []}),
        ("make_study_plan", {"goal": "Chess", "steps": [STEPS[0]] * 11}),
        ("make_study_plan", {"goal": "Chess", "steps": [{"day": 0, "title": "x"}]}),
        ("make_study_plan", {"goal": "Chess", "steps": STEPS, "approve": True}),
        ("draft_email", {**EMAIL, "text": " "}),
        ("draft_email", {**EMAIL, "send": True}),
        ("send_email", EMAIL),
        ("add_plan", {}),
    ],
)
def test_refuses_wrong_calls(name: str, given: dict[str, object]) -> None:
    with pytest.raises(WrongCallError):
        TOOLS.check(name, given)


def test_shortens_a_long_step() -> None:
    [(_, title)] = plan(steps=[{"day": 1, "title": "word " * 60}])
    assert len(title) <= 120
    assert title.endswith("…")


def test_the_model_is_told_the_shape_of_a_step() -> None:
    tools: list[Any] = TOOLS.descriptions()
    steps = tools[1]["function"]["parameters"]["properties"]["steps"]
    assert steps["type"] == "array"
    assert steps["items"]["required"] == ["day", "title"]
    assert steps["items"]["properties"]["day"]["type"] == "integer"


def ask(*answers: ChatAnswer) -> tuple[list[dict[str, Any]], Script]:
    script = Script(*answers)
    app = build_app(ollama=fake_ollama(chat=script), toolbox=TOOLS)
    body = {
        "messages": [{"role": "user", "content": "Draft an email"}],
        **{"timeZone": "Asia/Kolkata", "taskPass": PASS},
        "documents": NOBODYS_FILES,
        "memory": NO_MEMORIES,
    }
    headers = {"authorization": f"Bearer {SECRET}"}
    response = TestClient(app).post("/internal/chat", json=body, headers=headers)
    return [json.loads(line) for line in response.text.splitlines()], script


DRAFT = wants(("draft_email", EMAIL))
DONE = {"type": "done", "isCutOff": False}


def test_writes_one_sentence_after_the_card() -> None:
    model = says("Your draft for Mr. Rao", " is ready.", " Hi [name],", " the heating")
    events, script = ask(DRAFT, model)
    assert events[1]["email"] == {"to": "", **EMAIL}
    assert events[2:] == [
        {"type": "text", "text": "Your draft for Mr. Rao is ready."},
        DONE,
    ]
    last = script.requests[-1]
    assert last["tools"] == script.requests[0]["tools"]
    assert last["options"]["num_predict"] == 60


DRAFT_AGAIN = wants(("draft_email", {**EMAIL, "subject": "Again"}))


@pytest.mark.parametrize(
    "closing",
    [
        says("This sentence never", done_reason="length"),
        says("Subject: Heating\n", "Hi [name],"),
        DRAFT_AGAIN,  # Never run: one card is enough.
        lambda _request: httpx.Response(500),
    ],
)
def test_the_card_is_enough_without_a_good_sentence(closing: ChatAnswer) -> None:
    events, _ = ask(DRAFT, closing)
    assert events[1]["status"] == "done"
    assert events[2:] == [DONE]


UNFINISHED = {
    **{"type": "tool", "id": 1, "name": "unfinished", "input": "", "status": "failed"}
}


def cut_off(text: str = "", tokens: int = 600, message: object = None) -> ChatAnswer:
    """What Ollama really does: a tool request that is cut off just disappears."""
    end = {"done": True, "done_reason": "length", "eval_count": tokens}
    last = json.dumps({"message": message or {"content": ""}, **end}).encode() + b"\n"
    body = (piece(text) if text else b"") + last
    return lambda _request: httpx.Response(200, content=body)


def test_says_that_a_draft_was_cut_off() -> None:
    assert ask(cut_off())[0] == [UNFINISHED, DONE]
    events, _ = ask(cut_off("Here is your draft:"))
    assert events == [{"type": "text", "text": "Here is your draft:"}, UNFINISHED, DONE]


def test_never_shows_half_a_draft() -> None:
    call = {"function": {"name": "draft_email", "arguments": EMAIL}}
    events, _ = ask(cut_off(message={"content": "", "tool_calls": [call]}))
    assert events == [UNFINISHED, DONE]


def test_an_ordinary_long_answer_is_not_a_cut_off_draft() -> None:
    events, _ = ask(cut_off("word " * 600))
    assert events[-1] == {"type": "done", "isCutOff": True}
    assert len(events) == 2
