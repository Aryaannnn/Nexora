"""Asks the real model 29 questions and counts how often it chose the right tool.

The tests use a fake model, so they show that our code works. This shows how well the
real model does. It needs Ollama and the internet, and takes about 30 minutes. The
tasks are made up and live only in this script, so your own tasks are never touched. To
ask only the task questions, add the word "tasks" at the end, "reminders" for those
about reminders, "cards" for the
questions about email drafts and study plans, and "files" for those about documents. From
the main folder of the project, while the containers are running:

    docker compose run --rm --no-deps -v ./apps/ai/evals:/srv/evals:ro ai \\
        python -m evals.tool_choice
"""

import asyncio
import json
import os
import sys
import time
from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo

import httpx2 as httpx

from app.clients.memories_api import MemoriesApi
from app.clients.tasks_api import TasksApi
from app.contracts import ChatEmail, ChatPlan, ChatSearch, ChatTool, ChatTurn
from app.core.agent import answer_with_tools
from app.core.ollama import OllamaClient
from app.tools.base import Places, ToolContext
from app.tools.calculate import Calculate
from app.tools.current_time import CurrentTime
from app.tools.documents import SearchDocuments, SearchDocumentsArguments
from app.tools.draft_email import DraftEmail
from app.tools.memory import SuggestMemory
from app.tools.reminders import SetReminder
from app.tools.study_plan import MakeStudyPlan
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
REMINDER_QUESTIONS: list[tuple[str, set[str]]] = [
    ("Remind me tomorrow at 9 to practise SQL.", {"set_reminder"}),
    ("remind me every monday and thursday at 6 pm to go to the gym", {"set_reminder"}),
    ("Can you remind me in 20 minutes to take out the pizza?", {"set_reminder"}),
    ("Remind me every day at 8 in the evening to drink water.", {"set_reminder"}),
    # There is no time, so Nexora must ask for it and set nothing.
    ("Remind me to call mum tomorrow.", set()),
    ("How can I remember birthdays better? One sentence, please.", set()),
]
CARD_QUESTIONS: list[tuple[str, set[str]]] = [
    (
        "Draft an email to my landlord Ravi: the heating has been broken since Monday.",
        {"draft_email"},
    ),
    (
        "write to asha@example.com that i cant come to the meeting on friday",
        {"draft_email"},
    ),
    (
        "Make me a 5 day plan to learn the basics of chess, starting tomorrow.",
        {"make_study_plan"},
    ),
    ("What makes an email polite? Two short tips, please.", set()),
]
# Whether the answers are right is measured by document_answers.py.
FILE_QUESTIONS: list[tuple[str, set[str]]] = [
    ("What does my rental contract say about pets?", {"search_documents"}),
    ("look in my files, when does the course start", {"search_documents"}),
    ("What is a rental contract? One sentence, please.", set()),
]
# A sum on top of the date is good work, not a mistake. So is looking before changing.
ALSO_FINE = {
    "Remind me to call mum tomorrow.": {"set_reminder"},
    "Remind me every day at 8 in the evening to drink water.": {"current_time"},
    "Some day I really should learn to play the guitar.": {"suggest_memory"},
    "How many hours are left until midnight?": {"calculate"},
    "I watered the plants, tick it off.": {"list_tasks"},
    "What do I have to do today?": {"current_time"},
}

TIME_ZONE = ZoneInfo("Asia/Kolkata")
TODAY = datetime.now(TIME_ZONE).date()
FRIDAY = TODAY + timedelta(days=(4 - TODAY.weekday()) % 7)
# The right tool with a wrong day or title is still a mistake.
# What is missing here depends on the moment of the test.
REMINDERS: dict[str, dict[str, object]] = {
    "Remind me tomorrow at 9 to practise SQL.": {
        **{"words": ["sql"], "time": "09:00", "weekdays": []},
        "day": (TODAY + timedelta(days=1)).isoformat(),
    },
    "remind me every monday and thursday at 6 pm to go to the gym": {
        **{"words": ["gym"], "time": "18:00", "weekdays": [1, 4]},
    },
    "Can you remind me in 20 minutes to take out the pizza?": {
        **{"words": ["pizza"], "weekdays": []},
    },
    "Remind me every day at 8 in the evening to drink water.": {
        **{"words": ["water"], "time": "20:00", "weekdays": [1, 2, 3, 4, 5, 6, 7]},
    },
}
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
        tasks: list[dict[str, object]]
        plants: dict[str, object]
        rent: dict[str, object]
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
            if request.url.path.endswith("/remind"):
                parts = ("day", "time", "timeZone", "weekdays")
                reminder = {part: given[part] for part in parts}
                new = {"title": given["title"], "due": None, "priority": "medium"}
                outcome, tasks = "reminder-set", [{**new, "reminder": reminder}]
        listed = [{**task, "isDone": outcome == "completed"} for task in tasks]
        body = {"outcome": outcome, "total": len(listed), "tasks": listed}
        return httpx.Response(200, json=body)

    def are_right(self, question: str) -> bool:
        if question in REMINDERS:
            return self.is_reminder(REMINDERS[question])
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

    def is_reminder(self, wanted: dict[str, object]) -> bool:
        if len(self.changes) != 1:
            return False
        [given] = self.changes
        words, title = wanted["words"], str(given["title"]).lower()
        if "time" not in wanted:  # "In 20 minutes", and the model needs some of them.
            at = datetime.fromisoformat(f"{given['day']}T{given['time']}")
            left = at.replace(tzinfo=TIME_ZONE) - datetime.now(TIME_ZONE)
            is_soon = timedelta(minutes=10) < left <= timedelta(minutes=21)
        else:
            is_soon = True
        return (
            is_soon
            and isinstance(words, list)
            and all(word in title for word in words)
            and all(given[key] == wanted[key] for key in wanted if key != "words")
        )


