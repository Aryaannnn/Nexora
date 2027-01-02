"""The worker: a program of its own that takes jobs from the queue, one at a time.

Docker starts it with `celery --app app.jobs.worker worker`.
"""

import asyncio
import logging
import os
import threading
import time
from pathlib import Path
from typing import Any
from uuid import UUID

import httpx2 as httpx
from celery import signals
from pymongo import AsyncMongoClient
from redis import Redis, RedisError

from app.clients.jobs_api import ChatPauses, JobsApi
from app.core.config import WorkerSettings
from app.core.logging import configure_logging
from app.core.ollama import OllamaClient
from app.core.outgoing import local_client
from app.documents.embeddings import Embedder
from app.documents.piece_store import MongoPieces
from app.documents.preparing import Preparer
from app.documents.reading import DocumentReader
from app.documents.texts import MongoTexts
from app.jobs.document_job import DocumentWork
from app.jobs.queue import QUEUES, SIGN_OF_LIFE, SIGN_SECONDS, TASK, create_celery
from app.jobs.reminder_clock import start_clock
from app.jobs.watchdog import Watchdog, is_busy, show_work

logger = logging.getLogger("app.jobs")

# Docker looks at the age of this file. That is much cheaper than starting Python.
ALIVE_FILE = Path("/tmp/worker-alive")  # noqa: S108 - it is empty and only ours

settings = WorkerSettings()
configure_logging(settings.log_level)
# Celery says a lot. Only what goes wrong matters, for example that Redis is away.
logging.getLogger("celery").addHandler(logging.getLogger("app").handlers[0])
logging.getLogger("celery").setLevel(logging.WARNING)
app = create_celery(settings)


async def run_job(document_id: str) -> None:
    """Opens its own connections, because every job has its own event loop."""
    secret = settings.ai_service_secret.get_secret_value()
    model = settings.ollama_embedding_model
    async with (
        AsyncMongoClient[dict[str, Any]](
            settings.mongodb_uri.get_secret_value(), serverSelectionTimeoutMS=5000
        ) as mongo,
        local_client(settings.ollama_url, timeout=5) as ollama,
        local_client(settings.api_url, timeout=8) as api,
        local_client(settings.ai_service_url, timeout=20) as ai,
    ):
        database = mongo[settings.mongodb_database]
        texts = MongoTexts(database)
        embedder = Embedder(OllamaClient(ollama), model)
        work = DocumentWork(
            office=JobsApi(api, secret),
            chat=ChatPauses(ai, secret),
            reader=DocumentReader(settings.documents_dir),
            texts=texts,
            preparer=Preparer(MongoPieces(database, model), texts, embedder),
        )
        await work.run(document_id)


async def run_visibly(document_id: str) -> None:
    sign = asyncio.create_task(show_work())
    try:
        await run_job(document_id)
    finally:
        sign.cancel()


def work_on(document_id: str) -> None:
    try:
        checked = str(UUID(document_id))
    except (ValueError, TypeError, AttributeError):
        logger.warning("job refused")  # Nobody but us should be able to send one.
        return
    try:
        asyncio.run(run_visibly(checked))
    except Exception as error:  # Celery would write the whole message to the log.
        fields = {"documentId": checked, "error": type(error).__name__}
        logger.error("job broke off", extra={"fields": fields})


app.task(name=TASK, ignore_result=True)(work_on)


def show_life() -> None:
    redis = Redis.from_url(
        settings.redis_address.get_secret_value(),
        socket_connect_timeout=2,
        socket_timeout=2,
    )
    wait = threading.Event()
    watchdog = Watchdog()
    while True:
        try:
            redis.set(SIGN_OF_LIFE, "1", ex=SIGN_SECONDS)
            ALIVE_FILE.touch()
            waiting = sum(int(str(redis.llen(name))) for name in QUEUES.values())
            if watchdog.is_stuck(waiting, is_busy(), time.monotonic()):
                logger.error("jobs wait and nobody works, starting again")
                os._exit(1)  # Docker starts it again. An orderly end could hang too.
        except RedisError:
            pass  # Celery itself connects again.
        wait.wait(SIGN_SECONDS / 3)


def api_client() -> httpx.AsyncClient:
    return local_client(settings.api_url, timeout=8)


def on_ready(**_: object) -> None:
    logger.info("worker started")
    threading.Thread(target=show_life, daemon=True).start()
    secret = settings.ai_service_secret.get_secret_value()
    clock = threading.Thread(target=start_clock, args=(api_client, secret), daemon=True)
    clock.start()


def keep_our_logging(**_: object) -> None:
    """Being connected here stops Celery from setting up its own."""


signals.worker_ready.connect(on_ready, weak=False)
signals.setup_logging.connect(keep_our_logging, weak=False)
