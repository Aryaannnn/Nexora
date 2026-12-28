"""Asks the real model sixteen questions and counts how often it chose the right tool.

The tests use a fake model, so they show that our code works. This shows how well the
real model does. It needs Ollama and the internet, and takes about fifteen minutes. The
tasks are made up and live only in this script, so your own tasks are never touched. To
ask only the task questions, add the word "tasks" at the end. From the main folder of the
project, while the containers are running:

    docker compose run --rm --no-deps -v ./apps/ai/evals:/srv/evals:ro ai \\
        python -m evals.tool_choice
"""

import asyncio
import json
import os
import sys
import time
from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

import httpx2 as httpx

from app.clients.tasks_api import TasksApi
from app.contracts import ChatTurn
from app.core.agent import answer_with_tools
from app.core.ollama import OllamaClient
from app.tools.base import ToolContext
from app.tools.calculate import Calculate
from app.tools.current_time import CurrentTime
from app.tools.tasks import AddTask, CompleteTask, ListTasks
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
TASK_QUESTIONS: list[tuple[str, set[str]]] = [
    ("Add a task to call the bank tomorrow.", {"add_task"}),
    ("put finish the report on my list for friday, high priority", {"add_task"}),
    ("What do I have to do today?", {"list_tasks"}),
    ("I watered the plants, tick it off.", {"complete_task"}),
    ("Some day I really should learn to play the guitar.", set()),
    ("How do I write a good to-do list?", set()),
]
# A sum on top of the date is good work, not a mistake. So is looking before changing.
ALSO_FINE = {
    "How many hours are left until midnight?": {"calculate"},
    "I watered the plants, tick it off.": {"list_tasks"},
    "What do I have to do today?": {"current_time"},
}

TIME_ZONE = ZoneInfo("Asia/Kolkata")
TODAY = datetime.now(TIME_ZONE).date()
FRIDAY = TODAY + timedelta(days=(4 - TODAY.weekday()) % 7)
# The right tool with a wrong day or title is still a mistake.
CHANGES: dict[str, dict[str, object]] = {
    "Add a task to call the bank tomorrow.": {
        **{"words": ["bank"], "due": (TODAY + timedelta(days=1)).isoformat()},
        "priority": None,
    },
    "put finish the report on my list for friday, high priority": {
        **{"words": ["report"], "due": FRIDAY.isoformat(), "priority": "high"},
    },
    "I watered the plants, tick it off.": {"words": ["plants"], "due": None},
}


class MadeUpTasks:
    """Takes the place of Node.js, and notes each change that it was asked for."""

    def __init__(self) -> None:
        self.changes: list[dict[str, object]] = []

    def answer(self, request: httpx.Request) -> httpx.Response:
        given = json.loads(request.content)
        day = TODAY.isoformat()
        plants = {"title": "Water the plants", "due": day, "priority": "medium"}
        rent = {"title": "Pay the rent", "due": day, "priority": "high"}
        if request.url.path.endswith("/list"):
            outcome, tasks = "listed", [rent, plants]
        else:
            self.changes.append(given)
            outcome, tasks = "completed", [plants]
            if request.url.path.endswith("/add"):
                priority = given["priority"] or "medium"
                task = {"title": given["title"], "due": given["due"]}
                outcome, tasks = "added", [{**task, "priority": priority}]
        listed = [{**task, "isDone": outcome == "completed"} for task in tasks]
        body = {"outcome": outcome, "total": len(listed), "tasks": listed}
        return httpx.Response(200, json=body)

    def are_right(self, question: str) -> bool:
        wanted = CHANGES.get(question)
        if wanted is None:
            return not self.changes
        if len(self.changes) != 1:
            return False
        [change] = self.changes
        # Naming the day of the plants, which is today, is right too.
        days = {wanted["due"]}
        if "plants" in str(wanted["words"]):
            days.add(TODAY.isoformat())
        words, title = wanted["words"], str(change["title"]).lower()
        return (
            isinstance(words, list)
            and all(word in title for word in words)
            and change["due"] in days
            and change.get("priority") == wanted.get("priority")
        )


class WatchedToolbox(Toolbox):
    """Remembers everything the model asks for, also calls that are refused."""

    def __init__(self, http: httpx.AsyncClient, tasks: MadeUpTasks) -> None:
        transport = httpx.MockTransport(tasks.answer)
        api = TasksApi(httpx.AsyncClient(transport=transport, base_url="http://api"))
        super().__init__(
            [
                *(Calculate(), CurrentTime(), Weather(http)),
                *(ListTasks(api), AddTask(api), CompleteTask(api)),
            ]
        )
        self.asked: list[tuple[str, object]] = []

    def check(self, name: str, arguments: object) -> CheckedCall:
        self.asked.append((name, arguments))
        return super().check(name, arguments)


async def main() -> None:
    model = os.environ.get("OLLAMA_CHAT_MODEL", "qwen3.5:4b")
    address = os.environ.get("OLLAMA_URL", "http://localhost:11434")
    questions = TASK_QUESTIONS if "tasks" in sys.argv else QUESTIONS + TASK_QUESTIONS
    right = 0
    async with (
        httpx.AsyncClient(base_url=address, timeout=5) as ollama_http,
        httpx.AsyncClient(timeout=10) as weather_http,
    ):
        ollama = OllamaClient(ollama_http)
        for number, (question, wanted) in enumerate(questions, 1):
            tasks = MadeUpTasks()
            toolbox = WatchedToolbox(weather_http, tasks)
            context = ToolContext(TIME_ZONE, datetime.now(UTC), "made-up pass")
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
            is_right = is_right and tasks.are_right(question)
            right += is_right
            print(
                f"{number}. {'RIGHT' if is_right else 'WRONG'}: {question}\n"
                f"   wanted {wanted or 'no tool'}, "
                f"asked for {toolbox.asked or 'no tool'}\n"
                f"   {seconds:.0f} s: {' '.join(answer.split())}",
                flush=True,
            )
    print(f"\nRight tool: {right} of {len(questions)}")


if __name__ == "__main__":
    asyncio.run(main())
