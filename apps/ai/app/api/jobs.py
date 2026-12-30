import asyncio
import logging

import httpx2 as httpx
from fastapi import APIRouter, Depends, HTTPException
from redis import RedisError

from app.api.our_api import only_our_api
from app.contracts import ChatPause, JobQueue, OrderJobs
from app.core.health import TIMEOUT_SECONDS
from app.core.ollama import ModelNotDownloadedError, OllamaClient
from app.documents.preparing import ChatActivity
from app.documents.search import SearchProblem
from app.jobs.queue import Jobs

logger = logging.getLogger("app.jobs")

# The worker asks again after that. Meanwhile it can hear that a document was deleted.
PAUSE_SECONDS = 10


def jobs_router(
    jobs: Jobs,
    activity: ChatActivity,
    ollama: OllamaClient,
    embedding_model: str,
    secret: str,
) -> APIRouter:
    router = APIRouter(
        prefix="/internal/jobs",
        tags=["internal"],
        dependencies=[Depends(only_our_api(secret))],
    )

    @router.get("")
    async def queue() -> JobQueue:
        (is_worker_running, waiting), problem = await asyncio.gather(
            look_into(jobs), problem_now()
        )
        return JobQueue(
            is_redis_running=waiting is not None,
            is_worker_running=is_worker_running,
            waiting=waiting,
            model=embedding_model,
            problem=problem,
        )

    async def problem_now() -> SearchProblem | None:
        try:
            await ollama.require_model(embedding_model)
        except ModelNotDownloadedError:
            return "model-missing"
        except httpx.HTTPError:
            return "ollama-down"
        return None

    @router.post("", status_code=204)
    async def order(request: OrderJobs) -> None:
        try:
            await jobs.order(request.jobs)
        except Exception as error:
            fields = {"error": type(error).__name__}
            logger.warning("jobs not ordered", extra={"fields": fields})
            raise HTTPException(503, "The queue does not take jobs now.") from error

    @router.get("/pause")
    async def pause() -> ChatPause:
        """Answers when no answer is being written, or says that it takes longer."""
        try:
            async with asyncio.timeout(PAUSE_SECONDS):
                await activity.quiet()
        except TimeoutError:
            return ChatPause(is_quiet=False)
        return ChatPause(is_quiet=True)

    return router


async def look_into(jobs: Jobs) -> tuple[bool, int | None]:
    """Whether the worker is there, and how many jobs wait. None means no Redis."""
    try:
        # Without Redis, even looking for its name can take a while.
        async with asyncio.timeout(TIMEOUT_SECONDS):
            return await jobs.has_worker(), await jobs.waiting()
    except (RedisError, OSError):
        return False, None
