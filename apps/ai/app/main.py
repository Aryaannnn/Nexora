import asyncio
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from pymongo import AsyncMongoClient

from app.api.chat import chat_router
from app.api.documents import documents_router
from app.api.health import health_router
from app.api.jobs import jobs_router
from app.api.memories import memories_router
from app.api.speech import speech_router
from app.api.status import status_router
from app.clients.memories_api import MemoriesApi
from app.clients.tasks_api import TasksApi
from app.core.config import Settings
from app.core.errors import register_error_handlers
from app.core.health import Dependency
from app.core.logging import configure_logging
from app.core.ollama import OllamaClient
from app.core.outgoing import internet_client, local_client
from app.core.request_context import RequestContextMiddleware
from app.documents.embeddings import Embedder
from app.documents.piece_store import MongoPieces, PieceStore
from app.documents.preparing import ChatActivity, Preparer
from app.documents.search import DocumentSearch
from app.documents.texts import DocumentTexts, MongoTexts
from app.jobs.queue import Jobs, RedisJobs
from app.speech.listening import Listener
from app.speech.speaking import Speaker
from app.tools.calculate import Calculate
from app.tools.current_time import CurrentTime
from app.tools.documents import SearchDocuments
from app.tools.draft_email import DraftEmail
from app.tools.memory import SuggestMemory
from app.tools.reminders import SetReminder
from app.tools.study_plan import MakeStudyPlan
from app.tools.tasks import AddTask, CompleteTask, ListTasks
from app.tools.toolbox import Toolbox
from app.tools.weather import Weather

logger = logging.getLogger("app")


def create_app(
    dependencies: list[Dependency],
    ollama: OllamaClient,
    chat_model: str,
    toolbox: Toolbox,
    service_secret: str,
    texts: DocumentTexts,
    pieces: PieceStore,
    embedding_model: str,
    listener: Listener,
    speaker: Speaker,
    jobs: Jobs,
) -> FastAPI:
    """Builds the app from its dependencies, so tests can supply fakes."""
    activity = ChatActivity()
    embedder = Embedder(ollama, embedding_model)
    preparer = Preparer(pieces, texts, embedder)
    search = DocumentSearch(pieces, embedder)
    toolbox = toolbox.with_tool(SearchDocuments(search, pieces, embedding_model))

    @asynccontextmanager
    async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
        work = asyncio.create_task(prepare_store(pieces))
        yield  # The app runs here. What follows happens at shutdown.
        work.cancel()
        await asyncio.wait([work])
        await listener.spare.release()

    app = FastAPI(title="AI service", docs_url="/docs", redoc_url=None, lifespan=lifespan)
    app.add_middleware(RequestContextMiddleware)
    register_error_handlers(app)
    app.include_router(health_router(dependencies))
    app.include_router(status_router(ollama, chat_model, embedding_model, jobs))
    app.include_router(
        jobs_router(jobs, activity, ollama, embedding_model, service_secret)
    )
    app.include_router(speech_router(listener, speaker, service_secret))
    app.include_router(memories_router(embedder, service_secret))
    app.include_router(chat_router(ollama, chat_model, toolbox, service_secret, activity))
    app.include_router(
        documents_router(
            texts=texts,
            preparer=preparer,
            pieces=pieces,
            search=search,
            activity=activity,
            embedding_model=embedding_model,
            secret=service_secret,
        )
    )
    return app


async def prepare_store(pieces: PieceStore) -> None:
    """Tries until MongoDB is there. The word search needs these indexes."""
    while True:
        try:
            return await pieces.prepare()
        except Exception as error:
            fields = {"error": type(error).__name__}
            logger.warning("indexes not ready yet", extra={"fields": fields})
            await asyncio.sleep(5)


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
    ollama_http = local_client(settings.ollama_url, timeout=5)
    # A separate client, so that nothing meant for Ollama can go to the internet.
    weather_http = internet_client(timeout=10)
    api_http = local_client(settings.api_url, timeout=8)
    tasks = TasksApi(api_http)
    jobs = RedisJobs(settings)

    app = create_app(
        dependencies=[Dependency("mongodb", lambda: database.command("ping"))],
        ollama=OllamaClient(ollama_http),
        chat_model=settings.ollama_chat_model,
        toolbox=Toolbox(
            [
                *(Calculate(), CurrentTime(), Weather(weather_http)),
                *(ListTasks(tasks), AddTask(tasks), CompleteTask(tasks)),
                SetReminder(tasks),
                *(DraftEmail(), MakeStudyPlan(), SuggestMemory(MemoriesApi(api_http))),
            ]
        ),
        service_secret=settings.ai_service_secret.get_secret_value(),
        texts=MongoTexts(database),
        pieces=MongoPieces(database, settings.ollama_embedding_model),
        embedding_model=settings.ollama_embedding_model,
        listener=Listener(settings.speech_model_dir),
        speaker=Speaker(settings.voice_model_dir),
        jobs=jobs,
    )
    work = app.router.lifespan_context

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        async with work(app):  # The background work ends before its connections do.
            yield
        await ollama_http.aclose()
        await weather_http.aclose()
        await api_http.aclose()
        await jobs.close()
        await mongo.close()

    app.router.lifespan_context = lifespan
    return app
