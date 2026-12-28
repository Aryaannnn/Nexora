import logging
from http import HTTPStatus

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException

from app.contracts import ApiError
from app.core.logging import request_id_var

logger = logging.getLogger("app.errors")


def error_response(status_code: int, code: str, message: str) -> JSONResponse:
    request_id = request_id_var.get() or "unknown"
    body = ApiError(code=code, message=message, request_id=request_id)
    # by_alias writes requestId, as the shared contract requires.
    return JSONResponse(
        body.model_dump(by_alias=True),
        status_code=status_code,
        # Unexpected errors are answered outside our middleware, so set this here too.
        headers={"x-request-id": request_id},
    )


def register_error_handlers(app: FastAPI) -> None:
    """Makes every failure use the shared ApiError shape."""

    @app.exception_handler(HTTPException)
    async def http_error(_request: Request, error: HTTPException) -> JSONResponse:
        code = HTTPStatus(error.status_code).name
        return error_response(error.status_code, code, str(error.detail))

    @app.exception_handler(RequestValidationError)
    async def invalid_input(
        _request: Request, _error: RequestValidationError
    ) -> JSONResponse:
        return error_response(422, "INVALID_INPUT", "The request data is not valid.")

    @app.exception_handler(Exception)
    async def unexpected(_request: Request, error: Exception) -> JSONResponse:
        logger.error("request failed", exc_info=error)
        return error_response(500, "INTERNAL_ERROR", "Something went wrong.")
