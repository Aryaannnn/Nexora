import logging
import re
import time
from uuid import uuid4

from starlette.datastructures import Headers, MutableHeaders
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.core.logging import request_id_var

logger = logging.getLogger("app.request")

_SAFE_ID = re.compile(r"[A-Za-z0-9-]{8,64}")


class RequestContextMiddleware:
    """Gives each request an ID and logs how it ended.

    Unlike the Node.js API, this service accepts an ID from its caller. Only our own
    services can reach it, and keeping their ID lets us follow one request through
    both logs. The pattern check stops odd text from entering the logs.

    This is a plain ASGI middleware. Starlette's simpler BaseHTTPMiddleware has known
    limits with context variables and streaming, and we will stream from milestone 3.
    """

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        received = Headers(scope=scope).get("x-request-id", "")
        request_id = received if _SAFE_ID.fullmatch(received) else str(uuid4())
        request_id_var.set(request_id)
        started_at = time.perf_counter()
        status_code = 500

        async def send_with_id(message: Message) -> None:
            nonlocal status_code
            if message["type"] == "http.response.start":
                status_code = message["status"]
                MutableHeaders(scope=message)["x-request-id"] = request_id
            await send(message)

        try:
            await self.app(scope, receive, send_with_id)
        finally:
            fields = {
                "method": scope["method"],
                "path": scope["path"],
                "statusCode": status_code,
                "durationMs": round((time.perf_counter() - started_at) * 1000),
            }
            # Docker asks for /health every few seconds. Those lines would bury the rest.
            is_routine = scope["path"].startswith("/health") and status_code < 400
            level = logging.DEBUG if is_routine else logging.INFO
            logger.log(level, "request finished", extra={"fields": fields})
