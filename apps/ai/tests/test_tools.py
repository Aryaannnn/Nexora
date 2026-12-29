import asyncio
import json
import time
from datetime import UTC, datetime
from typing import Any
from zoneinfo import ZoneInfo

import httpx2 as httpx
import pytest

from app.core.outgoing import internet_client
from app.tools.base import ToolContext
from app.tools.calculate import Calculate
from app.tools.current_time import CurrentTime
from app.tools.toolbox import Toolbox, ToolResult, WrongCallError
from app.tools.weather import Weather
from tests.helpers import PARIS, PARIS_IN_TEXAS, PASS, FakeWeather

CONTEXT = ToolContext(
    time_zone=ZoneInfo("Asia/Kolkata"), asked_at=datetime.now(UTC), task_pass=PASS
)


def use(toolbox: Toolbox, name: str, **arguments: object) -> ToolResult:
    return asyncio.run(toolbox.run(toolbox.check(name, arguments), CONTEXT))


def calculate(expression: str) -> ToolResult:
    return use(Toolbox([Calculate()]), "calculate", expression=expression)


@pytest.mark.parametrize(
    ("expression", "result"),
    [
        ("18 * 24", "432"),
        ("2 + 3 * (4 - 1)", "11"),
        ("0.1 + 0.2", "0.3"),
        ("80 * 15 / 100", "12"),
        ("-7 // 2", "-4"),
        ("17 % 5", "2"),
        ("2 ** 100", "1267650600228229401496703205376"),
        ("9 ^ 0.5", "3"),
        ("1,250,000 ÷ 4 × 2 − 1", "624999"),
        ("10 / 3", "3.33333333333"),
    ],
)
def test_calculates(expression: str, result: str) -> None:
    outcome = calculate(expression)
    assert not outcome.has_failed
    assert json.loads(outcome.text)["result"] == result


@pytest.mark.parametrize(
    "expression",
    [
        "__import__('os').system('dir')",
        "open('.env').read()",
        "abs(1)",
        "x + 1",
        "'a' * 9",
        "[1] * 9",
        "1 if 1 else 2",
        "1 < 2",
        "(1)(2)",
        "()",
        "1 +",
        "",
        "   ",
        "1e999",
        "~1",
        "1\n2",
        "(" * 150,
        "1" * 201,
        "lambda: 1",
    ],
)
def test_refuses_anything_but_basic_maths(expression: str) -> None:
    with pytest.raises(WrongCallError):
        Toolbox([Calculate()]).check("calculate", {"expression": expression})


@pytest.mark.parametrize(
    "expression",
    [
        "9 ** 9 ** 9",
        "9 ** 999999999",
        "10 ** 300 * 10 ** 300",
        "((9 ** 300) ** 300) ** 300",
        "9.5 ** 99999",
        "2 ** 1000 * 1.5 * 2 ** 900",
        "1 / 0",
        "0 ** -1",
        "(-8) ** 0.5",
    ],
)
def test_huge_or_impossible_results_fail_at_once(expression: str) -> None:
    started_at = time.perf_counter()
    assert calculate(expression).has_failed
    assert time.perf_counter() - started_at < 1


def test_gives_the_date_in_the_time_zone_of_the_person() -> None:
    late_in_london = datetime(2026, 12, 28, 20, 45, tzinfo=UTC)
    outcome = use(Toolbox([CurrentTime(lambda: late_in_london)]), "current_time")
    assert json.loads(outcome.text) == {
        "date": "2026-12-29",
        "weekday": "Tuesday",
        "time": "02:15",
        "time_zone": "Asia/Kolkata",
        "utc_offset": "+05:30",
    }


def weather(service: FakeWeather, place: str) -> ToolResult:
    return use(Toolbox([Weather(service.http)]), "weather", place=place)


