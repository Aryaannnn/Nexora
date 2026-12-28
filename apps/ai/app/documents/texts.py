"""The text of the documents. Only this service reads and writes it."""

from typing import Any, Protocol

from pymongo import ASCENDING
from pymongo.asynchronous.database import AsyncDatabase

from app.contracts import DocumentPage, DocumentText


class DocumentTexts(Protocol):
    """Every function needs the user's ID, so forgetting the owner is impossible."""

    async def save(self, user_id: str, document_id: str, pages: list[str]) -> None: ...
    async def find(
        self, user_id: str, document_id: str, first: int, limit: int
    ) -> DocumentText: ...
    async def delete(self, user_id: str, document_id: str) -> None: ...


class MongoTexts:
    def __init__(self, database: AsyncDatabase[dict[str, Any]]) -> None:
        self._pages = database["document_pages"]
        self._has_index = False

    async def save(self, user_id: str, document_id: str, pages: list[str]) -> None:
        """Replaces what an earlier try may have left."""
        if not self._has_index:
            keys = ("userId", "documentId", "number")
            await self._pages.create_index([(key, ASCENDING) for key in keys])
            self._has_index = True
        await self.delete(user_id, document_id)
        owner = {"userId": user_id, "documentId": document_id}
        await self._pages.insert_many(
            {"_id": f"{document_id}:{number}", **owner, "number": number, "text": text}
            for number, text in enumerate(pages, 1)
        )

    async def find(
        self, user_id: str, document_id: str, first: int, limit: int
    ) -> DocumentText:
        owner = {"userId": user_id, "documentId": document_id}
        total = await self._pages.count_documents(owner)
        found = self._pages.find({**owner, "number": {"$gte": first}})
        rows = await found.sort("number", ASCENDING).limit(limit).to_list()
        pages = [DocumentPage(number=row["number"], text=row["text"]) for row in rows]
        return DocumentText(total=total, pages=pages)

    async def delete(self, user_id: str, document_id: str) -> None:
        await self._pages.delete_many({"userId": user_id, "documentId": document_id})
