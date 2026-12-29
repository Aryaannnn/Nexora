from typing import Annotated

from pydantic import Field, StringConstraints

from app.contracts import ChatSearch
from app.documents.piece_store import PieceStore
from app.documents.search import DocumentSearch
from app.tools.base import Arguments, Places, Tool, ToolContext, ToolError

PLACES = 4


class SearchDocumentsArguments(Arguments):
    question: Annotated[
        str,
        StringConstraints(strip_whitespace=True, min_length=1, max_length=300),
        Field(description="What to look for, as a full question that makes sense alone."),
    ]


class SearchDocuments(Tool[SearchDocumentsArguments]):
    """The same search as on the Documents page. It only reads."""

    name = "search_documents"
    description = (
        "Searches the files that the user uploaded. Use it when the answer could be in "
        "their files: documents, notes, contracts, handbooks."
    )
    arguments = SearchDocumentsArguments
    max_seconds = 60  # The search model may have to be loaded first.

    def __init__(self, search: DocumentSearch, store: PieceStore, model: str) -> None:
        self._search = search
        self._store = store
        self._model = model

    def describe(self, arguments: SearchDocumentsArguments) -> str:
        question = " ".join(arguments.question.split())
        return question if len(question) <= 200 else f"{question[:199]}…"

    async def run(
        self, arguments: SearchDocumentsArguments, context: ToolContext
    ) -> Places:
        allowed = context.documents
        if allowed is None:
            raise ToolError("The documents cannot be searched now.")
        document_id = str(allowed.document_id) if allowed.document_id else None
        found = await self._search.find(allowed.user_id, arguments.question, document_id)
        pieces = found.pieces[:PLACES]
        ids = {piece.document_id for piece in pieces}
        unfinished = allowed.unfinished.model_dump() if allowed.unfinished else None
        search = {
            **{"places": len(pieces), "files": allowed.files, "unfinished": unfinished},
            **{"problem": found.problem, "model": self._model},
        }
        return Places(
            pieces=pieces,
            titles=await self._store.titles(allowed.user_id, ids),
            search=ChatSearch.model_validate(search),
        )
