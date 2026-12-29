"""What happened while one answer was written. The receipt is made from it.

Our code writes it down at the moment when something happens. The model never sees it and
cannot change it. It holds names of tools, IDs and counts, never what people wrote.
"""

import asyncio
from collections import Counter, OrderedDict
from collections.abc import Iterable
from contextvars import ContextVar
from typing import Any, Literal

from app.contracts import AnswerRecord, RefusedStep, SentData

Service = Literal["open-meteo", "ollama-cloud"]
DataKind = Literal["place-name", "coordinates", "chat"]
Reason = Literal["after-reading", "address"]

KEEP = 100  # Node.js collects a record right after its answer, so older ones can go.
WAIT_SECONDS = 3  # After "Stop", the work needs a moment to end.


class Record:
    def __init__(self, model: str) -> None:
        self._model = model
        self._tools: list[Any] = []
        self._documents: dict[str, None] = {}
        self._sent: Counter[tuple[Service, DataKind]] = Counter()
        self._not_sent: Counter[tuple[Service, DataKind]] = Counter()
        self._refused: Counter[tuple[str, Reason]] = Counter()
        self.model_calls = 0
        self.ended = asyncio.Event()

    def used(self, tool: str) -> None:
        self._tools.append(tool)

    def has_read(self, documents: Iterable[str]) -> None:
        self._documents.update(dict.fromkeys(documents))

    def sending(self, to: Service, what: DataKind) -> None:
        """Called before the data goes, so a stop in the middle cannot hide it."""
        self._sent[to, what] += 1

    def had_no_connection(self, to: Service, what: DataKind) -> None:
        """The connection never opened, so the data is still here."""
        self._sent[to, what] -= 1
        self._not_sent[to, what] += 1

    def refused(self, what: str, reason: Reason) -> None:
        self._refused[what, reason] += 1

    def report(self) -> AnswerRecord:
        sent = [
            SentData.model_validate(
                {"to": to, "what": what, "result": result, "count": count}
            )
            for result, counter in (
                ("sent", self._sent),
                ("no-connection", self._not_sent),
            )
            for (to, what), count in counter.items()
            if count > 0
        ]
        refused = [
            RefusedStep.model_validate({"what": what, "reason": reason, "count": count})
            for (what, reason), count in self._refused.items()
        ]
        return AnswerRecord.model_validate(
            {
                "model": self._model,
                "modelCalls": self.model_calls,
                "tools": self._tools,
                "documentIds": list(self._documents),
                "sent": sent,
                "refused": refused,
                "isComplete": self.ended.is_set(),
            }
        )


# Each answer runs in its own context, so two answers never write in the same record.
_current: ContextVar[Record | None] = ContextVar("record", default=None)


def start(record: Record) -> None:
    _current.set(record)


def now() -> Record:
    """The record of this answer. Other work, such as a health check, has none, so what
    it writes goes nowhere.
    """
    return _current.get() or Record("none")


class Records:
    """The newest records, in memory only. Node.js saves what it needs."""

    def __init__(self) -> None:
        self._records: OrderedDict[str, Record] = OrderedDict()

    def open(self, request_id: str, model: str) -> Record:
        record = self._records[request_id] = Record(model)
        while len(self._records) > KEEP:
            self._records.popitem(last=False)
        return record

    async def collect(self, request_id: str) -> AnswerRecord | None:
        """Waits a moment for the end. After that, the record says it is incomplete."""
        record = self._records.get(request_id)
        if not record:
            return None
        try:
            async with asyncio.timeout(WAIT_SECONDS):
                await record.ended.wait()
        except TimeoutError:
            pass
        return record.report()
