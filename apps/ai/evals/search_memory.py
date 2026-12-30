"""Measures how much memory and time a search needs with many documents.

The pieces are made up, in a database of its own that is deleted at the end. From the
main folder of the project, while the containers are running:

    docker compose run --rm --no-deps -v ./apps/ai/evals:/srv/evals:ro ai \\
        python -m evals.search_memory
"""

import asyncio
import os
import re
import time
from pathlib import Path
from typing import Any

import httpx2 as httpx
import numpy as np
from pymongo import AsyncMongoClient

from app.core.ollama import OllamaClient
from app.documents.embeddings import Embedder
from app.documents.piece_store import Job, MongoPieces, Piece
from app.documents.search import DocumentSearch

DATABASE = "assistant_memory_test"  # Never the real one.
USER = "e" * 24
SIZES = (1_000, 10_000, 50_000)
GROUP = 1000


class NoModel(Embedder):
    """The time of the model is always the same, so it is left out here."""

    async def question(self, question: str) -> Any:
        return unit_vectors(1)[0]


def unit_vectors(count: int) -> Any:
    vectors = np.random.default_rng().normal(size=(count, 768)).astype(np.float32)
    return vectors / np.linalg.norm(vectors, axis=1, keepdims=True)


def memory_mb(name: str = "VmRSS") -> int:
    status = Path("/proc/self/status").read_text()
    found = re.search(rf"{name}:\s+(\d+)", status)
    return int(found[1]) // 1024 if found else 0


def forget_highest_memory() -> None:
    Path("/proc/self/clear_refs").write_text("5")


async def main() -> None:
    async with AsyncMongoClient[dict[str, Any]](os.environ["MONGODB_URI"]) as mongo:
        await mongo.drop_database(DATABASE)
        try:
            await measure(mongo)
        finally:
            await mongo.drop_database(DATABASE)


async def measure(mongo: AsyncMongoClient[dict[str, Any]]) -> None:
    store = MongoPieces(mongo[DATABASE], "made-up")
    await store.prepare()
    random = np.random.default_rng(1)
    words = np.array([f"word{number}" for number in range(5000)])
    # As in a real language, a few words are very common.
    chances = 1 / np.arange(1, len(words) + 1)
    chances /= chances.sum()

    search = DocumentSearch(store, NoModel(OllamaClient(httpx.AsyncClient()), "made-up"))
    count = 0
    for size in SIZES:
        while count < size:
            job = Job(
                USER, f"document-{count // GROUP}", "made-up", is_cut=True, is_done=False
            )
            chosen = random.choice(words, size=(GROUP, 130), p=chances)
            texts = [
                (1 + number // 4, " ".join(row)) for number, row in enumerate(chosen)
            ]
            await store.add_pieces(job, texts, first=0)
            rows = [
                Piece(f"{job.document_id}:{n:06}", job.document_id, 1, "")
                for n in range(GROUP)
            ]
            await store.save_embeddings(job, rows, unit_vectors(GROUP))
            count += GROUP
        forget_highest_memory()
        before = memory_mb()
        times = []
        for _ in range(4):
            started_at = time.perf_counter()
            await search.find(USER, "word3 word40 word700")
            times.append(time.perf_counter() - started_at)
        stats = await mongo.admin.command("serverStatus")
        cache = stats["wiredTiger"]["cache"]["bytes currently in the cache"] // 2**20
        print(
            f"{size:>6} pieces: first search {times[0]:.2f} s, "
            f"then {min(times[1:]):.2f} s. "
            f"This service: {before} MB before, {memory_mb('VmHWM')} MB at most. "
            f"MongoDB: {stats['mem']['resident']} MB, of which cache {cache} MB",
            flush=True,
        )


if __name__ == "__main__":
    asyncio.run(main())
