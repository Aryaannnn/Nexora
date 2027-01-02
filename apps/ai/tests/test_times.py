from datetime import date, datetime, time
from zoneinfo import ZoneInfo

import pytest

from app.tools.base import ToolError
from app.tools.times import EVERY_DAY, When, find_when

INDIA = ZoneInfo("Asia/Kolkata")
BERLIN = ZoneInfo("Europe/Berlin")
# A Monday, in the afternoon.
MONDAY = datetime(2026, 12, 28, 14, 20, 30, tzinfo=INDIA)
TODAY, TOMORROW = date(2026, 12, 28), date(2026, 12, 29)


def find(words: str, repeat: str = "", said: str | None = None) -> When:
    return find_when(words, repeat, MONDAY, f"{words} {repeat}" if said is None else said)


@pytest.mark.parametrize(
    ("words", "day", "at"),
    [
        ("tomorrow at 9", TOMORROW, time(9)),
        ("tomorrow 9", TOMORROW, time(9)),
        ("tomorrow nine o'clock", TOMORROW, time(9)),
        ("at 9 am tomorrow", TOMORROW, time(9)),
        ("tomorrow 9:30pm", TOMORROW, time(21, 30)),
        ("tomorrow 9.30 p.m.", TOMORROW, time(21, 30)),
        ("tomorrow morning at 6", TOMORROW, time(6)),
        ("tomorrow at 6 in the evening", TOMORROW, time(18)),
        ("tomorrow 05:00", TOMORROW, time(5)),
        ("tomorrow 00:00", TOMORROW, time(0)),
        ("tomorrow at noon", TOMORROW, time(12)),
        ("tomorrow at 12 in the afternoon", TOMORROW, time(12)),
        ("tomorrow half past 8", TOMORROW, time(8, 30)),
        ("tomorrow quarter to ten", TOMORROW, time(9, 45)),
        ("tomorrow nine thirty", TOMORROW, time(9, 30)),
        ("tonight at 8", TODAY, time(20)),
        ("18:30", TODAY, time(18, 30)),
        ("today at 5 pm", TODAY, time(17)),
        ("Friday at 10", date(2027, 1, 1), time(10)),
        ("in 3 days at 9", date(2026, 12, 31), time(9)),
        ("31 December at 23:59", date(2026, 12, 31), time(23, 59)),
        ("3rd of May 8 am", date(2027, 5, 3), time(8)),
        ("2027-01-05 11:00", date(2027, 1, 5), time(11)),
        ("May 3 at 11", date(2027, 5, 3), time(11)),
    ],
)
def test_understands_a_day_and_a_time(words: str, day: date, at: time) -> None:
    assert find(words) == When(day, at, [])


@pytest.mark.parametrize(
    ("words", "day", "at"),
    [
        # 14:20:30 and 20 minutes: never earlier than asked for.
        ("in 20 minutes", TODAY, time(14, 41)),
        ("in an hour", TODAY, time(15, 21)),
        ("in half an hour", TODAY, time(14, 51)),
        ("in one and a half hours", TODAY, time(15, 51)),
        ("today in 2 hours", TODAY, time(16, 21)),
        ("in 10 hours", TOMORROW, time(0, 21)),
    ],
)
def test_counts_from_now_also_over_midnight(words: str, day: date, at: time) -> None:
    assert find(words) == When(day, at, [])


def test_an_hour_is_an_hour_when_summer_time_begins() -> None:
    before = datetime(2027, 3, 28, 1, 30, tzinfo=BERLIN)
    found = find_when("in an hour", "", before, "in an hour")
    assert found == When(date(2027, 3, 28), time(3, 30), [])


@pytest.mark.parametrize(
    ("words", "repeat", "day", "weekdays"),
    [
        ("9", "every day", TOMORROW, EVERY_DAY),  # Today it is too late.
        ("at 18:00", "daily", TODAY, EVERY_DAY),
        ("every evening at 8", "", TODAY, EVERY_DAY),
        ("tomorrow at 9", "every day", TOMORROW, EVERY_DAY),
        ("at 9", "every Monday and Thursday", date(2026, 12, 31), [1, 4]),
        ("9", "Mondays", date(2027, 1, 4), [1]),
        ("15:00", "every Monday", TODAY, [1]),
        ("9", "weekdays", TOMORROW, [1, 2, 3, 4, 5]),
        ("9", "every weekend", date(2027, 1, 2), [6, 7]),
        ("Friday at 9", "weekly", date(2027, 1, 1), [5]),
        ("tomorrow at 9", "every week", TOMORROW, [2]),
    ],
)
def test_understands_repeating(
    words: str, repeat: str, day: date, weekdays: list[int]
) -> None:
    found = find(words, repeat)
    assert (found.day, found.weekdays) == (day, weekdays)


