"""Turns words for a time, such as "tomorrow at 9" or "every Monday", into day and time.

The model only repeats the user's words, as with the days in `dates.py`. This code counts,
and it never guesses: what is not clearly one time becomes a question to the user.
"""

import re
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta

from app.tools.base import ToolError
from app.tools.dates import DAYS, SMALL_NUMBERS, as_number, find_day, one_of

EVERY_DAY = [1, 2, 3, 4, 5, 6, 7]

NUMBERS = SMALL_NUMBERS | {
    **{"eleven": 11, "twelve": 12, "fifteen": 15, "twenty": 20, "thirty": 30},
    **{"forty": 40, "forty-five": 45, "sixty": 60, "ninety": 90},
}
ASK_TIME = "Nothing was set: the time is not clear. Ask the user at what time."
ASK_HALF = (
    "Nothing was set: it is not clear whether this is in the morning or in the afternoon."
    " Ask the user which one they mean."
)
ASK_DAY = "Nothing was set: the day is not clear. Ask the user on which day."
ASK_MIDNIGHT = (
    "Nothing was set: midnight lies between two days. Ask the user which day they mean, "
    "and suggest a time such as 23:59 or 00:01."
)
ASK_LATER = "Nothing was set: this time is over already. Ask the user for another time."
ASK_REPEAT = (
    "Nothing was set: a reminder can repeat only daily, weekly or on chosen weekdays. "
    "Tell the user, and ask what they want."
)
ASK_WEEKDAY = "Nothing was set. Ask the user on which day of the week it should repeat."
LEFT_OUT = (
    'Nothing was set: the user also said "{}". Call this tool again and pass that on as '
    'the {}. Only if they meant something else with it, pass on the {} "{}".'
)
NOT_SAID = (
    "Nothing was set: the user has not said this time. Never choose one for them. Ask "
    "them at what time, in numbers."
)

WORD = r"[a-z]+(?:-[a-z]+)?|[0-9]{1,4}"
IN_A_WHILE = re.compile(
    r"\b(?:in|after) (?:(?P<half>half an) hour|"
    rf"(?P<count>{WORD})(?P<and_half> and a half)? ?"
    r"(?P<unit>minutes?|mins?|hours?|hrs?|h)(?P<more> and a half)?)\b"
)
HALF_OF_DAY = r"(?P<half>a\.?m\b\.?|p\.?m\b\.?)"
ON_THE_CLOCK = re.compile(
    r"\b(?:at )?(?P<hour>[0-9]{1,2})(?:[:.](?P<minute>[0-9]{2})|(?P<oclock> o'?clock))?"
    rf"(?!\d|[:.]\d| ?(?:st|nd|rd|th)\b) ?{HALF_OF_DAY}?"
)
IN_WORDS = re.compile(
    r"\b(?:at )?(?:(?P<part>half past|quarter past|quarter to) )?"
    rf"(?P<hour>{'|'.join(list(NUMBERS)[2:])}|[0-9]{{1,2}})(?: (?P<minute>fifteen|thirty|"
    rf"forty-five))?(?: o'?clock)?(?: {HALF_OF_DAY})?(?=\s|$)"
)
NAMED = {"noon": time(12), "midday": time(12)}
MORNING = re.compile(r"\bmorning\b")
AFTERNOON = re.compile(r"\b(afternoon|evening|tonight|night)\b")
NIGHT = re.compile(r"\b(evening|tonight|night)\b")
PART_OF_DAY = re.compile(
    r"\b(?:in the |at )?(?:morning|afternoon|evening|tonight|night)\b"
)
BARE_WHILE = re.compile(r"(?<!\S)(?:[0-9]{1,4}|[a-z]+) ?(?:minutes?|mins?|hours?|hrs?)\b")
HAS_PART = re.compile(
    r"\b(morning|afternoon|evening|tonight|night|noon|midday|midnight)\b|[0-9 ][ap]\.?m\b"
)
# "In the evening" and "every evening", but not "my evening class".
SAID_PART = re.compile(
    r"\b(?:in the|at|this|tomorrow|every|each|[a-z]+day) "
    r"(?=morning|afternoon|evening|night)([a-z]+)\b(?! [a-z]*(?:class|shift|course))"
)
DAY_WORD = re.compile(
    r"[a-z]+day\b|tomorrow|tonight|daily|week|every|each|[0-9]{4}-|\b[0-9]{1,2}(st|nd|rd|th)\b"
    r"|\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)|\bin \w+ days"
)
SAID_REPEAT = re.compile(
    r"\b(?:every|each) (?:day|week|weekend|morning|afternoon|evening|night|[a-z]+day)\b"
)
REPEAT = re.compile(r"\b(every|each|daily|weekly|weekdays?|weekends?|[a-z]+days)\b")
NOT_POSSIBLE = re.compile(
    r"\b(month|months|monthly|year|years|yearly|hour|hourly|minute|other|second|third|"
    r"fortnight|[0-9]+ (?:days|weeks)|(?:two|three|four) (?:days|weeks))\b"
)


