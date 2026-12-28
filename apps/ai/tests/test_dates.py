from datetime import date

import pytest

from app.tools.dates import find_day

MONDAY = date(2026, 12, 28)
FRIDAY = date(2027, 1, 1)


@pytest.mark.parametrize(
    ("words", "day"),
    [
        ("today", "2026-12-28"),
        ("Tonight", "2026-12-28"),
        ("tomorrow", "2026-12-29"),
        ("tomorrow morning", "2026-12-29"),
        ("the day after tomorrow", "2026-12-30"),
        ("yesterday", "2026-12-27"),
        ("Friday", "2027-01-01"),
        ("on fri", "2027-01-01"),
        ("this Friday", "2027-01-01"),
        ("next Friday", "2027-01-08"),
        ("Monday", "2026-12-28"),
        ("next Monday", "2027-01-04"),
        ("Sunday", "2027-01-03"),
        ("in 3 days", "2026-12-31"),
        ("in two weeks", "2027-01-11"),
        ("in a week", "2027-01-04"),
        ("2027-02-03", "2027-02-03"),
        ("31 December", "2026-12-31"),
        ("the 31st of December", "2026-12-31"),
        ("Dec 31st, 2026", "2026-12-31"),
        ("January 5", "2027-01-05"),
        ("29 February", "2028-02-29"),
    ],
)
def test_understands_days(words: str, day: str) -> None:
    assert find_day(words, MONDAY) == date.fromisoformat(day)


@pytest.mark.parametrize(
    "words",
    [
        *("", "soon", "next week", "next month", "the weekend", "Friday or Saturday"),
        *("30 February", "2026-13-01", "5", "05/06", "mo", "in 99999 days"),
        *("in many days", "9999-99-99", "²-1-1", "next", "in ² days"),
    ],
)
def test_never_guesses(words: str) -> None:
    assert find_day(words, MONDAY) is None


def test_friday_said_on_a_friday_is_today() -> None:
    assert find_day("Friday", FRIDAY) == FRIDAY
    assert find_day("next Friday", FRIDAY) == date(2027, 1, 8)


def test_crosses_months_and_years() -> None:
    assert find_day("tomorrow", date(2026, 12, 31)) == date(2027, 1, 1)
    assert find_day("tomorrow", date(2028, 2, 28)) == date(2028, 2, 29)