def test_gives_the_weather_and_sends_only_the_place() -> None:
    service = FakeWeather(PARIS, PARIS_IN_TEXAS)
    result = json.loads(weather(service, "Paris").text)
    assert result["place"] == "Paris, Île-de-France Region, France"
    assert result["now"]["weather"] == "light rain"
    assert result["now"]["temperature"] == 11.5
    assert result["days"] == [
        "today, Monday 2026-12-28: light rain, 7.1 to 12.3 °C, rain chance 80%",
        "tomorrow, Tuesday 2026-12-29: unknown, 5.0 to 9.9 °C, rain chance 10%",
    ]
    search, forecast = service.requests
    assert dict(search.url.params) == {"name": "Paris", "count": "10"}
    assert set(forecast.url.params) == {
        *("latitude", "longitude", "current", "daily", "forecast_days", "timezone"),
    }
    assert [request.content for request in service.requests] == [b"", b""]


@pytest.mark.parametrize("region", ["Texas", "USA", "united states", "US"])
def test_finds_the_right_one_of_two_places(region: str) -> None:
    result = weather(FakeWeather(PARIS, PARIS_IN_TEXAS), f"Paris, {region}")
    assert json.loads(result.text)["place"] == "Paris, Texas, United States"


def test_says_which_places_exist() -> None:
    result = weather(FakeWeather(PARIS), "Paris, Italy")
    assert result.has_failed
    assert "France" in result.text


def test_an_unknown_place() -> None:
    result = weather(FakeWeather(), "Nowhereville")
    assert result.has_failed
    assert "no place called Nowhereville" in result.text


@pytest.mark.parametrize("place", ["München", "Saint-Denis", "नई दिल्ली", "St. John's"])
def test_accepts_names_in_every_script(place: str) -> None:
    Toolbox([Weather(FakeWeather().http)]).check("weather", {"place": place})


@pytest.mark.parametrize(
    "place",
    [
        "",
        "https://example.com/?q=secret",
        "ada@example.com",
        "My code is 4821",
        "I told Nexora that my boss lives in Paris",
        "x" * 61,
    ],
)
def test_only_a_short_name_may_leave_the_computer(place: str) -> None:
    service = FakeWeather(PARIS)
    with pytest.raises(WrongCallError):
        weather(service, place)
    assert service.requests == []


def broken(_request: httpx.Request) -> httpx.Response:
    raise httpx.ConnectError("no internet")


@pytest.mark.parametrize(
    "answer",
    [
        broken,
        lambda _request: httpx.Response(500),
        lambda _request: httpx.Response(302, headers={"location": "http://ollama"}),
        lambda _request: httpx.Response(200, content=b"<html>"),
        lambda _request: httpx.Response(200, json={"results": [{"name": "Paris"}]}),
    ],
    ids=["offline", "error", "sent-elsewhere", "no-json", "wrong-shape"],
)
def test_a_broken_weather_service(answer: Any) -> None:
    http = internet_client(10, httpx.MockTransport(answer))
    result = use(Toolbox([Weather(http)]), "weather", place="Paris")
    assert result == ToolResult("The weather service cannot be reached now.", True)


def test_a_slow_tool_is_ended(monkeypatch: pytest.MonkeyPatch) -> None:
    async def wait(_request: httpx.Request) -> httpx.Response:
        await asyncio.Event().wait()
        raise AssertionError("never happens")

    monkeypatch.setattr(Weather, "max_seconds", 0.05)
    http = internet_client(10, httpx.MockTransport(wait))
    result = use(Toolbox([Weather(http)]), "weather", place="Paris")
    assert result == ToolResult("The tool took too long.", has_failed=True)


def test_a_long_result_is_cut() -> None:
    long_name = {**PARIS_IN_TEXAS, "name": "P" * 50, "admin1": "x" * 5000}
    result = weather(FakeWeather(long_name), "Paris, Italy")
    assert len(result.text) <= 2000


@pytest.mark.parametrize(
    ("name", "arguments"),
    [
        ("delete_files", {}),
        ("calculate", {}),
        ("calculate", None),
        ("calculate", "1 + 1"),
        ("calculate", {"expression": 5}),
        ("calculate", {"expression": "1", "also": "this"}),
        ("current_time", {"time_zone": "UTC"}),
        ("weather", {"place": ["Paris"]}),
    ],
)
def test_wrong_calls_are_refused(name: str, arguments: object) -> None:
    tools = Toolbox([Calculate(), CurrentTime(), Weather(FakeWeather().http)])
    with pytest.raises(WrongCallError):
        tools.check(name, arguments)
