"""The queue: Celery puts jobs into Redis, and a separate worker takes them out.

A job is only the ID of a document. Everything else is in MongoDB, so whoever reads or
loses the queue gets or loses nothing.
"""

import asyncio
from collections.abc import Sequence
from typing import Literal, Protocol

from celery import Celery
from redis.asyncio import Redis
from redis.asyncio.retry import Retry
from redis.backoff import NoBackoff

from app.contracts import OrderedJob
from app.core.config import Settings

type Step = Literal["read", "prepare"]

TASK = "documents.work"
# The worker empties the first queue before it looks into the second one.
QUEUES: dict[Step, str] = {"read": "documents.read", "prepare": "documents.prepare"}
# The worker writes this again and again. If it stops, the key disappears by itself.
SIGN_OF_LIFE = "nexora:worker"
SIGN_SECONDS = 15


class Jobs(Protocol):
    async def ping(self) -> object: ...
    async def waiting(self) -> int: ...
    async def has_worker(self) -> bool: ...
    async def order(self, jobs: Sequence[OrderedJob]) -> None: ...


def create_celery(settings: Settings) -> Celery:
    celery = Celery("nexora", broker=settings.redis_address.get_secret_value())
    celery.conf.update(
        # Only JSON, in both directions. "pickle" could run code that is hidden in a job.
        task_serializer="json",
        accept_content=["json"],
        # Results are in MongoDB. Nothing about a job stays in Redis.
        task_ignore_result=True,
        result_backend=None,
        # One job at a time, and the next one stays in Redis until then.
        worker_concurrency=1,
        worker_prefetch_multiplier=1,
        # Nobody can control the worker through Redis.
        worker_enable_remote_control=False,
        worker_send_task_events=False,
        worker_hijack_root_logger=False,
        broker_connection_retry_on_startup=True,
        broker_connection_max_retries=None,  # Redis may come back any time.
        task_publish_retry=False,  # Node.js asks again anyway.
        task_create_missing_queues=True,
        broker_transport_options={
            "queue_order_strategy": "priority",
            "socket_connect_timeout": 2,
            "socket_timeout": 5,
        },
    )
    return celery


class RedisJobs:
    """For the AI service: puts jobs in, and says how the queue is doing."""

    def __init__(self, settings: Settings) -> None:
        self._celery = create_celery(settings)
        self._redis = Redis.from_url(
            settings.redis_address.get_secret_value(),
            socket_connect_timeout=0.8,
            socket_timeout=0.8,
            retry=Retry(NoBackoff(), 0),  # The status page must not wait.
        )

    async def ping(self) -> object:
        return await self._redis.ping()

    async def waiting(self) -> int:
        counts = [await self._redis.llen(name) for name in QUEUES.values()]
        return sum(counts)

    async def has_worker(self) -> bool:
        return bool(await self._redis.exists(SIGN_OF_LIFE))

    async def order(self, jobs: Sequence[OrderedJob]) -> None:
        await asyncio.to_thread(self._send, jobs)

    def _send(self, jobs: Sequence[OrderedJob]) -> None:
        with self._celery.producer_or_acquire() as producer:
            for job in jobs:
                self._celery.send_task(
                    TASK,
                    args=[str(job.document_id)],
                    queue=QUEUES[job.step],
                    producer=producer,
                )

    async def close(self) -> None:
        await self._redis.aclose()
        await asyncio.to_thread(self._celery.close)
