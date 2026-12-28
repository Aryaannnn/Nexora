"""Turns text into embeddings: lists of numbers that describe what a text is about.

Texts with a similar meaning get similar numbers, even if they share no word.
"""

from collections.abc import Sequence

import numpy as np
from numpy.typing import NDArray

from app.core.ollama import BrokenAnswerError, OllamaClient

type Vectors = NDArray[np.float32]


def question_prompt(question: str) -> str:
    """The model card asks for exactly this form. Ollama does not add it for us."""
    return f"task: search result | query: {question}"


def document_prompt(title: str, text: str) -> str:
    return f"title: {title or 'none'} | text: {text}"


class Embedder:
    def __init__(self, ollama: OllamaClient, model: str) -> None:
        self._ollama = ollama
        self.model = model

    async def question(self, question: str) -> Vectors:
        vectors = await self._embed([question_prompt(question)])
        first: Vectors = vectors[0]
        return first

    async def pieces(self, title: str, texts: Sequence[str]) -> Vectors:
        """Gives one row for each text."""
        return await self._embed([document_prompt(title, text) for text in texts])

    async def _embed(self, prompts: list[str]) -> Vectors:
        answer = await self._ollama.embed(self.model, prompts)
        try:
            vectors = np.array(answer, dtype=np.float32)
        except (TypeError, ValueError) as error:
            raise BrokenAnswerError("the embeddings are not lists of numbers") from error
        if vectors.ndim != 2 or len(vectors) != len(prompts) or not vectors.shape[1]:
            raise BrokenAnswerError("the model did not answer with one embedding each")
        # With the length 1, comparing two of them is a simple multiplication.
        lengths = np.linalg.norm(vectors, axis=1, keepdims=True)
        if not np.isfinite(lengths).all() or not lengths.all():
            raise BrokenAnswerError("an embedding is not usable")
        unit: Vectors = vectors / lengths
        return unit
