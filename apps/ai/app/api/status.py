from fastapi import APIRouter

from app.contracts import HealthReport
from app.core.health import Dependency, check_health
from app.core.ollama import OllamaClient


def status_router(ollama: OllamaClient, chat_model: str) -> APIRouter:
    """What only this service can check. Node.js adds it to the status page.

    This is separate from /health/ready on purpose. If Ollama is closed, restarting
    this service would not help, so Docker should not think that it is broken.
    """
    router = APIRouter(prefix="/internal", tags=["internal"])

    @router.get("/status")
    async def status() -> HealthReport:
        report = await check_health([Dependency("ollama", ollama.ping)])
        if report.status != "ok":
            # Without Ollama we cannot know anything about the model.
            return report

        async def model_is_downloaded() -> None:
            await ollama.require_model(chat_model)

        model = await check_health([Dependency("chat-model", model_is_downloaded)])
        return model.model_copy(update={"checks": report.checks + model.checks})

    return router