@dataclass(frozen=True)
class When:
    day: date
    time: time
    weekdays: list[int]  # Empty means once.


def find_when(words: str, repeat: str, asked_at: datetime, said: str) -> When:
    """`asked_at` must be in the time zone of the person. `said` is what they wrote."""
    text = add_what_was_left_out(tidy(words), tidy(repeat), said)
    weekdays = find_weekdays(f"{text} {tidy(repeat)}")
    if match := IN_A_WHILE.search(text):
        if weekdays:
            raise ToolError(ASK_TIME)
        require_said(numbers_in(match[0]), said)
        # Counted on the world's clock, because summer time may begin in between.
        moment = (asked_at.astimezone(UTC) + duration(match)).astimezone(asked_at.tzinfo)
        if moment.second or moment.microsecond:
            moment += timedelta(minutes=1)
        return When(moment.date(), time(moment.hour, moment.minute), [])

    at, rest = find_time(text, said)
    if weekdays is not None:
        return repeating(at, weekdays, rest, asked_at)

    rest = PART_OF_DAY.sub(" ", rest.replace("tonight", "today"))
    rest = re.sub(r"\b(at|for)\b", " ", rest).strip()
    day = find_day(rest, asked_at.date()) if rest else asked_at.date()
    if day is None:
        raise ToolError(ASK_DAY)
    # At 9 in the evening, "at 9" cannot mean this morning. Ask, and do not guess.
    if (day, at) <= (asked_at.date(), asked_at.time().replace(tzinfo=None)):
        raise ToolError(ASK_LATER)
    return When(day, at, [])


def add_what_was_left_out(text: str, repeat: str, said: str) -> str:
    """The model often shortens "8 in the evening" to "8". That would be the morning.

    So this looks at what the person wrote around the same number. It is careful: an
    "evening class" in the title says nothing about the time.
    """
    if BARE_WHILE.search(text) and not IN_A_WHILE.search(text):
        bare = BARE_WHILE.search(text)
        if bare and (not said.isascii() or f"in {bare[0]}" in tidy(said)):
            return f"{text[: bare.start()]}in {text[bare.start() :]}"
        raise ToolError(ASK_TIME)
    if IN_A_WHILE.search(text):
        return text
    numbers = numbers_in(text)
    parts: set[str] = set()
    lines: list[str] = []
    for line in (tidy(line) for line in reversed(said.splitlines())):
        lines.append(line)
        parts |= {found[1] for found in SAID_PART.finditer(line)}
        if numbers & numbers_in(line):
            break
    else:
        return text
    around = " ".join(lines)
    if not repeat and not REPEAT.search(text) and (found := SAID_REPEAT.search(around)):
        raise ToolError(LEFT_OUT.format(found[0], "repeat", "repeat", "once"))
    if text and not DAY_WORD.search(f"{text} {repeat}") and "tomorrow" in around:
        raise ToolError(LEFT_OUT.format("tomorrow", "day", "day", "today"))
    if HAS_PART.search(text) or not parts:
        return text
    if len(parts) > 1:
        raise ToolError(ASK_HALF)
    return f"{text} {parts.pop()}"


def tidy(text: str) -> str:
    text = re.sub(r"[,;’]", lambda found: "'" if found[0] == "’" else " ", text.lower())
    return " ".join(text.split())


def duration(match: re.Match[str]) -> timedelta:
    if match["half"]:
        return timedelta(minutes=30)
    count = NUMBERS.get(match["count"]) or as_number(match["count"])
    if not count:
        raise ToolError(ASK_TIME)
    half = 0.5 if match["and_half"] or match["more"] else 0
    is_minutes = match["unit"].startswith("m")
    return timedelta(**{"minutes" if is_minutes else "hours": count + half})


def find_time(text: str, said: str) -> tuple[time, str]:
    """The time, and the text without it. What is left says the day."""
    if "midnight" in text:
        raise ToolError(ASK_MIDNIGHT)
    for name, at in NAMED.items():
        if re.search(rf"\b{name}\b", text):
            if not re.search(rf"\b({'|'.join(NAMED)}|12)\b", said.lower()):
                require_said({12}, said)
            return at, re.sub(rf"\b(at )?{name}\b", " ", text)

    # Dates have numbers too. Take them away first.
    without_dates = re.sub(
        r"[0-9]{4}-[0-9]{1,2}-[0-9]{1,2}"
        r"|\b[0-9]{1,2}(?:st|nd|rd|th)?(?: of)? (?=[a-z]{3,})"
        r"(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*(?: [0-9]{4})?"
        r"|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* "
        r"[0-9]{1,2}(?:st|nd|rd|th)?\b(?! ?[ap]\.?m)(?: [0-9]{4})?"
        r"|\bin (?:\w+) (?:days?|weeks?)\b",
        lambda found: "#" * len(found[0]),
        text,
    )
    found = [
        *ON_THE_CLOCK.finditer(without_dates),
        *(
            match
            for match in IN_WORDS.finditer(without_dates)
            if match["part"] or not match["hour"].isdigit()
        ),
    ]
    # "half past 9" is found twice. The longer one knows more.
    found.sort(key=lambda match: match.end() - match.start(), reverse=True)
    found = [
        match
        for index, match in enumerate(found)
        if all(
            match.end() <= other.start() or other.end() <= match.start()
            for other in found[:index]
        )
    ]
    if len(found) != 1:
        raise ToolError(ASK_TIME)
    [match] = found
    at = read_time(match, text)
    require_said({at.hour, at.hour % 12 or 12, *numbers_in(match["hour"])}, said)
    return at, f"{text[: match.start()]} {text[match.end() :]}"


