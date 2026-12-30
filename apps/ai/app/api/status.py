import asyncio
from functools import partial

from fastapi import APIRouter

from app.api.jobs import look_into
from app.contracts import DependencyCheck, HealthReport
from app.core.health import Dependency, check_health
from app.core.ollama import OllamaClient
from app.jobs.queue import Jobs


class WorkerAwayError(Exception):
    """The worker has not shown a sign of life for a while."""


def status_router(
    ollama: OllamaClient, chat_model: str, embedding_model: str, jobs: Jobs
) -> APIRouter:
    """What only this service can check. Node.js adds it to the status page.

    This is separate from /health/ready on purpose. If Ollama is closed, restarting
    this service would not help, so Docker should not think that it is broken.
    """
    router = APIRouter(prefix="/internal", tags=["internal"])

    @router.get("/status")
    async def status() -> HealthReport:
        models, queue = await asyncio.gather(check_models(), check_queue())
        is_ok = all(check.status == "up" for check in [*models.checks, *queue])
        update = {
            "checks": models.checks + queue,
            "status": "ok" if is_ok else "degraded",
        }
        return models.model_copy(update=update)

    async def check_queue() -> list[DependencyCheck]:
        [redis] = (await check_health([Dependency("redis", jobs.ping)])).checks
        if redis.status == "down":
            # Without Redis we cannot know anything about the worker.
            return [redis]
        is_there, waiting = await look_into(jobs)

        async def require_worker() -> None:
            if not is_there:
                raise WorkerAwayError

        [worker] = (await check_health([Dependency("worker", require_worker)])).checks
        # Everyone can open the status page. A number says nothing about the documents.
        return [redis, worker.model_copy(update={"waiting": waiting})]

    async def check_models() -> HealthReport:
        report = await check_health([Dependency("ollama", ollama.ping)])
        if report.status != "ok":
            # Without Ollama we cannot know anything about the models.
            return report

        models = await check_health(
            [
                Dependency("chat-model", partial(ollama.require_model, chat_model)),
                Dependency(
                    "embedding-model", partial(ollama.require_model, embedding_model)
                ),
            ]
        )
        return models.model_copy(update={"checks": report.checks + models.checks})

    return router
