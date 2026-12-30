"""How the model is told that somebody speaks to it and hears the answers.

Our chat model can go on from what it has read already, but only if nothing before the new
message has changed. Otherwise it reads its long instructions again, for 40 to 50 seconds.
So these texts never change, and each spoken message keeps its hint for ever.
"""

from collections.abc import Sequence

from app.contracts import ChatTurn
from app.core.ollama import OllamaMessage

# A chat that begins in voice mode begins with these two. The model can read the first one
# before the person has said a word.
OPENING: tuple[OllamaMessage, ...] = (
    {
        "role": "user",
        "content": "[This is a spoken conversation. The user speaks to you and hears "
        "your answers.]",
    },
    {"role": "assistant", "content": "I am listening."},
)
HINT = (
    "\n\n[Spoken. Answer in one or two short sentences, without lists or tables, unless "
    "the user asks for more. Use a tool when one is needed.]"
)


def opening_of(chat: Sequence[ChatTurn]) -> list[OllamaMessage]:
    return list(OPENING) if chat[0].role == "user" and chat[0].is_spoken else []


def with_hints(chat: Sequence[ChatTurn]) -> list[ChatTurn]:
    return [
        turn.model_copy(update={"content": turn.content + HINT})
        if turn.role == "user" and turn.is_spoken
        else turn
        for turn in chat
    ]
