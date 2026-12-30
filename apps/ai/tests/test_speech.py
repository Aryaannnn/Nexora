import asyncio
import io
import json
import sys
import time
import wave
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.speech import safety
from app.speech.listening import Heard, Language, Listener, understand
from app.speech.spare import Spare
from app.speech.transcribe import FILES, MAX_BYTES
from tests.helpers import SECRET, build_app

SAFETY = safety.__file__
HEADERS = {"authorization": f"Bearer {SECRET}", "content-type": "audio/wav"}


def wav(seconds: float = 1, sample: int = 9000, rate: int = 16_000) -> bytes:
    """A real WAV file. A sample of 0 is silence."""
    out = io.BytesIO()
    with wave.open(out, "wb") as file:
        file.setnchannels(1)
        file.setsampwidth(2)
        file.setframerate(rate)
        one, other = (value.to_bytes(2, "little", signed=True) for value in (sample, 0))
        file.writeframes((one + other) * round(seconds * rate / 2))
    return out.getvalue()


def program(code: str) -> tuple[str, ...]:
    return (sys.executable, "-I", "-c", code)


def listen(listener: Listener, recording: bytes, language: Language = "auto") -> Heard:
    return asyncio.run(listener.listen(recording, language))


@pytest.mark.parametrize(
    ("recording", "problem"),
    [
        (wav(sample=0), "silence"),
        (wav(seconds=0.1), "silence"),
        (wav(rate=8000), "damaged"),
        (b"", "damaged"),
        (b"ID3 this is an MP3", "damaged"),
        (wav()[:30], "damaged"),
        (wav(seconds=62), "too-long"),
        (wav(), "model-missing"),
    ],
)
def test_the_real_program_says_what_is_wrong(
    tmp_path: Path, recording: bytes, problem: str
) -> None:
    assert listen(Listener(tmp_path), recording) == Heard(problem=problem)  # type: ignore[arg-type]


def test_a_broken_model_is_not_a_crash(tmp_path: Path) -> None:
    for name in FILES:
        (tmp_path / name).write_text("{}")
    assert listen(Listener(tmp_path), wav()).problem == "too-hard"


