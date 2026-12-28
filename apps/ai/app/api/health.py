from fastapi import APIRouter, Response

from app.contracts import HealthReport
from app.core.health import Dependency, check_health


def health_router(dependencies: list[Dependency]) -> APIRouter:
    router = APIRouter(prefix="/health", tags=["health"])

    @router.get("/live")
    async def live() -> dict[str, str]:
        """Is the process running?"""
        return {"status": "ok"}

    @router.get("/ready")
    async def ready(response: Response) -> HealthReport:
        """Can it serve requests now?"""
        report = await check_health(dependencies)
        if report.status != "ok":
            response.status_code = 503
        return report

    return router
