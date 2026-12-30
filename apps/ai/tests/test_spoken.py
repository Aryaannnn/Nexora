import json
from typing import Any

import httpx2 as httpx
import pytest
from fastapi.testclient import TestClient

from app.core.instructions import INSTRUCTIONS
from app.core.spoken import HINT, OPENING
from tests.helpers import (
    NO_MEMORIES,
    NOBODYS_FILES,
    PASS,
    SECRET,
    Script,
    build_app,
    fake_ollama,
    says,
)

HEADERS = {"authorization": f"Bearer {SECRET}"}
type Turn = dict[str, Any]


def user(content: str, *, is_spoken: bool = True) -> Turn:
    return {"role": "user", "content": content, "isSpoken": is_spoken}


def asked(*turns: Turn, given: tuple[str, ...] = ()) -> list[Turn]:
    """What the model reads for this chat."""
    model = Script(says("Sure."))
    app = build_app(ollama=fake_ollama("test-model:4b", chat=model))
    body = {
        **{"messages": turns, "timeZone": "Europe/Paris", "taskPass": PASS},
        "documents": NOBODYS_FILES,
        "memory": {**NO_MEMORIES, "given": given},
    }
    response = TestClient(app).post("/internal/chat", json=body, headers=HEADERS)
    assert json.loads(response.text.splitlines()[-1])["type"] == "done"
    return list(model.requests[0]["messages"])


def test_a_spoken_chat_only_grows_at_its_end() -> None:
    """Otherwise the model reads everything again, which takes most of a minute."""
    answer = {"role": "assistant", "content": "Because of the air."}
    first = [user("Why is the sky blue?")]
    second = [*first, answer, user("And at night?")]
    third = [*second, answer, user("In detail, please.", is_spoken=False)]
    for given in ((), ("I live in Pune.",)):
        chats = [asked(*chat, given=given) for chat in (first, second, third)]
        assert chats[1][: len(chats[0])] == chats[0]
        assert chats[2][: len(chats[1])] == chats[1]
    assert chats[0][1:3] == list(OPENING)
    assert chats[0][-1]["content"].endswith(f"Why is the sky blue?{HINT}")
    assert chats[2][-1]["content"] == "In detail, please."


def test_a_typed_chat_stays_as_it_was() -> None:
    chat = asked(user("Hi", is_spoken=False))
    assert [turn["content"] for turn in chat] == [INSTRUCTIONS, "Hi"]
    # And a chat that was typed at first does not get another beginning.
    answer = {"role": "assistant", "content": "Hello."}
    chat = asked(user("Hi", is_spoken=False), answer, user("And you?"))
    assert [turn["content"] for turn in chat[1:3]] == ["Hi", "Hello."]


def test_the_opening_is_read_in_advance(caplog: pytest.LogCaptureFixture) -> None:
    model = Script(says("x"))
    app = build_app(ollama=fake_ollama("test-model:4b", chat=model))
    with TestClient(app) as client, caplog.at_level("INFO"):
        assert client.post("/internal/chat/ready").status_code == 401
        path = "/internal/chat/ready"
        assert client.post(path, headers=HEADERS).status_code == 204
    assert "ready for a spoken chat" in caplog.text
    (request,) = model.requests
    assert request["messages"] == asked(user("Hi"))[:2]
    assert request["options"]["num_predict"] == 1


def test_getting_ready_may_fail(caplog: pytest.LogCaptureFixture) -> None:
    def broken(_request: dict[str, Any]) -> httpx.Response:
        return httpx.Response(500)

    app = build_app(ollama=fake_ollama("test-model:4b", chat=broken))
    with TestClient(app) as client:
        path = "/internal/chat/ready"
        assert client.post(path, headers=HEADERS).status_code == 204
        assert "getting ready failed" in caplog.text