def test_the_program_gets_the_recording_and_no_secrets(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("AI_SERVICE_SECRET", SECRET)
    code = (
        "import json,os,sys; language=sys.stdin.buffer.readline().decode().strip();"
        "sound=sys.stdin.buffer.read();"
        "print(json.dumps({'text': f'{len(sound)} {language} {sorted(os.environ)}',"
        "'language': 'hi'}))"
    )
    heard = listen(Listener(tmp_path, program=program(code)), wav(), "hi")
    assert heard.text.startswith(f"{len(wav())} hi ")
    assert "HF_HUB_OFFLINE" in heard.text
    assert "ORT_DISABLE_TELEMETRY" in heard.text
    assert "SECRET" not in heard.text
    assert heard.language == "hi"
    assert list(tmp_path.iterdir()) == []


@pytest.mark.skipif(sys.platform == "win32", reason="the limits are from Linux")
def test_the_program_cannot_save_anything_or_go_online(tmp_path: Path) -> None:
    code = f"""
import ctypes, importlib.util, json, socket
spec = importlib.util.spec_from_file_location("safety", {str(SAFETY)!r})
program = importlib.util.module_from_spec(spec)
spec.loader.exec_module(program)
program.limit(500, 5, 1)
program.stay_offline()
def outcome(work):
    try:
        work()
        return "worked"
    except OSError as error:
        return type(error).__name__
def save():
    with open({str(tmp_path / "voice.wav")!r}, "wb") as file:
        file.write(b"voice")
def online():
    socket.create_connection(("127.0.0.1", 9), 1)
def native():
    if ctypes.CDLL(None).socket(2, 1, 0) == -1:
        raise PermissionError
text = " ".join(map(outcome, [save, online, native]))
print(json.dumps({{"text": text, "language": "en"}}))
"""
    heard = listen(Listener(tmp_path, program=program(code)), wav())
    assert heard.text == "OSError PermissionError PermissionError"
    assert not any(file.stat().st_size for file in tmp_path.iterdir())


def test_a_program_that_never_ends_is_stopped(tmp_path: Path) -> None:
    slow = Listener(tmp_path, seconds=0.5, program=program("import time; time.sleep(60)"))
    started_at = time.perf_counter()
    assert listen(slow, wav()).problem == "too-hard"
    assert time.perf_counter() - started_at < 10


def test_cancel_stops_the_program(tmp_path: Path) -> None:
    mark = tmp_path / "finished"
    code = f"import time; time.sleep(2); open({str(mark)!r}, 'w').close()"

    async def cancel() -> None:
        listener = Listener(tmp_path, program=program(code))
        work = asyncio.create_task(listener.listen(wav(), "auto"))
        await asyncio.sleep(0.5)
        work.cancel()
        with pytest.raises(asyncio.CancelledError):
            await work
        await asyncio.sleep(2.5)

    asyncio.run(cancel())
    assert not mark.exists()


@pytest.mark.parametrize(
    "output",
    [b"", b"{", b"[]", b'{"text": ""}', b'{"text": 5, "language": "en"}']
    + [b'{"text": "Hola", "language": "es"}', b'{"problem": "something new"}'],
)
def test_strange_output_is_a_problem(output: bytes) -> None:
    assert understand(output) == Heard(problem="too-hard")


def test_the_address_gives_the_text_and_logs_none_of_it(
    tmp_path: Path, caplog: pytest.LogCaptureFixture
) -> None:
    said = json.dumps({"text": "My blue house", "language": "en"})
    listener = Listener(tmp_path, program=program(f"print({said!r})"))
    client = TestClient(build_app(listener=listener), headers=HEADERS)
    with caplog.at_level("DEBUG"):
        response = client.post("/internal/speech?language=en", content=wav())
    assert response.json() == {
        **{"text": "My blue house", "language": "en", "problem": None}
    }
    written = " ".join(str(vars(record)) for record in caplog.records)
    assert "speech written down" in written
    assert "blue" not in written


def test_the_address_refuses_everything_else(tmp_path: Path) -> None:
    client = TestClient(build_app())
    path = "/internal/speech?language=en"
    json_type = {**HEADERS, "content-type": "application/json"}
    too_much = b"x" * (MAX_BYTES + 1)
    assert client.post(path, content=wav()).status_code == 401
    assert client.post(path, content=wav(), headers=json_type).status_code == 415
    assert client.post(path, content=too_much, headers=HEADERS).status_code == 413
    other = "/internal/speech?language=fr"
    assert client.post(other, content=wav(), headers=HEADERS).status_code == 422


def test_a_program_that_was_started_early_is_used_once(tmp_path: Path) -> None:
    code = (
        "import json,os,sys; given=sys.stdin.buffer.read();"
        "print(json.dumps({'text': f'{os.getpid()} {len(given)}', 'language': 'en'}))"
    )

    async def twice() -> list[str]:
        listener = Listener(tmp_path, program=program(code))
        await listener.prepare()
        await listener.prepare()  # One is enough.
        waiting = listener.spare._waiting
        assert waiting
        first = await listener.listen(wav(), "en")
        assert first.text.split()[0] == str(waiting.pid)
        second = await listener.listen(wav(), "en")
        return [first.text.split()[0], second.text.split()[0]]

    first, second = asyncio.run(twice())
    assert first != second  # No program ever hears two recordings.


def test_an_early_program_ends_when_nobody_needs_it(tmp_path: Path) -> None:
    async def wait() -> None:
        code = "import sys; sys.stdin.read()"
        spare = Spare(keep_seconds=0.2)
        listener = Listener(tmp_path, program=program(code), spare=spare)
        await listener.prepare()
        waiting = spare._waiting
        assert waiting
        assert waiting.returncode is None
        await asyncio.sleep(1)
        assert waiting.returncode is not None

        await listener.prepare()
        waiting = spare._waiting
        assert waiting
        await spare.release()  # Voice mode was closed.
        assert waiting.returncode is not None

        await listener.prepare()  # And one that crashed is not used.
        assert spare._waiting
        spare._waiting.kill()
        await spare._waiting.wait()
        fresh = await spare.take(program(code), {})
        assert fresh.returncode is None
        fresh.kill()
        await fresh.wait()

    asyncio.run(wait())


def test_only_our_api_can_start_programs_early(tmp_path: Path) -> None:
    listener = Listener(tmp_path, program=program("import sys; sys.stdin.read()"))
    with TestClient(build_app(listener=listener)) as client:
        path = "/internal/speech/ready"
        assert client.put(path).status_code == 401
        assert client.delete(path).status_code == 401
        assert listener.spare._waiting is None
        assert client.put(path, headers=HEADERS).status_code == 204
        assert listener.spare._waiting
        assert client.delete(path, headers=HEADERS).status_code == 204
        assert listener.spare._waiting is None
