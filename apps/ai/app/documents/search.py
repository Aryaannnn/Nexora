"""Finds the best pieces of text for a question, by meaning and by words together."""

import asyncio
import re
from collections.abc import Iterable, Sequence
from contextlib import aclosing
from dataclasses import dataclass
from typing import Literal

import httpx2 as httpx
import numpy as np

from app.core.ollama import BrokenAnswerError, ModelNotDownloadedError
from app.documents.embeddings import Embedder, Vectors
from app.documents.piece_store import Piece, PieceStore

type SearchProblem = Literal["model-missing", "ollama-down"]

RESULTS = 5
CANDIDATES = 50  # From each of the two searches.
# Below this similarity, a piece is about something else. Measured with
# evals/document_search.py: questions without an answer stayed below 0.24. Another
# embedding model needs another number.
MIN_SIMILARITY = 0.25
# A piece that is much further away than the best one is only there by chance.
MIN_SHARE_OF_BEST = 0.7
# How much the first places count more than later ones. 60 is the usual choice.
RANK_OFFSET = 60

# Words that say nothing about the topic.
_SMALL_WORDS = set(
    "a about after all also am an and any are as at be been before but by can could did "
    "do does for from get give had has have he her his how i if in into is it its many "
    "may me much my no not of on one or our she should so some tell than that the their "
    "them then there these they this to up us was we were what when where which who why "
    "will with would you your".split()
)
_WORD = re.compile(r"[^\W_]+(?:['’][^\W_]+)?")
_ENDINGS = re.compile(r"(?:['’]s|ing|ed|es|s|e)$")


@dataclass(frozen=True)
class Found:
    pieces: list[Piece]
    problem: SearchProblem | None = None


class DocumentSearch:
    def __init__(self, store: PieceStore, embedder: Embedder) -> None:
        self._store = store
        self._embedder = embedder
        # Going through many embeddings needs memory, so one search at a time does it.
        self._turn = asyncio.Lock()

    async def find(
        self, user_id: str, question: str, document_id: str | None = None
    ) -> Found:
        """Searches one file, or all files of this person if none is given."""
        vector: Vectors | None = None
        problem: SearchProblem | None = None
        try:
            vector = await self._embedder.question(question)
        except ModelNotDownloadedError:
            problem = "model-missing"
        except (httpx.TransportError, httpx.HTTPStatusError, BrokenAnswerError):
            problem = "ollama-down"

        async with self._turn:
            by_meaning = (
                await self.by_meaning(user_id, vector, document_id)
                if vector is not None
                else {}
            )
            by_words = await self.by_words(user_id, question, document_id)
        ranking = combine(list(by_meaning), by_words)
        pieces = await self._store.load(user_id, ranking)

        limit = max(
            MIN_SIMILARITY, MIN_SHARE_OF_BEST * max(by_meaning.values(), default=0)
        )
        good: list[Piece] = []
        pages: set[tuple[str, int]] = set()
        for piece_id in ranking:
            piece = pieces.get(piece_id)  # It may have been deleted a moment ago.
            if piece is None or (piece.document_id, piece.page) in pages:
                continue  # Pieces overlap, so one for each page is enough.
            is_close = by_meaning.get(piece_id, 0) >= limit
            if is_close or has_the_words(question, piece.text, is_strict=problem is None):
                good.append(piece)
                pages.add((piece.document_id, piece.page))
            if len(good) == RESULTS:
                break
        return Found(good, problem)

    async def by_meaning(
        self, user_id: str, question: Vectors, document_id: str | None = None
    ) -> dict[str, float]:
        """The pieces that are closest in meaning, the best first, with their similarity.

        Goes through all embeddings of this person, and always keeps only the best ones.
        """
        best: list[tuple[float, str]] = []
        async with aclosing(self._store.embeddings(user_id, document_id)) as groups:
            async for ids, vectors in groups:
                # All have the length 1, so this product is the cosine of the angle
                # between the question and each piece: 1 means the same direction.
                similarity = vectors @ question
                top = np.argsort(similarity)[-CANDIDATES:]
                best += [(float(similarity[index]), ids[index]) for index in top]
                best = sorted(best, reverse=True)[:CANDIDATES]
        return {piece_id: similarity for similarity, piece_id in best}

    async def by_words(
        self, user_id: str, question: str, document_id: str | None = None
    ) -> list[str]:
        """The pieces with the words of the question, the best first.

        MongoDB also finds pieces with only one of many words. Those are mostly chance,
        and would push the right piece down. So half of the important words must be there.
        """
        # Only words. In MongoDB, a minus or quotation marks would mean something.
        words = " ".join(_WORD.findall(question))
        if not words:
            return []
        found = await self._store.with_words(user_id, words, CANDIDATES, document_id)
        pieces = await self._store.load(user_id, found)
        return [
            piece_id
            for piece_id in found
            if piece_id in pieces
            and has_the_words(question, pieces[piece_id].text, is_strict=False)
        ]


def combine(*rankings: Sequence[str]) -> list[str]:
    """Reciprocal rank fusion: every list gives points for the place in it.

    The two searches measure different things, so their numbers cannot be added up. Their
    places can. A piece that is high in both lists beats one that is high in only one.
    """
    points: dict[str, float] = {}
    for ranking in rankings:
        for place, piece_id in enumerate(ranking, 1):
            points[piece_id] = points.get(piece_id, 0) + 1 / (RANK_OFFSET + place)
    return sorted(points, key=lambda piece_id: -points[piece_id])


def has_the_words(question: str, text: str, is_strict: bool) -> bool:
    """True if the important words of the question are in the text.

    Normally all of them must be there. If we cannot search by meaning, half is enough,
    because otherwise a whole sentence would almost never find anything.
    """
    wanted = important_words(question)
    if not wanted:
        return False
    found = len(wanted & all_words(text))
    return found == len(wanted) if is_strict else found * 2 >= len(wanted)


def important_words(question: str) -> set[str]:
    words = [word for word in _WORD.findall(question.lower()) if word not in _SMALL_WORDS]
    return _stems(words)


def all_words(text: str) -> set[str]:
    return _stems(_WORD.findall(text.lower()))


def _stems(words: Iterable[str]) -> set[str]:
    """Very simple: "opening", "opened" and "opens" all become "open"."""
    return {_ENDINGS.sub("", word) if len(word) > 4 else word for word in words}
