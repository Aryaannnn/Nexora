from typing import Literal

import pytest

from app.contracts import ChatTurn
from app.core.chat_history import MessageTooLongError, estimate_tokens, recent_messages


def turn(role: Literal["user", "assistant"], content: str) -> ChatTurn:
    return ChatTurn(role=role, content=content)


def test_a_short_chat_is_kept_whole() -> None:
    chat = [turn("user", "Hi"), turn("assistant", "Hello"), turn("user", "Bye")]
    assert recent_messages(chat) == chat


def test_the_oldest_messages_go_first() -> None:
    chat = [turn("user", f"{number} " + "x" * 300) for number in range(10)]
    budget = 3 * estimate_tokens(chat[0].content)
    assert recent_messages(chat, budget) == chat[-3:]


def test_an_answer_without_its_question_is_dropped() -> None:
    chat = [turn("user", "x" * 300), turn("assistant", "Yes"), turn("user", "Why?")]
    budget = estimate_tokens("Yes") + estimate_tokens("Why?")
    assert recent_messages(chat, budget) == [chat[2]]


def test_a_message_that_can_never_fit_is_an_error() -> None:
    with pytest.raises(MessageTooLongError):
        recent_messages([turn("user", "x" * 300)], budget=50)


def test_scripts_with_more_tokens_per_letter_count_more() -> None:
    # The same number of letters, 60 each.
    assert estimate_tokens("नमस्ते" * 10) > 2 * estimate_tokens("abcdef" * 10)
