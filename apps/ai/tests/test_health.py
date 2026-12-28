import asyncio
import json
from pathlib import Path

from fastapi.testclient import TestClient
from jsonschema import Draft202012Validator

from app.core.health import Dependency, check_health
from tests.helpers import build_app

SCHEMAS = Path(__file__).resolve().parents[3] / "packages" / "contracts" / "schemas"


async def works() -> None:
    return None


async def fails() -> None:
    raise ConnectionError("cannot reach mongo.internal:27017")


async def freezes() -> None:
    await asyncio.sleep(60)


def client(*dependencies: Dependency) -> TestClient:
    return TestClient(build_app(*dependencies))


def test_live_does_not_depend_on_anything() -> None:
    response = client(Dependency("mongodb", fails)).get("/health/live")
    assert response.status_code == 200


def test_ready_matches_the_shared_contract() -> None:
    response = client(Dependency("mongodb", works)).get("/health/ready")
    assert response.status_code == 200
    assert response.json()["status"] == "ok"

    schema = json.loads((SCHEMAS / "health-report.schema.json").read_text())
    Draft202012Validator(schema).validate(response.json())


def test_ready_is_503_when_database_is_down_and_hides_the_reason() -> None:
    response = client(Dependency("mongodb", fails)).get("/health/ready")
    assert response.status_code == 503
    assert response.json()["checks"][0]["status"] == "down"
    assert "mongo.internal" not in response.text


def test_frozen_dependency_is_given_up_on() -> None:
    report = asyncio.run(check_health([Dependency("mongodb", freezes)], time_limit=0.02))
    assert report.checks[0].status == "down"
