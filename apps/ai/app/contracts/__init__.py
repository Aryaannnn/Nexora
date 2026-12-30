"""Data shapes shared with the Node.js API, generated from packages/contracts."""

from app.contracts.generated.answer_record import AnswerRecord, RefusedStep, SentData
from app.contracts.generated.api_error import ApiError
from app.contracts.generated.chat_event import (
    ChatDone,
    ChatEmail,
    ChatFailed,
    ChatPlan,
    ChatSearch,
    ChatSource,
    ChatStep,
    ChatText,
    ChatTool,
)
from app.contracts.generated.chat_request import (
    ChatDocuments,
    ChatMemory,
    ChatRequest,
    ChatTurn,
)
from app.contracts.generated.document_text import DocumentPage, DocumentText
from app.contracts.generated.embed_memories import EmbedMemories
from app.contracts.generated.found_pieces import FoundPiece, FoundPieces
from app.contracts.generated.health_report import DependencyCheck, HealthReport
from app.contracts.generated.heard_speech import HeardSpeech
from app.contracts.generated.memory_embeddings import MemoryEmbeddings
from app.contracts.generated.prepare_document import PrepareDocument
from app.contracts.generated.read_aloud import ReadAloud, SpokenSentence
from app.contracts.generated.read_document import ReadDocument
from app.contracts.generated.read_result import ReadResult
from app.contracts.generated.search_documents import SearchDocuments
from app.contracts.generated.search_progress import PreparingDocument, SearchProgress
from app.contracts.generated.tool_add_task import ToolAddTask
from app.contracts.generated.tool_complete_task import ToolCompleteTask
from app.contracts.generated.tool_list_tasks import ToolListTasks
from app.contracts.generated.tool_memory_outcome import ToolMemoryOutcome
from app.contracts.generated.tool_suggest_memory import ToolSuggestMemory
from app.contracts.generated.tool_tasks import ToolTasks
from app.contracts.generated.voice_event import VoiceDone, VoiceFailed, VoiceSound

__all__ = [
    "AnswerRecord",
    "ApiError",
    "ChatDocuments",
    "ChatDone",
    "ChatEmail",
    "ChatFailed",
    "ChatMemory",
    "ChatPlan",
    "ChatRequest",
    "ChatSearch",
    "ChatSource",
    "ChatStep",
    "ChatText",
    "ChatTool",
    "ChatTurn",
    "DependencyCheck",
    "DocumentPage",
    "DocumentText",
    "EmbedMemories",
    "FoundPiece",
    "FoundPieces",
    "HealthReport",
    "HeardSpeech",
    "MemoryEmbeddings",
    "PrepareDocument",
    "PreparingDocument",
    "ReadAloud",
    "ReadDocument",
    "ReadResult",
    "RefusedStep",
    "SearchDocuments",
    "SearchProgress",
    "SentData",
    "SpokenSentence",
    "ToolAddTask",
    "ToolCompleteTask",
    "ToolListTasks",
    "ToolMemoryOutcome",
    "ToolSuggestMemory",
    "ToolTasks",
    "VoiceDone",
    "VoiceFailed",
    "VoiceSound",
]
