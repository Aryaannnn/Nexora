"""Asks the real model ten questions and counts how often it chose the right tool.

The tests use a fake model, so they show that our code works. This shows how well the
real model does. It needs Ollama and the internet, and takes some minutes. From the
main folder of the project, while the containers are running:

    docker compose run --rm --no-deps -v ./apps/ai/evals:/srv/evals:ro ai \\
        python -m evals.tool_choice
"""

import asyncio
import os
import time
from zoneinfo import ZoneInfo

import httpx2 as httpx

from app.contracts import ChatTurn
from app.core.agent import answer_with_tools
from app.core.ollama import OllamaClient
from app.tools.base import ToolContext
from app.tools.calculate import Calculate
from app.tools.current_time import CurrentTime
from app.tools.toolbox import CheckedCall, Toolbox
from app.tools.weather import Weather

QUESTIONS: list[tuple[str, set[str]]] = [
    ("What is 4,783 times 296?", {"calculate"}),
    (
        "i pay 1249 rupees a month for internet, how much is that in 3 years",
        {"calculate"},
    ),
    ("What is 17.5% of 8,640?", {"calculate"}),
    ("What day of the week is it today?", {"current_time"}),
    ("How many hours are left until midnight?", {"current_time"}),
    ("What is the weather like in Mumbai right now?", {"weather"}),
    ("Do I need an umbrella in London tomorrow?", {"weather"}),
    ("Write a two-line poem about rain.", set()),
    ("What is the capital of Australia?", set()),
    ("Explain in one sentence what a database is.", set()),
]
# A sum on top of the date is good work, not a mistake.
ALSO_FINE = {"How many hours are left until midnight?": {"calculate"}}


class WatchedToolbox(Toolbox):
    """Remembers everything the model asks for, also calls that are refused."""

    def __init__(self, http: httpx.AsyncClient) -> None:
        super().__init__([Calculate(), CurrentTime(), Weather(http)])
        self.asked: list[tuple[str, object]] = []

    def check(self, name: str, arguments: object) -> CheckedCall:
        self.asked.append((name, arguments))
        return super().check(name, arguments)


async def main() -> None:
    model = os.environ.get("OLLAMA_CHAT_MODEL", "qwen3.5:4b")
    address = os.environ.get("OLLAMA_URL", "http://localhost:11434")
    context = ToolContext(time_zone=ZoneInfo("Asia/Kolkata"))
    right = 0
    async with (
        httpx.AsyncClient(base_url=address, timeout=5) as ollama_http,
        httpx.AsyncClient(timeout=10) as weather_http,
    ):
        ollama = OllamaClient(ollama_http)
        for number, (question, wanted) in enumerate(QUESTIONS, 1):
            toolbox = WatchedToolbox(weather_http)
            chat = [ChatTurn(role="user", content=question)]
            started_at = time.perf_counter()
            answer = ""
            try:
                parts = answer_with_tools(ollama, model, chat, toolbox, context)
                async for part in parts:
                    answer += part if isinstance(part, str) else ""
            except Exception as error:
                answer += f" [failed: {type(error).__name__}]"
            seconds = time.perf_counter() - started_at
            chosen = {name for name, _ in toolbox.asked}
            is_right = wanted <= chosen <= wanted | ALSO_FINE.get(question, set())
            right += is_right
            print(
                f"{number}. {'RIGHT' if is_right else 'WRONG'}: {question}\n"
                f"   wanted {wanted or 'no tool'}, "
                f"asked for {toolbox.asked or 'no tool'}\n"
                f"   {seconds:.0f} s: {' '.join(answer.split())}",
                flush=True,
            )
    print(f"\nRight tool: {right} of {len(QUESTIONS)}")


if __name__ == "__main__":
    asyncio.run(main())
