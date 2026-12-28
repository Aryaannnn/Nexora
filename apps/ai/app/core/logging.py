import json
import logging
from contextvars import ContextVar
from datetime import UTC, datetime

# Holds the ID of the request being handled. Each request runs in its own context,
# so requests handled at the same time do not see each other's value.
request_id_var: ContextVar[str | None] = ContextVar("request_id", default=None)


class JsonFormatter(logging.Formatter):
    """Writes one JSON object per line, like the Node.js API does."""

    def format(self, record: logging.LogRecord) -> str:
        entry: dict[str, object] = {
            "time": datetime.fromtimestamp(record.created, UTC).isoformat(),
            "level": record.levelname.lower(),
            "service": "ai",
            "msg": record.getMessage(),
        }
        if request_id := request_id_var.get():
            entry["requestId"] = request_id
        # Extra fields are passed as logger.info("...", extra={"fields": {...}}).
        entry.update(getattr(record, "fields", {}))
        if record.exc_info:
            entry["error"] = self.formatException(record.exc_info)
        return json.dumps(entry, default=str)


def configure_logging(level: str) -> None:
    handler = logging.StreamHandler()
    handler.setFormatter(JsonFormatter())
    logger = logging.getLogger("app")
    logger.handlers = [handler]
    logger.setLevel(level.upper())
    logger.propagate = False
