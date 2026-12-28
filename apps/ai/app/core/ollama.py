import httpx2 as httpx


class ModelNotDownloadedError(Exception):
    """Ollama is running, but it does not have the model we need."""


class OllamaClient:
    """Talks to Ollama, the program that runs AI models on this computer.

    Milestone 3 adds chat here. Nothing else in the service needs to know Ollama's
    addresses or message format, so replacing it would mean changing this file only.
    """

    def __init__(self, http: httpx.AsyncClient) -> None:
        # The HTTP client is passed in. Tests give one that never uses the network.
        self._http = http

    async def ping(self) -> None:
        """Raises an error if Ollama is not running."""
        response = await self._http.get("/api/version")
        response.raise_for_status()

    async def require_model(self, name: str) -> None:
        """Raises an error if the model has not been downloaded."""
        response = await self._http.get("/api/tags")  # Lists downloaded models.
        response.raise_for_status()
        downloaded = {model["name"] for model in response.json()["models"]}
        if _with_tag(name) not in downloaded:
            raise ModelNotDownloadedError(f"Run: ollama pull {name}")


def _with_tag(name: str) -> str:
    """Ollama treats "some-model" as "some-model:latest"."""
    return name if ":" in name else f"{name}:latest"