def read_time(match: re.Match[str], text: str) -> time:
    parts = match.groupdict()
    hour = NUMBERS.get(parts["hour"]) or int(as_number(parts["hour"]) or 0)
    minute = NUMBERS.get(parts["minute"] or "") or int(parts["minute"] or 0)
    match parts.get("part"):
        case "half past":
            minute = 30
        case "quarter past":
            minute = 15
        case "quarter to":
            hour, minute = (hour - 1) or 12, 45
    if hour > 23 or minute > 59:
        raise ToolError(ASK_TIME)
    half = (parts["half"] or "").replace(".", "")
    if not half and AFTERNOON.search(text):
        half = "pm"
    if not half and MORNING.search(text):
        half = "am"
    if half:
        if hour == 0 or hour > 12:
            return time(hour, minute)  # "21:00 in the evening" is clear as it is.
        if hour == 12 and (half == "am" or (not parts["half"] and NIGHT.search(text))):
            raise ToolError(ASK_MIDNIGHT)
        if hour < 6 and not parts["half"] and NIGHT.search(text):
            raise ToolError(ASK_HALF)  # "2 at night" is not 14:00.
        return time(hour % 12 + (12 if half == "pm" else 0), minute)
    # Nobody says "at 5" for 5 in the morning without a word about it, or perhaps they
    # do. "05:00" is clear. So is "at 9": the card shows the time.
    if 1 <= hour <= 6 and not parts["hour"].startswith("0"):
        raise ToolError(ASK_HALF)
    return time(hour, minute)


def find_weekdays(text: str) -> list[int] | None:
    """None means that it does not repeat. An empty list means weekly, without a day."""
    if not REPEAT.search(text):
        return None
    if NOT_POSSIBLE.search(re.sub(r"\b(in|after) .*?(minutes?|hours?)\b", " ", text)):
        raise ToolError(ASK_REPEAT)
    names = re.findall(r"[a-z]+", text)
    days = {
        DAYS.index(day) + 1
        for name in names
        if (day := one_of(DAYS, name.removesuffix("s") if len(name) > 5 else name))
    }
    if re.search(r"\b(weekdays?|(every|each) work(ing )?day)\b", text):
        days |= {1, 2, 3, 4, 5}
    if re.search(r"\bweekends?\b", text):
        days |= {6, 7}
    if days:
        return sorted(days)
    if re.search(r"\bdaily\b|\b(every|each) (day|morning|afternoon|evening|night)", text):
        return EVERY_DAY
    if re.search(r"\bweekly\b|\b(every|each) week\b", text):
        return []
    raise ToolError(ASK_REPEAT)


def repeating(at: time, weekdays: list[int], rest: str, asked_at: datetime) -> When:
    today = asked_at.date()
    named = REPEAT.sub(" ", PART_OF_DAY.sub(" ", rest))
    named = re.sub(r"\b(day|week|at|in|from|starting|on|and)\b", " ", named)
    first = find_day(named, today) if named.strip() else None
    if not weekdays:
        # "Weekly from tomorrow" repeats on the weekday of tomorrow.
        if first is None:
            raise ToolError(ASK_WEEKDAY)
        weekdays = [first.isoweekday()]
    day = first if first and first > today else today
    now = asked_at.time().replace(tzinfo=None)
    while day.isoweekday() not in weekdays or (day, at) <= (today, now):
        day += timedelta(days=1)
    return When(day, at, weekdays)


def numbers_in(text: str) -> set[int]:
    digits = {int(number) for number in re.findall(r"[0-9]{1,4}", text)}
    words = re.findall(r"[a-z]+(?:-[a-z]+)?", text.lower())
    return digits | {NUMBERS[word] for word in words if word in NUMBERS}


def require_said(wanted: set[int], said: str) -> None:
    """Small models like to invent a time. Then the number is nowhere in the chat.

    Numbers written in words of another language cannot be checked, so this looks only at
    texts in plain English letters. The card shows every time anyway.
    """
    if said.isascii() and not wanted & numbers_in(said):
        raise ToolError(NOT_SAID)
