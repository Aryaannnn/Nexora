import httpx2 as httpx

from app.contracts import ChatPause, ClaimJob, DocumentJob, JobReply, ReportJob


class JobsApi:
    """For the worker: asks Node.js what to do with a document, and says how it went.

    Python never changes the record of a document. Node.js decides who may work on it.
    """

    def __init__(self, http: httpx.AsyncClient, secret: str) -> None:
        self._http = http
        self._headers = {"authorization": f"Bearer {secret}"}

    async def claim(self, document_id: str, model: str) -> DocumentJob | None:
        """None means that there is nothing to do, for example because it was deleted."""
        response = await self._http.post(
            f"/internal/jobs/{document_id}/claim",
            json=ClaimJob(model=model).model_dump(by_alias=True),
            headers=self._headers,
        )
        response.raise_for_status()
        if response.status_code == httpx.codes.NO_CONTENT:
            return None
        return DocumentJob.model_validate_json(response.content)

    async def report(self, document_id: str, report: ReportJob) -> JobReply:
        response = await self._http.post(
            f"/internal/jobs/{document_id}/report",
            json=report.model_dump(mode="json", by_alias=True),
            headers=self._headers,
        )
        response.raise_for_status()
        return JobReply.model_validate_json(response.content)


class ChatPauses:
    """For the worker: asks the AI service whether an answer is being written."""

    def __init__(self, http: httpx.AsyncClient, secret: str) -> None:
        self._http = http
        self._headers = {"authorization": f"Bearer {secret}"}

    async def is_quiet(self) -> bool:
        """The answer comes as soon as it is quiet, or after a few seconds."""
        try:
            response = await self._http.get("/internal/jobs/pause", headers=self._headers)
            response.raise_for_status()
            return ChatPause.model_validate_json(response.content).is_quiet
        except httpx.ConnectError:
            return True  # Without the AI service, nobody is getting an answer.
        except (httpx.TransportError, httpx.HTTPStatusError):
            return False
