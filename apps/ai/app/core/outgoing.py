"""The one door for web requests. Nothing else in this service may open a connection.

A client from here either reaches one service on this computer, or the internet addresses
in the list below. The door checks each request, writes down what it lets out, and refuses
the rest. A test makes sure that no other file sends requests itself.
"""

import logging
from dataclasses import dataclass
from typing import NoReturn

import httpx2 as httpx

from app.core import record
from app.core.record import DataKind, Service

logger = logging.getLogger("app.outgoing")

PLACES_URL = "https://geocoding-api.open-meteo.com/v1/search"
FORECAST_URL = "https://api.open-meteo.com/v1/forecast"


@dataclass(frozen=True)
class Allowed:
    to: Service
    what: DataKind
    parameters: frozenset[str]  # Anything else in the address is refused.


# Everything on the internet that Nexora may contact.
ALLOWED = {
    PLACES_URL: Allowed("open-meteo", "place-name", frozenset({"name", "count"})),
    FORECAST_URL: Allowed(
        "open-meteo",
        "coordinates",
        frozenset(
            {
                *("latitude", "longitude", "current", "daily"),
                *("forecast_days", "timezone"),
            }
        ),
    ),
}
# What every request says about itself. Other headers could carry something out.
HEADERS = {"host", "accept", "accept-encoding", "connection", "user-agent"}

NOT_CONNECTED = (httpx.ConnectError, httpx.ConnectTimeout, httpx.PoolTimeout)


class RefusedRequestError(httpx.RequestError):
    """The door did not let this request out, or its answer pointed somewhere else."""


class Door(httpx.AsyncBaseTransport):
    def __init__(self, way_out: httpx.AsyncBaseTransport, home: httpx.URL | None) -> None:
        self._way_out = way_out
        self._home = home  # The only service it may reach. None means the internet list.

    async def handle_async_request(self, request: httpx.Request) -> httpx.Response:
        rule = None if self._home else rule_for(request)
        if not rule and not (self._home and is_at(self._home, request.url)):
            refuse(request)
        if rule:
            record.now().sending(rule.to, rule.what)
        try:
            response = await self._way_out.handle_async_request(request)
        except NOT_CONNECTED:
            if rule:
                record.now().had_no_connection(rule.to, rule.what)
            raise
        if response.has_redirect_location:
            await response.aclose()
            refuse(request)
        if rule and "set-cookie" in response.headers:
            del response.headers["set-cookie"]  # Nobody should recognise us next time.
        return response

    async def aclose(self) -> None:
        await self._way_out.aclose()


def rule_for(request: httpx.Request) -> Allowed | None:
    address = str(request.url).partition("?")[0]
    rule = ALLOWED.get(address)
    is_fine = (
        rule is not None
        and request.method == "GET"
        and set(request.url.params) <= rule.parameters
        and {name.lower() for name in request.headers} <= HEADERS
    )
    return rule if is_fine else None


def is_at(home: httpx.URL, url: httpx.URL) -> bool:
    return (url.scheme, url.host, url.port) == (home.scheme, home.host, home.port)


def refuse(request: httpx.Request) -> NoReturn:
    record.now().refused("request", "address")
    # Without the address: it could contain private text.
    logger.error("request refused")
    raise RefusedRequestError("This address is not allowed.", request=request)


def local_client(
    address: str, timeout: float, way_out: httpx.AsyncBaseTransport | None = None
) -> httpx.AsyncClient:
    """Reaches one service on this computer. The settings check that it is one."""
    return _client(Door(way_out or new_way_out(), httpx.URL(address)), timeout, address)


def internet_client(
    timeout: float, way_out: httpx.AsyncBaseTransport | None = None
) -> httpx.AsyncClient:
    """Reaches only the addresses in the list."""
    return _client(Door(way_out or new_way_out(), None), timeout)


def new_way_out() -> httpx.AsyncBaseTransport:
    return httpx.AsyncHTTPTransport(trust_env=False)


def _client(door: Door, timeout: float, address: str = "") -> httpx.AsyncClient:
    # `trust_env` would let a setting of the computer send everything through a proxy.
    return httpx.AsyncClient(
        transport=door, base_url=address, timeout=timeout, trust_env=False
    )
