from fastapi.testclient import TestClient

from tests.helpers import build_app


def test_unknown_address_uses_the_shared_error_shape() -> None:
    response = TestClient(build_app()).get("/nope")
    assert response.status_code == 404
    assert response.json() == {
        "code": "NOT_FOUND",
        "message": "Not Found",
        "requestId": response.headers["x-request-id"],
    }


def test_unexpected_errors_hide_their_details() -> None:
    app = build_app()

    @app.get("/bug")
    async def bug() -> None:
        raise RuntimeError("password is hunter2")

    # By default the test client re-raises server errors. We want the response.
    response = TestClient(app, raise_server_exceptions=False).get(
        "/bug", headers={"x-request-id": "abcd-1234"}
    )
    assert response.status_code == 500
    assert response.json()["code"] == "INTERNAL_ERROR"
    assert response.json()["requestId"] == "abcd-1234"
    assert "hunter2" not in response.text


def test_request_id_is_kept_only_when_it_is_safe() -> None:
    client = TestClient(build_app())
    kept = client.get("/health/live", headers={"x-request-id": "abcd-1234"})
    replaced = client.get("/health/live", headers={"x-request-id": "bad id {}"})
    assert kept.headers["x-request-id"] == "abcd-1234"
    assert replaced.headers["x-request-id"] != "bad id {}"
