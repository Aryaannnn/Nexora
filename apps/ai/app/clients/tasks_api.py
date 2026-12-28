import httpx2 as httpx
from pydantic import BaseModel

from app.contracts import ToolTasks


class TasksApi:
    """Asks Node.js to read or change tasks. Python never touches them in the database.

    Each request carries the signed pass of the answer. Node.js reads in the pass whose
    tasks they are, so no request ever says which user it is about.
    """

    def __init__(self, http: httpx.AsyncClient) -> None:
        self._http = http

    async def send(self, action: str, request: BaseModel, task_pass: str) -> ToolTasks:
        response = await self._http.post(
            f"/internal/tasks/{action}",
            json=request.model_dump(by_alias=True),
            headers={"authorization": f"Bearer {task_pass}"},
        )
        response.raise_for_status()
        return ToolTasks.model_validate_json(response.content)
