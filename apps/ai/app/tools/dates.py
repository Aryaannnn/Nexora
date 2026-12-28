"""Turns words for a day, such as "tomorrow", into a date.

Small models count days badly, so the model only repeats the words and this code does
the counting. `today` must be the date where the person is, not where the server is.
"""

import re
from datetime import date, timedelta

DAYS = ("monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday")
MONTHS = (
    *("january", "february", "march", "april", "may", "june", "july"),
    *("august", "september", "october", "november", "december"),
)
NEAR = {
    **{"yesterday": -1, "today": 0, "tonight": 0, "tomorrow": 1},
    **{"day after tomorrow": 2, "overmorrow": 2},
}
SMALL_NUMBERS = {
    **{"a": 1, "an": 1, "one": 1, "two": 2, "three": 3, "four": 4, "five": 5},
    **{"six": 6, "seven": 7, "eight": 8, "nine": 9, "ten": 10},
}
# Words around a day that do not change which day it is.
FILLER = re.compile(
    r"\b(on|by|due|before|until|the|of|this|coming|morning|afternoon|evening|night)\b|,"
)


def find_day(text: str, today: date) -> date | None:
    """Returns None if the text is not clearly one day. It never guesses."""
    words = " ".join(FILLER.sub(" ", text.lower()).split())
    if words in NEAR:
        return today + timedelta(days=NEAR[words])
    if day := one_of(DAYS, words.removeprefix("next ")):
        weekday = DAYS.index(day)
        if words.startswith("next "):  # That day in the week after this one.
            return today + timedelta(days=7 - today.weekday() + weekday)
        return today + timedelta(days=(weekday - today.weekday()) % 7)
    if match := re.fullmatch(r"in (\w+) (day|week)s?", words):
        number = SMALL_NUMBERS.get(match[1]) or as_number(match[1])
        if number is not None and number <= 1000:
            return today + timedelta(days=number * (7 if match[2] == "week" else 1))
        return None
    return find_date(words, today)


def find_date(words: str, today: date) -> date | None:
    """Understands 2026-12-31, 31 December, Dec 31st and 31 December 2026."""
    if match := re.fullmatch(r"([0-9]{4})-([0-9]{1,2})-([0-9]{1,2})", words):
        return real_date(int(match[1]), int(match[2]), int(match[3]))

    day_first = r"(?P<day>[0-9]{1,2})(?:st|nd|rd|th)? (?P<month>[a-z]+)"
    month_first = r"(?P<month>[a-z]+) (?P<day>[0-9]{1,2})(?:st|nd|rd|th)?"
    for order in (day_first, month_first):
        match = re.fullmatch(order + r"(?: (?P<year>[0-9]{4}))?", words)
        month = one_of(MONTHS, match["month"]) if match else None
        if not match or not month:
            continue
        number, day = MONTHS.index(month) + 1, int(match["day"])
        if match["year"]:
            return real_date(int(match["year"]), number, day)
        # Without a year, people mean the next time that this date comes.
        years = range(today.year, today.year + 9)  # 29 February can be 8 years away.
        dates = (real_date(year, number, day) for year in years)
        return next((found for found in dates if found and found >= today), None)
    return None


def one_of(names: tuple[str, ...], word: str) -> str | None:
    """Also accepts a short form of at least three letters, such as "fri" or "sept"."""
    return next(
        (name for name in names if len(word) >= 3 and name.startswith(word)), None
    )


def as_number(word: str) -> int | None:
    return int(word) if re.fullmatch(r"[0-9]{1,4}", word) else None


def real_date(year: int, month: int, day: int) -> date | None:
    try:
        return date(year, month, day)
    except ValueError:
        return None
