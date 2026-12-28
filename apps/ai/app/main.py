from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

import httpx2 as httpx
from fastapi import FastAPI
from pymongo import AsyncMongoClient

from app.api.chat import chat_router
from app.api.documents import documents_router
from app.api.health import health_router
from app.api.status import status_router
from app.clients.tasks_api import TasksApi
from app.core.config import Settings
from app.core.errors import register_error_handlers
from app.core.health import Dependency
from app.core.logging import configure_logging
from app.core.ollama import OllamaClient
from app.core.request_context import RequestContextMiddleware
from app.documents.reading import DocumentReader
from app.documents.texts import DocumentTexts, MongoTexts
from app.tools.calculate import Calculate
from app.tools.current_time import CurrentTime
from app.tools.draft_email import DraftEmail
from app.tools.study_plan import MakeStudyPlan
from app.tools.tasks import AddTask, CompleteTask, ListTasks
from app.tools.toolbox import Toolbox
from app.tools.weather import Weather


def create_app(
    dependencies: list[Dependency],
    ollama: OllamaClient,
    chat_model: str,
    toolbox: Toolbox,
    service_secret: str,
    reader: DocumentReader,
    texts: DocumentTexts,
) -> FastAPI:
    """Builds the app from its dependencies, so tests can supply fakes."""
    app = FastAPI(title="AI service", docs_url="/docs", redoc_url=None)
    app.add_middleware(RequestContextMiddleware)
    register_error_handlers(app)
    app.include_router(health_router(dependencies))
    app.include_router(status_router(ollama, chat_model))
    app.include_router(chat_router(ollama, chat_model, toolbox, service_secret))
    app.include_router(documents_router(reader, texts, service_secret))
    return app


def create_production_app() -> FastAPI:
    """Connects real services. Uvicorn calls this at startup."""
    settings = Settings()
    configure_logging(settings.log_level)

    # Connects on first use, so the service can start before MongoDB is ready.
    mongo: AsyncMongoClient[dict[str, object]] = AsyncMongoClient(
        settings.mongodb_uri.get_secret_value(), serverSelectionTimeoutMS=900
    )
    database = mongo[settings.mongodb_database]

    # One client for the whole service, so connections are reused.
    ollama_http = httpx.AsyncClient(base_url=settings.ollama_url, timeout=5)
    # A separate client, so that nothing meant for Ollama can go to the internet.
    weather_http = httpx.AsyncClient(timeout=10)
    api_http = httpx.AsyncClient(base_url=settings.api_url, timeout=8)
    tasks = TasksApi(api_http)

    @asynccontextmanager
    async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
        yield  # The app runs here. What follows happens at shutdown.
        await ollama_http.aclose()
        await weather_http.aclose()
        await api_http.aclose()
        await mongo.close()

    app = create_app(
        dependencies=[Dependency("mongodb", lambda: database.command("ping"))],
        ollama=OllamaClient(ollama_http),
        chat_model=settings.ollama_chat_model,
        toolbox=Toolbox(
            [
                *(Calculate(), CurrentTime(), Weather(weather_http)),
                *(ListTasks(tasks), AddTask(tasks), CompleteTask(tasks)),
                *(DraftEmail(), MakeStudyPlan()),
            ]
        ),
        service_secret=settings.ai_service_secret.get_secret_value(),
        reader=DocumentReader(settings.documents_dir),
        texts=MongoTexts(database),
    )
    app.router.lifespan_context = lifespan
    return app