@pytest.mark.parametrize(
    ("words", "repeat", "question"),
    [
        ("", "", "at what time"),
        ("tomorrow", "", "at what time"),
        ("tomorrow morning", "", "at what time"),
        ("later", "", "at what time"),
        ("tomorrow between 9 and 10", "", "at what time"),
        ("tomorrow at 25:00", "", "at what time"),
        ("tomorrow at 5", "", "morning or in the afternoon"),
        ("tomorrow 4:30", "", "morning or in the afternoon"),
        ("2 at night", "", "morning or in the afternoon"),
        ("tomorrow at midnight", "", "which day"),
        ("tomorrow 12 am", "", "which day"),
        ("tonight at 12", "", "which day"),
        ("some day at 9", "", "on which day"),
        ("at 9", "", "another time"),  # 9:00 is over today.
        ("yesterday at 9", "", "another time"),
        ("9", "weekly", "day of the week"),
        ("9", "every month", "daily, weekly or on chosen weekdays"),
        ("9", "every second day", "daily, weekly or on chosen weekdays"),
        ("9", "every 2 weeks", "daily, weekly or on chosen weekdays"),
        ("in 10 minutes", "every day", "at what time"),
    ],
)
def test_asks_when_something_is_not_clear(words: str, repeat: str, question: str) -> None:
    with pytest.raises(ToolError, match=question) as error:
        find(words, repeat)
    assert str(error.value).startswith("Nothing was set")


PIZZA = "Can you remind me in 20 minutes to take out the pizza?"


@pytest.mark.parametrize(
    ("words", "repeat", "said", "at"),
    [
        # The model shortens what the person wrote. These are from a real test.
        ("every day 8", "", "Remind me every day at 8 in the evening", time(20)),
        ("8", "every day", "remind me every evening at 8", time(20)),
        ("tomorrow 5", "", "remind me tomorrow at 5\nin the afternoon", time(17)),
        ("tomorrow 5", "", "call mum tomorrow morning at 5", time(5)),
        ("20 minutes", "", PIZZA, time(14, 41)),
        # These words say nothing about the time.
        ("tomorrow 9", "", "tomorrow at 9: prepare the evening class", time(9)),
        ("tomorrow 9", "", "Call Bo in the evening at 7\nmum tomorrow at 9", time(9)),
        ("tomorrow 9", "once", "tomorrow at 9: plan what I do every day", time(9)),
    ],
)
def test_adds_what_the_model_left_out(
    words: str, repeat: str, said: str, at: time
) -> None:
    assert find(words, repeat, said).time == at


@pytest.mark.parametrize(
    ("words", "said", "question"),
    [
        ("18:00", "remind me tomorrow at 18:00", 'also said "tomorrow"'),
        ("tomorrow 9", "every day at 9, from tomorrow", 'also said "every day"'),
        ("20 minutes", "I run for 20 minutes", "at what time"),
        ("tomorrow 9", "at 9 in the morning or in the evening", "which one"),
    ],
)
def test_does_not_lose_words_silently(words: str, said: str, question: str) -> None:
    with pytest.raises(ToolError, match=question):
        find(words, said=said)


@pytest.mark.parametrize("words", ["tomorrow at 9", "in 20 minutes", "tomorrow at noon"])
def test_refuses_a_time_that_the_model_made_up(words: str) -> None:
    with pytest.raises(ToolError, match="has not said this time"):
        find(words, said="remind me to call mum tomorrow")


@pytest.mark.parametrize(
    ("words", "said"),
    [
        ("tomorrow at 21:00", "remind me tomorrow at 9 pm"),
        ("tomorrow at 9 pm", "remind me tomorrow at 21:00"),
        ("tomorrow at 9", "remind me tomorrow at nine"),
        ("tomorrow at 9", "कल सुबह नौ बजे याद दिलाना"),
    ],
)
def test_accepts_the_same_time_in_other_words(words: str, said: str) -> None:
    assert find(words, said=said).time.hour in (9, 21)
