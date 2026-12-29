import httpx2 as httpx

from app.contracts import ToolMemoryOutcome, ToolSuggestMemory


class MemoriesApi:
    """Asks Node.js to put a suggestion on a card. It has no address to save a memory."""

    def __init__(self, http: httpx.AsyncClient) -> None:
        self._http = http

    async def suggest(
        self, request: ToolSuggestMemory, signed_pass: str
    ) -> ToolMemoryOutcome:
        response = await self._http.post(
            "/internal/memories/suggest",
            json=request.model_dump(by_alias=True),
            headers={"authorization": f"Bearer {signed_pass}"},
        )
        response.raise_for_status()
        return ToolMemoryOutcome.model_validate_json(response.content)
