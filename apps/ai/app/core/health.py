import asyncio
import logging
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import UTC, datetime

from app.contracts import DependencyCheck, HealthReport

logger = logging.getLogger("app.health")

# Node.js waits 2 seconds for us. /internal/status makes up to two checks in a row, so
# each must finish in less than half of that.
TIMEOUT_SECONDS = 0.9


@dataclass(frozen=True)
class Dependency:
    """Something we depend on. `ping` returns if it works and raises if it does not."""

    name: str
    ping: Callable[[], Awaitable[object]]


async def check_health(
    dependencies: list[Dependency], time_limit: float = TIMEOUT_SECONDS
) -> HealthReport:
    checks = await asyncio.gather(
        *(_check_one(item, time_limit) for item in dependencies)
    )
    healthy = all(check.status == "up" for check in checks)
    return HealthReport(
        service="ai",
        status="ok" if healthy else "degraded",
        checked_at=datetime.now(UTC),
        checks=list(checks),
    )


async def _check_one(dependency: Dependency, time_limit: float) -> DependencyCheck:
    started_at = time.perf_counter()
    is_up = True
    try:
        async with asyncio.timeout(time_limit):
            await dependency.ping()
    except Exception:
        is_up = False
        logger.warning("dependency check failed: %s", dependency.name, exc_info=True)

    return DependencyCheck(
        name=dependency.name,
        status="up" if is_up else "down",
        latency_ms=round((time.perf_counter() - started_at) * 1000),
    )
