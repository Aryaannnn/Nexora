"""Asks every few seconds whether a reminder is due.

It does not go through the queue, for two reasons: a big document could hold a reminder
up, and without Redis there would be none. Node.js looks in MongoDB and notes what has
come. So nothing is lost if this stops, and asking twice does no harm.
"""

import asyncio
import logging
from collections.abc import Callable

import httpx2 as httpx

logger = logging.getLogger("app.jobs")

SECONDS = 15


async def watch_reminders(
    api: httpx.AsyncClient, secret: str, seconds: float = SECONDS
) -> None:
    """Runs until the worker ends."""
    headers = {"authorization": f"Bearer {secret}"}
    was_fine = True
    while True:
        try:
            response = await api.post("/internal/reminders/due", headers=headers)
            response.raise_for_status()
            was_fine = True
        except httpx.HTTPError as error:
            if was_fine:  # Once, and not every few seconds.
                fields = {"error": type(error).__name__}
                logger.warning("reminders not checked", extra={"fields": fields})
            was_fine = False
        await asyncio.sleep(seconds)


def start_clock(new_client: Callable[[], httpx.AsyncClient], secret: str) -> None:
    """For a thread of its own, so that a running job cannot hold it up."""

    async def run() -> None:
        async with new_client() as api:
            await watch_reminders(api, secret)

    asyncio.run(run())
