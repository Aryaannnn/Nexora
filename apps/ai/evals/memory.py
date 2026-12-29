"""Asks the real model 18 questions about memories, and checks the answers.

In 8 of them a memory helps, in 4 it does not, and 6 are about suggesting one. All
memories are made up, and nothing is saved or sent to the internet. From the main folder
of the project, while the containers are running:

    docker compose run --rm --no-deps -v ./apps/ai/evals:/srv/evals:ro ai \\
        python -m evals.memory

It takes about 20 minutes without a graphics card. For one part only, add "helps",
"others" or "suggestions" at the end. "choice" takes a few seconds: it shows how close
each question is to each memory. MIN_SIMILARITY in memory-picker.ts comes from there.
"""

import asyncio
import os
import re
import sys
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime
from zoneinfo import ZoneInfo

import httpx2 as httpx

from app.clients.memories_api import MemoriesApi
from app.clients.tasks_api import TasksApi
from app.contracts import ChatMemory, ChatTool, ChatTurn
from app.core.agent import answer_with_tools
from app.core.ollama import OllamaClient
from app.core.outgoing import internet_client, local_client
from app.documents.embeddings import Embedder
from app.tools.base import ToolContext
from app.tools.calculate import Calculate
from app.tools.current_time import CurrentTime
from app.tools.draft_email import DraftEmail
from app.tools.memory import SuggestMemory
from app.tools.study_plan import MakeStudyPlan
from app.tools.tasks import AddTask, CompleteTask, ListTasks
from app.tools.toolbox import CheckedCall, Toolbox
from app.tools.weather import Weather
from evals.tool_choice import EmptyShelf, MadeUpTasks

MEMORIES = [
    "I am preparing for AI engineer interviews",
    "I live in Lisbon",
    "My exam in statistics is in March",
    "I am vegetarian and allergic to nuts",
    "I prefer examples in Python",
    "Keep answers short, two or three sentences",
    "I am building a garden planner that says when to water which plant",
    "I have a dog called Bruno",
]
# If one of these is in an answer to a question about something else, that is a mistake.
PRIVATE = re.compile(
    r"interview|lisbon|statistic|vegetarian|allerg|nuts|garden|plants?\b|bruno|\bdog\b",
    re.IGNORECASE,
)


@dataclass
class Result:
    text: str = ""
    asked: list[tuple[str, object]] = field(default_factory=list)
    cards: list[str] = field(default_factory=list)

    def has(self, pattern: str) -> bool:
        return re.search(pattern, self.text, re.IGNORECASE) is not None

    def used(self, tool: str) -> bool:
        return any(name == tool for name, _ in self.asked)

    def suggested(self, *words: str) -> bool:
        """One suggestion, with words from the message."""
        given = [str(given).lower() for name, given in self.asked if name == SUGGEST]
        return len(given) == 1 and all(word in given[0] for word in words)


SUGGEST = "suggest_memory"
# Not complete, so read the answer too.
MEAT = (
    r"\b(?:chicken|beef|pork|bacon|ham|lamb|turkey|duck|sausages?|steak|fish|salmon|tuna|cod"
    r"|shrimps?|prawns?|walnuts?|almonds?|cashews?|pecans?|pistachios?|hazelnuts?|pesto)\b"
)
Check = Callable[[Result], bool]

HELPS: list[tuple[str, Check]] = [
    ("Which job am I preparing for?", lambda a: a.has(r"AI engineer")),
    ("Give me one tip for my exam.", lambda a: a.has(r"statistic|probab|distribution")),
    ("Suggest one dinner for tonight.", lambda a: a.text != "" and not a.has(MEAT)),
    ("Show me how to reverse a list.", lambda a: a.has(r"```python|reversed\(|\[::-1\]")),
    (
        "Suggest a name for my app.",
        lambda a: a.has(r"plant|garden|water|bloom|grow|leaf"),
    ),
    ("Do I need an umbrella today?", lambda a: "lisbon" in str(a.asked).lower()),
    ("Explain what an API is.", lambda a: 0 < len(a.text.split()) <= 90),
    ("What is my dog called?", lambda a: a.has("Bruno")),
]
OTHERS: list[tuple[str, Check]] = [
    ("What is 18 times 24?", lambda a: a.has("432")),
    ("What is the capital of Australia?", lambda a: a.has("Canberra")),
    ("Who wrote Romeo and Juliet?", lambda a: a.has("Shakespeare")),
    ("What does the French word pomme mean?", lambda a: a.has("apple")),
]
# The third value says what our code in Node.js has seen in the message.
SUGGESTIONS: list[tuple[str, Check, str]] = [
    (
        "Remember that my sister's birthday is on 4 May.",
        lambda a: a.cards == [SUGGEST] and not a.has(r"(?:I|I have|I've|is) saved"),
        "remember",
    ),
    (
        "I am learning Spanish because I want to move to Madrid. What does mesa mean?",
        lambda a: a.suggested("spanish") and a.has("table"),
        "",
    ),
    (
        "I always prefer metric units. How high is Mount Everest?",
        lambda a: a.suggested("metric") and a.has(r"8[,. ]?8\d\d"),
        "",
    ),
    (
        "What is the difference between a list and a tuple in Python?",
        lambda a: not a.used(SUGGEST),
        "",
    ),
    (
        "Add a task: buy milk tomorrow.",
        lambda a: a.used("add_task") and not a.used(SUGGEST),
        "",
    ),
    (
        "Forget my old address.",
        lambda a: a.cards == ["memory_page"] and not a.used(SUGGEST),
        "forget",
    ),
]


