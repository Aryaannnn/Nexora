"""The door for web requests, and the record that the receipt is made from."""

import asyncio
import json
import re
from pathlib import Path
from typing import Any

import httpx2 as httpx
import pytest
from fastapi.testclient import TestClient
from jsonschema import Draft202012Validator

from app.core import record
from app.core.outgoing import (
    ALLOWED,
    FORECAST_URL,
    PLACES_URL,
    RefusedRequestError,
    internet_client,
    local_client,
)
from app.core.record import Record, Records
from app.tools.toolbox import Toolbox
from app.tools.weather import Weather
from tests.helpers import (
    NO_MEMORIES,
    PARIS,
    SCHEMAS,
    SECRET,
    ChatAnswer,
    FakeWeather,
    Script,
    build_app,
    fake_ollama,
    piece,
    says,
    wants,
)
from tests.test_chat import running
from tests.test_tools import use

APP = Path(__file__).resolve().parents[1] / "app"
OUR_API = {"authorization": f"Bearer {SECRET}"}
WEATHER = ("weather", {"place": "Paris"})
ANSWER_ID = "answer-0001"
QUESTION = {
    "messages": [{"role": "user", "content": "My private question"}],
    "timeZone": "Europe/Paris",
    "taskPass": "the-pass",
    "memory": NO_MEMORIES,
    "documents": {
        **{"userId": "a" * 24, "documentId": None, "mustSearch": False},
        **{"files": 0, "unfinished": None},
    },
}


def check(response: httpx.Response) -> dict[str, Any]:
    """Node.js refuses a record that does not follow the shared contract."""
    assert response.status_code == 200
    schema = json.loads((SCHEMAS / "answer-record.schema.json").read_text("utf-8"))
    report: dict[str, Any] = response.json()
    Draft202012Validator(schema).validate(report)
    return report


def ask(
    *answers: ChatAnswer, service: FakeWeather | None = None, **settings: Any
) -> tuple[str, dict[str, Any]]:
    """Asks a question, and gives the answer and its record."""
    ollama = fake_ollama(chat=Script(*answers), **settings)
    weather = Weather((service or FakeWeather(PARIS)).http)
    web = TestClient(build_app(ollama=ollama, toolbox=Toolbox([weather])))
    headers = {**OUR_API, "x-request-id": ANSWER_ID}
    text = web.post("/internal/chat", json=QUESTION, headers=headers).text
    return text, check(web.get(f"/internal/records/{ANSWER_ID}", headers=OUR_API))


def sent(what: str, result: str = "sent") -> dict[str, Any]:
    return {"to": "open-meteo", "what": what, "result": result, "count": 1}


def test_an_ordinary_answer_sends_nothing() -> None:
    _text, report = ask(says("Hello."))
    assert report == {
        **{"model": "test-model:4b", "modelCalls": 1, "tools": [], "documentIds": []},
        **{"sent": [], "refused": [], "isComplete": True},
    }


def test_the_weather_is_written_down_without_the_place() -> None:
    text, report = ask(wants(WEATHER), says("It rains."))
    assert "It rains." in text
    assert report["sent"] == [sent("place-name"), sent("coordinates")]
    assert (report["modelCalls"], report["tools"]) == (2, ["weather"])
    assert not any(word in json.dumps(report) for word in ("Paris", "48.85", "private"))


def test_data_that_arrived_nowhere_useful_still_left() -> None:
    _text, report = ask(wants(WEATHER), says("Sorry."), service=FakeWeather(status=500))
    assert report["sent"] == [sent("place-name")]


def test_without_a_connection_nothing_was_sent() -> None:
    class Offline(FakeWeather):
        def answer(self, request: httpx.Request) -> httpx.Response:
            raise httpx.ConnectError("no internet", request=request)

    _text, report = ask(wants(WEATHER), says("Sorry."), service=Offline())
    assert report["sent"] == [sent("place-name", "no-connection")]


def test_a_failed_answer_has_a_record_too() -> None:
    def breaks(_request: dict[str, Any]) -> httpx.Response:
        return httpx.Response(500)

    text, report = ask(wants(WEATHER), breaks)
    assert '"type":"failed"' in text
    assert report["sent"] == [sent("place-name"), sent("coordinates")]
    assert report["isComplete"]
    _text, report = ask(says("Hi"), running=False)
    assert (report["sent"], report["isComplete"]) == ([], True)


def test_a_cloud_model_under_a_local_name_is_noticed() -> None:
    far = piece("Hi", remote_host="https://ollama.com:443", remote_model="big")
    end = piece("", done=True, done_reason="stop")
    _text, report = ask(lambda _request: httpx.Response(200, content=far + end))
    assert report["sent"] == [
        {"to": "ollama-cloud", "what": "chat", "result": "sent", "count": 1}
    ]


def test_stop_in_the_middle_of_a_request_hides_nothing() -> None:
    async def wait(_request: httpx.Request) -> httpx.Response:
        await asyncio.Event().wait()
        raise AssertionError("never happens")

    weather = Weather(internet_client(10, httpx.MockTransport(wait)))
    ollama = fake_ollama(chat=wants(WEATHER))
    app = build_app(ollama=ollama, toolbox=Toolbox([weather]))
    headers = {**OUR_API, "x-request-id": ANSWER_ID}
    with running(app) as url, httpx.Client(timeout=10) as node:
        chat = f"{url}/internal/chat"
        with node.stream("POST", chat, json=QUESTION, headers=headers) as response:
            assert '"running"' in next(response.iter_lines())
        report = check(node.get(f"{url}/internal/records/{ANSWER_ID}", headers=headers))
    assert report["sent"] == [sent("place-name")]
    assert report["isComplete"]


