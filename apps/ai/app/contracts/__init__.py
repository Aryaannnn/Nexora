"""Data shapes shared with the Node.js API, generated from packages/contracts."""

from app.contracts.generated.api_error import ApiError
from app.contracts.generated.chat_reply import ChatReply
from app.contracts.generated.chat_request import ChatRequest, ChatTurn
from app.contracts.generated.health_report import DependencyCheck, HealthReport

__all__ = [
    "ApiError",
    "ChatReply",
    "ChatRequest",
    "ChatTurn",
    "DependencyCheck",
    "HealthReport",
]
