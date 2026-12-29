from collections.abc import Sequence

from app.contracts import ChatTurn

# The model can see 8000 tokens. The instructions and the descriptions of the tools take
# 2463 (measured), the answer up to 600, and the results of tools, which include text
# from documents, up to 1500. The counts below are estimates, nearly always too high.
# Memories come out of this too: Node.js gives at most 410 tokens of them.
HISTORY_TOKENS = 3360

_BYTES_PER_TOKEN = 3
_TOKENS_PER_MESSAGE = 8  # Ollama adds a few marks around each message.


class MessageTooLongError(Exception):
    """The newest message alone is more than the model can read."""


def estimate_tokens(text: str) -> int:
    """Guesses how many tokens a text needs, preferring to guess too high.

    Only the model itself could count exactly. English needs about one token for four
    letters. Many other scripts need more, and they also use more bytes per letter, so
    counting bytes works for both.
    """
    return len(text.encode()) // _BYTES_PER_TOKEN + 1 + _TOKENS_PER_MESSAGE


def recent_messages(
    messages: Sequence[ChatTurn], budget: int = HISTORY_TOKENS
) -> list[ChatTurn]:
    """Keeps the newest messages that fit, oldest first.

    Without this, Ollama would cut the text by itself, and we would not know where.
    """
    kept: list[ChatTurn] = []
    for message in reversed(messages):
        budget -= estimate_tokens(message.content)
        if budget < 0:
            break
        kept.append(message)
    if not kept:
        raise MessageTooLongError

    kept.reverse()
    # An answer whose question was cut away would only confuse the model.
    while len(kept) > 1 and kept[0].role == "assistant":
        kept.pop(0)
    return kept