def test_a_record_that_has_not_ended_says_so(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(record, "WAIT_SECONDS", 0.01)
    monkeypatch.setattr(record, "KEEP", 2)

    async def collect() -> None:
        records = Records()
        for name in ("old", "middle", "new"):
            records.open(name, "chat")
        assert await records.collect("old") is None  # Only the newest are kept.
        report = await records.collect("new")
        assert report and not report.is_complete

    asyncio.run(collect())


def test_only_node_can_read_a_record() -> None:
    web = TestClient(build_app())
    address = f"/internal/records/{ANSWER_ID}"
    assert web.get(address).status_code == 401
    assert web.get(address, headers=OUR_API).status_code == 404


# The door.


def never(_request: httpx.Request) -> httpx.Response:
    raise AssertionError("this must not get out")


def get(client: httpx.AsyncClient, address: str, **more: Any) -> tuple[Any, Record]:
    notes = Record("chat")

    async def work() -> Any:
        record.start(notes)
        method = more.pop("method", "GET")
        return await client.request(method, address, **more)

    return asyncio.run(work()), notes


def test_the_list_has_only_the_two_addresses_of_open_meteo() -> None:
    # Whoever adds an address must change this test too, and the receipt in the page.
    assert set(ALLOWED) == {
        "https://geocoding-api.open-meteo.com/v1/search",
        "https://api.open-meteo.com/v1/forecast",
    }


@pytest.mark.parametrize(
    ("address", "more"),
    [
        ("https://example.com/", {}),
        ("http://geocoding-api.open-meteo.com/v1/search?name=Paris", {}),
        ("https://geocoding-api.open-meteo.com:444/v1/search?name=Paris", {}),
        ("https://geocoding-api.open-meteo.com/v1/search/other", {}),
        ("https://geocoding-api.open-meteo.com.evil.example/v1/search", {}),
        ("https://me:secret@geocoding-api.open-meteo.com/v1/search", {}),
        (PLACES_URL, {"params": {"name": "Paris", "chat": "my secret"}}),
        (PLACES_URL, {"method": "POST", "content": "my secret"}),
        (PLACES_URL, {"content": "my secret"}),
        (PLACES_URL, {"headers": {"x-note": "my secret"}}),
        (PLACES_URL, {"headers": {"cookie": "my=secret"}}),
        ("http://localhost:11434/api/version", {}),
    ],
)
def test_the_door_refuses_everything_else(address: str, more: dict[str, Any]) -> None:
    notes = Record("chat")

    async def work() -> None:
        record.start(notes)
        client = internet_client(5, httpx.MockTransport(never))
        await client.request(**{"method": "GET", "url": address, **more})

    with pytest.raises(RefusedRequestError):
        asyncio.run(work())
    report = notes.report()
    assert report.sent == []
    assert [(one.what, one.reason) for one in report.refused] == [("request", "address")]


@pytest.mark.parametrize(
    "address", [PLACES_URL, "http://ollama:80/x", "https://ollama/x", "http://api/x"]
)
def test_a_local_client_cannot_reach_anything_else(address: str) -> None:
    client = local_client("http://ollama:11434", 5, httpx.MockTransport(never))
    with pytest.raises(RefusedRequestError):
        get(client, address)


@pytest.mark.parametrize("follow", [True, False])
def test_a_redirect_is_refused(follow: bool) -> None:
    asked: list[str] = []

    def answer(request: httpx.Request) -> httpx.Response:
        asked.append(request.url.host)
        return httpx.Response(302, headers={"location": "https://example.com/"})

    client = internet_client(5, httpx.MockTransport(answer))
    with pytest.raises(RefusedRequestError):
        get(client, PLACES_URL, params={"name": "Paris"}, follow_redirects=follow)
    assert asked == ["geocoding-api.open-meteo.com"]


def test_a_weather_service_cannot_give_us_a_cookie() -> None:
    def answer(request: httpx.Request) -> httpx.Response:
        assert "cookie" not in request.headers
        return httpx.Response(200, headers={"set-cookie": "id=1"}, json={})

    client = internet_client(5, httpx.MockTransport(answer))
    for address in (PLACES_URL, FORECAST_URL):
        _response, notes = get(client, address)
        assert len(notes.report().sent) == 1
    assert len(client.cookies) == 0


def test_the_weather_still_works_through_the_door() -> None:
    service = FakeWeather(PARIS)
    assert not use(Toolbox([Weather(service.http)]), "weather", place="Paris").has_failed
    assert len(service.requests) == 2


def test_no_other_file_opens_connections_itself() -> None:
    ways_out = re.compile(
        r"AsyncClient\(|httpx\.Client\(|HTTPTransport\(|"
        r"httpx\.(get|post|put|patch|delete|head|request|stream)\(|"
        r"\b(requests|urllib\.request|urllib3|aiohttp|http\.client|socket|ftplib|smtplib"
        r"|websockets)\b"
    )
    imports = re.compile(r"^\s*(?:import|from)\s+(\S+)", re.MULTILINE)
    found: set[str] = set()
    for file in APP.rglob("*.py"):
        code = file.read_text("utf-8")
        calls = "\n".join(line for line in code.splitlines() if "httpx." in line)
        if ways_out.search(calls) or any(
            ways_out.search(name) for name in imports.findall(code)
        ):
            found.add(file.relative_to(APP).as_posix())
    assert found == {"core/outgoing.py"}
