"""Asks 15 questions about a sample document, and counts how often it finds the page.

The tests use a made-up model, so they show that our code works. This shows how well the
real embedding model does. It uses its own database, which it deletes at the end, so your
documents are never touched. From the main folder of the project, while the containers are
running:

    docker compose run --rm --no-deps -v ./apps/ai/evals:/srv/evals:ro ai \\
        python -m evals.document_search
"""

import asyncio
import os
from typing import Any
from uuid import uuid4

import httpx2 as httpx
from pymongo import AsyncMongoClient

from app.core.ollama import OllamaClient
from app.documents.embeddings import Embedder
from app.documents.piece_store import MongoPieces
from app.documents.preparing import ChatActivity, Preparer
from app.documents.search import MIN_SIMILARITY, DocumentSearch, combine
from app.documents.texts import MongoTexts
from evals.sample_handbook import (
    NEW_QUESTIONS,
    NEW_WITHOUT_ANSWER,
    PAGES,
    QUESTIONS,
    TITLE,
    WITHOUT_ANSWER,
)

DATABASE = "assistant_eval_test"  # Never the real one.
USER = "e" * 24
TOP = 3


async def main() -> None:
    model = os.environ.get("OLLAMA_EMBEDDING_MODEL", "embeddinggemma")
    async with (
        httpx.AsyncClient(base_url=os.environ["OLLAMA_URL"], timeout=5) as http,
        AsyncMongoClient[dict[str, Any]](os.environ["MONGODB_URI"]) as mongo,
    ):
        await mongo.drop_database(DATABASE)
        try:
            await ask_all(
                MongoPieces(mongo[DATABASE], model),
                MongoTexts(mongo[DATABASE]),
                Embedder(OllamaClient(http), model),
            )
        finally:
            await mongo.drop_database(DATABASE)


async def ask_all(store: MongoPieces, texts: MongoTexts, embedder: Embedder) -> None:
    preparer = Preparer(store, texts, embedder, ChatActivity())
    await store.prepare()
    document_id = str(uuid4())
    await texts.save(USER, document_id, PAGES)
    await preparer.add(USER, document_id, TITLE)
    while await preparer.step():
        pass

    search = DocumentSearch(store, embedder)
    print("== The 15 questions ==")
    await ask(store, embedder, search, QUESTIONS, WITHOUT_ANSWER)
    print("\n== New questions, not used to choose the settings ==")
    await ask(store, embedder, search, NEW_QUESTIONS, NEW_WITHOUT_ANSWER)


async def ask(
    store: MongoPieces,
    embedder: Embedder,
    search: DocumentSearch,
    questions: list[tuple[str, int]],
    without_answer: list[str],
) -> None:
    right = {"meaning": 0, "words": 0, "both": 0, "shown": 0}
    print(
        "The place of the right page, by meaning, by words and by both ('-': not in 10)"
    )
    for question, page in questions:
        vector = await embedder.question(question)
        by_meaning = await search.by_meaning(USER, vector)
        by_words = await search.by_words(USER, question)
        rankings = {
            "meaning": await pages_of(store, list(by_meaning)),
            "words": await pages_of(store, by_words),
            "both": await pages_of(store, combine(list(by_meaning), by_words)),
            # What the person sees: only results that fit well enough.
            "shown": [one.page for one in (await search.find(USER, question)).pieces],
        }
        for name, pages in rankings.items():
            right[name] += page in pages[:TOP]
        places = [
            str(pages.index(page) + 1) if page in pages[:10] else "-"
            for pages in rankings.values()
        ]
        pieces = await store.load(USER, by_meaning)
        similarity = max(
            by_meaning[key] for key, one in pieces.items() if one.page == page
        )
        others = max(by_meaning[key] for key, one in pieces.items() if one.page != page)
        print(
            f"  {' '.join(f'{place:>2}' for place in places)}   {similarity:.2f} "
            f"(best other {others:.2f}), {len(rankings['shown'])} shown  {question}"
        )

    print(f"\nThe right page is in the top {TOP}, out of {len(questions)} questions:")
    for name in ("meaning", "words", "both"):
        print(f"  {name:8} {right[name]}")
    print(f"  both, after leaving out what does not fit well: {right['shown']}")

    print(f"\nQuestions without an answer. The limit is {MIN_SIMILARITY}:")
    for question in without_answer:
        best = max(
            (await search.by_meaning(USER, await embedder.question(question))).values()
        )
        shown = len((await search.find(USER, question)).pieces)
        print(f"  best {best:.2f}, {shown} shown  {question}")


async def pages_of(store: MongoPieces, ranking: list[str]) -> list[int]:
    pieces = await store.load(USER, ranking)
    return list(dict.fromkeys(pieces[one].page for one in ranking))


if __name__ == "__main__":
    asyncio.run(main())