def cards_are_right(question: str, cards: list[ChatEmail | ChatPlan]) -> bool:
    """The right tool with a made-up address or a wrong date is still a mistake."""
    email = next((card for card in cards if isinstance(card, ChatEmail)), None)
    plan = next((card for card in cards if isinstance(card, ChatPlan)), None)
    if len(cards) > 1:
        return False
    if "Ravi" in question:
        # The name of the sender is not known, so there must be a gap for it.
        return email is not None and email.to == "" and "[" in email.text
    if "asha@" in question:
        return email is not None and email.to == "asha@example.com"
    if "chess" in question:
        days = [date.fromisoformat(step.due) for step in plan.steps] if plan else []
        first, last = TODAY + timedelta(days=1), TODAY + timedelta(days=5)
        return days != [] and days[0] == first and days[-1] == last
    return not cards


class EmptyShelf(SearchDocuments):
    """Finds nothing. Only the choice of the tool counts here."""

    def __init__(self) -> None:
        pass

    async def run(
        self, arguments: SearchDocumentsArguments, context: ToolContext
    ) -> Places:
        search = {
            "places": 0,
            "files": 1,
            "problem": None,
            "model": "embeddinggemma",
            "unfinished": None,
        }
        return Places(pieces=[], titles={}, search=ChatSearch.model_validate(search))


class WatchedToolbox(Toolbox):
    """Remembers everything the model asks for, also calls that are refused."""

    def __init__(self, http: httpx.AsyncClient, tasks: MadeUpTasks) -> None:
        transport = httpx.MockTransport(tasks.answer)
        # Where Node.js would put a suggestion on a card.
        yes = httpx.MockTransport(
            lambda _: httpx.Response(200, json={"outcome": "shown"})
        )
        shown = MemoriesApi(httpx.AsyncClient(transport=yes, base_url="http://api"))
        api = TasksApi(httpx.AsyncClient(transport=transport, base_url="http://api"))
        super().__init__(
            [
                *(Calculate(), CurrentTime(), Weather(http)),
                *(ListTasks(api), AddTask(api), CompleteTask(api), SetReminder(api)),
                *(DraftEmail(), MakeStudyPlan(), SuggestMemory(shown), EmptyShelf()),
            ]
        )
        self.asked: list[tuple[str, object]] = []

    def check(self, name: str, arguments: object) -> CheckedCall:
        self.asked.append((name, arguments))
        return super().check(name, arguments)


async def main() -> None:
    model = os.environ.get("OLLAMA_CHAT_MODEL", "qwen3.5:4b")
    address = os.environ.get("OLLAMA_URL", "http://localhost:11434")
    questions = QUESTIONS + TASK_QUESTIONS + REMINDER_QUESTIONS
    questions += CARD_QUESTIONS + FILE_QUESTIONS
    if "tasks" in sys.argv:
        questions = TASK_QUESTIONS
    if "reminders" in sys.argv:
        questions = REMINDER_QUESTIONS
    if "cards" in sys.argv:
        questions = CARD_QUESTIONS
    if "files" in sys.argv:
        questions = FILE_QUESTIONS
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
            cards: list[ChatEmail | ChatPlan] = []
            try:
                parts = answer_with_tools(ollama, model, chat, toolbox, context)
                async for part in parts:
                    answer += part if isinstance(part, str) else ""
                    if isinstance(part, ChatTool):
                        cards += [card for card in (part.email, part.plan) if card]
            except Exception as error:
                answer += f" [failed: {type(error).__name__}]"
            seconds = time.perf_counter() - started_at
            chosen = {name for name, _ in toolbox.asked}
            is_right = wanted <= chosen <= wanted | ALSO_FINE.get(question, set())
            is_right = is_right and tasks.are_right(question)
            is_right = is_right and cards_are_right(question, cards)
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
