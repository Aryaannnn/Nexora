from collections.abc import Callable
from datetime import UTC, datetime

from app.tools.base import Arguments, Tool, ToolContext


class CurrentTimeArguments(Arguments):
    """Nothing: the time zone comes from the browser, not from the model."""


def now_in_utc() -> datetime:
    return datetime.now(UTC)


class CurrentTime(Tool[CurrentTimeArguments]):
    name = "current_time"
    description = (
        "Gives today's date, the weekday and the time where the user is. "
        "Use it for every question that depends on today's date or the time now."
    )
    arguments = CurrentTimeArguments

    def __init__(self, now: Callable[[], datetime] = now_in_utc) -> None:
        self._now = now

    def describe(self, arguments: CurrentTimeArguments) -> str:
        return ""

    async def run(
        self, arguments: CurrentTimeArguments, context: ToolContext
    ) -> dict[str, object]:
        now = self._now().astimezone(context.time_zone)
        return {
            "date": now.date().isoformat(),
            "weekday": f"{now:%A}",
            "time": f"{now:%H:%M}",
            "time_zone": str(context.time_zone),
            "utc_offset": f"{now:%:z}",
        }