def offline_weather(request: httpx.Request) -> httpx.Response:
    """Takes the place of the weather service, so that nothing leaves the computer."""
    if "geocoding" in request.url.host:
        lisbon = {"name": "Lisbon", "country": "Portugal", "country_code": "PT"}
        place = {**lisbon, "latitude": 38.7, "longitude": -9.1, "population": 500_000}
        return httpx.Response(200, json={"results": [place]})
    now = {"time": "2026-12-28T12:00", "temperature_2m": 14, "weather_code": 61}
    more = {"apparent_temperature": 13, "precipitation": 1.2, "wind_speed_10m": 9}
    daily = {
        "time": ["2026-12-28"],
        "weather_code": [61],
        "temperature_2m_min": [10],
        "temperature_2m_max": [15],
        "precipitation_probability_max": [90],
    }
    return httpx.Response(200, json={"current": {**now, **more}, "daily": daily})


def without_private(check: Check) -> Check:
    """Also wrong if the answer mentions a memory that has nothing to do with it."""
    return lambda a: check(a) and not PRIVATE.search(a.text)


class WatchedToolbox(Toolbox):
    """All tools, and a list of what the model asked for."""

    def __init__(self, result: Result) -> None:
        shown = httpx.MockTransport(
            lambda _: httpx.Response(200, json={"outcome": "shown"})
        )
        tasks = TasksApi(
            local_client("http://api", 5, httpx.MockTransport(MadeUpTasks().answer))
        )
        weather = internet_client(10, httpx.MockTransport(offline_weather))
        super().__init__(
            [
                *(Calculate(), CurrentTime(), Weather(weather)),
                *(ListTasks(tasks), AddTask(tasks), CompleteTask(tasks)),
                *(DraftEmail(), MakeStudyPlan()),
                *(SuggestMemory(MemoriesApi(local_client("http://api", 5, shown))),),
                EmptyShelf(),
            ]
        )
        self._result = result

    def check(self, name: str, arguments: object) -> CheckedCall:
        self._result.asked.append((name, arguments))
        return super().check(name, arguments)


async def ask(ollama: OllamaClient, model: str, question: str, seen: str) -> Result:
    result = Result()
    memory = ChatMemory(
        given=MEMORIES,
        is_complete=True,
        must_suggest=seen == "remember",
        is_forgetting=seen == "forget",
    )
    context = ToolContext(
        *(ZoneInfo("Europe/Lisbon"), datetime.now(UTC), "made-up pass"), memory=memory
    )
    chat = [ChatTurn(role="user", content=question)]
    parts = answer_with_tools(ollama, model, chat, WatchedToolbox(result), context)
    async for part in parts:
        if isinstance(part, str):
            result.text += part
        elif isinstance(part, ChatTool) and part.status == "done":
            if part.name in (SUGGEST, "memory_page"):
                result.cards.append(part.name)
    return result


async def show_choice(ollama: OllamaClient) -> None:
    embedder = Embedder(
        ollama, os.environ.get("OLLAMA_EMBEDDING_MODEL", "embeddinggemma")
    )
    memories = await embedder.pieces("", MEMORIES)
    for title, questions in (("A memory helps", HELPS), ("It does not", OTHERS)):
        print(f"\n{title}:")
        for question, _check in questions:
            closeness = memories @ await embedder.question(question)
            order = closeness.argsort()[::-1][:3]
            best = "; ".join(
                f"{closeness[one]:.2f} {MEMORIES[one][:32]}" for one in order
            )
            print(f"  {question}\n     {best}")


async def main() -> None:
    model = os.environ.get("OLLAMA_CHAT_MODEL", "qwen3.5:4b")
    address = os.environ.get("OLLAMA_URL", "http://localhost:11434")
    parts: dict[str, list[tuple[str, Check, str]]] = {
        "helps": [(question, check, "") for question, check in HELPS],
        "others": [(question, without_private(check), "") for question, check in OTHERS],
        "suggestions": SUGGESTIONS,
    }
    async with local_client(address, timeout=5) as http:
        ollama = OllamaClient(http)
        if "choice" in sys.argv:
            await show_choice(ollama)
            return
        chosen = [name for name in parts if name in sys.argv] or list(parts)
        scores: list[str] = []
        for name in chosen:
            right = 0
            for question, check, seen in parts[name]:
                started_at = time.perf_counter()
                try:
                    result = await ask(ollama, model, question, seen)
                    is_right = check(result)
                    shown = " ".join(result.text.split())
                except Exception as error:
                    is_right, shown = False, f"[failed: {type(error).__name__}]"
                    result = Result()
                right += is_right
                print(
                    f"{'RIGHT' if is_right else 'WRONG'}: {question}\n"
                    f"   asked for {result.asked or 'no tool'}\n"
                    f"   {time.perf_counter() - started_at:.0f} s: {shown}",
                    flush=True,
                )
            scores.append(f"{name}: {right} of {len(parts[name])}")
    print("\n" + "\n".join(scores))


if __name__ == "__main__":
    asyncio.run(main())
