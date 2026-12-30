import asyncio
import base64
import json
import shutil
import sys
import time
from collections.abc import Sequence
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from app.contracts import SpokenSentence, VoiceDone, VoiceFailed, VoiceSound
from app.speech import safety, speak
from app.speech.speak import MOST_SOUNDS, pieces, sounds_of
from app.speech.speaking import Event, Speaker, understand
from tests.helpers import SECRET, build_app

HEADERS = {"authorization": f"Bearer {SECRET}"}
HELLO = SpokenSentence(text="My blue house.", language="en")
SOUND = base64.b64encode(b"\x01\x00" * 100).decode()
TOO_HARD = VoiceFailed(type="failed", reason="too-hard")
line = json.dumps({"type": "sound", "sound": SOUND})
says = f"import json; print({line!r}, flush=True);"
done = "print(json.dumps({'type': 'done'}))"


def program(code: str) -> tuple[str, ...]:
    return (sys.executable, "-I", "-c", code)


def hear(speaker: Speaker, sentences: Sequence[SpokenSentence] = (HELLO,)) -> list[Event]:
    async def collect() -> list[Event]:
        return [event async for event in speaker.speak(sentences)]

    return asyncio.run(collect())


def test_the_real_program_says_that_the_voice_is_missing(tmp_path: Path) -> None:
    missing = VoiceFailed(type="failed", reason="model-missing")
    assert hear(Speaker(tmp_path)) == [missing]


def test_a_broken_voice_is_not_a_crash(tmp_path: Path) -> None:
    for name in speak.FILES:
        (tmp_path / name).write_text("{}")
    assert hear(Speaker(tmp_path)) == [TOO_HARD]


def test_each_sentence_comes_as_soon_as_it_is_ready(tmp_path: Path) -> None:
    code = f"{says} import time; time.sleep(30)"

    async def first() -> float:
        started_at = time.perf_counter()
        events = Speaker(tmp_path, program=program(code)).speak([HELLO])
        assert await anext(events) == VoiceSound(type="sound", sound=SOUND)
        await events.aclose()  # And Stop does not wait for the rest.
        return time.perf_counter() - started_at

    assert asyncio.run(first()) < 10


def test_the_program_gets_the_sentences_and_no_secrets(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("AI_SERVICE_SECRET", SECRET)
    code = (
        "import base64,json,os,sys; given=json.load(sys.stdin);"
        "text=json.dumps([given, sorted(os.environ), sys.argv]).encode();"
        "print(json.dumps({'type': 'sound', 'sound': base64.b64encode(text).decode()}));"
        + done
    )
    sound, end = hear(Speaker(tmp_path, program=program(code)))
    assert isinstance(sound, VoiceSound)
    given, environment, arguments = json.loads(base64.b64decode(sound.sound))
    assert given == [{"text": "My blue house.", "language": "en"}]
    assert "ORT_DISABLE_TELEMETRY" in environment
    assert "AI_SERVICE_SECRET" not in environment
    assert "blue" not in " ".join(arguments)  # Other programs can see these.
    assert end == VoiceDone(type="done")


@pytest.mark.skipif(sys.platform == "win32", reason="the limits are from Linux")
def test_a_program_that_it_starts_has_the_same_limits(tmp_path: Path) -> None:
    """espeak-ng is started by our program, so it must not be able to do more."""
    save = f"open({str(tmp_path / 'words')!r}, 'w').write('words')"
    online = "import socket; socket.create_connection(('127.0.0.1', 9), 1)"
    code = f"""
import base64, importlib.util, json, subprocess, sys
spec = importlib.util.spec_from_file_location("safety", {safety.__file__!r})
rules = importlib.util.module_from_spec(spec)
spec.loader.exec_module(rules)
rules.limit(500, 5, 1)
rules.stay_offline()
def last_line(code):
    done = subprocess.run([sys.executable, "-I", "-c", code], capture_output=True)
    return done.stderr.decode().strip().splitlines()[-1]
text = json.dumps([last_line({save!r}), last_line({online!r})]).encode()
print(json.dumps({{"type": "sound", "sound": base64.b64encode(text).decode()}}))
"""
    sound = hear(Speaker(tmp_path, program=program(code)))[0]
    assert isinstance(sound, VoiceSound)
    saved, connected = json.loads(base64.b64decode(sound.sound))
    assert "File too large" in saved
    assert "PermissionError" in connected


def test_a_program_that_never_ends_is_stopped(tmp_path: Path) -> None:
    slow = Speaker(tmp_path, seconds=0.5, program=program("import time; time.sleep(60)"))
    started_at = time.perf_counter()
    assert hear(slow) == [TOO_HARD]
    assert time.perf_counter() - started_at < 10


def test_stop_ends_the_program(tmp_path: Path) -> None:
    mark = tmp_path / "finished"
    code = f"{says} import time; time.sleep(2); open({str(mark)!r}, 'w').close()"

    async def stop() -> None:
        events = Speaker(tmp_path, program=program(code)).speak([HELLO])
        await anext(events)
        await events.aclose()
        await asyncio.sleep(2.5)

    asyncio.run(stop())
    assert not mark.exists()


@pytest.mark.parametrize(
    "line",
    [b"", b"{", b"[]", b'{"type": "sound"}', b'{"type": "sound", "sound": ""}']
    + [b'{"type": "failed", "reason": "My blue house"}', b'{"type": "new"}'],
)
def test_strange_output_is_a_problem(line: bytes) -> None:
    assert understand(line) == TOO_HARD


def test_the_address_gives_the_sound_and_logs_none_of_the_words(
    tmp_path: Path, caplog: pytest.LogCaptureFixture
) -> None:
    speaker = Speaker(tmp_path, program=program(says + done))
    client = TestClient(build_app(speaker=speaker), headers=HEADERS)
    with caplog.at_level("DEBUG"):
        response = client.post(
            "/internal/speech/aloud", json={"sentences": [HELLO.model_dump()]}
        )
    assert [json.loads(line) for line in response.text.splitlines()] == [
        {"type": "sound", "sound": SOUND},
        {"type": "done"},
    ]
    written = " ".join(str(vars(record)) for record in caplog.records)
    assert "answer read aloud" in written
    assert "blue" not in written
    assert SOUND not in written


def test_the_address_refuses_everything_else() -> None:
    client = TestClient(build_app())
    path = "/internal/speech/aloud"
    good = {"sentences": [HELLO.model_dump()]}
    assert client.post(path, json=good).status_code == 401
    for bad in (
        [],
        [{"text": "Hola", "language": "es"}],
        [{"text": "", "language": "en"}],
    ):
        response = client.post(path, json={"sentences": bad}, headers=HEADERS)
        assert response.status_code == 422


@pytest.fixture
def plain_espeak(monkeypatch: pytest.MonkeyPatch) -> list[str]:
    """An espeak-ng that gives the words back, and a list of what it was given."""
    given: list[str] = []

    def run(command: list[str], **options: bytes) -> SimpleNamespace:
        assert not any("house" in part for part in command)
        given.append(options["input"].decode())
        return SimpleNamespace(stdout=options["input"])

    monkeypatch.setattr("app.speech.speak.subprocess.run", run)
    return given


def test_pauses_stay_where_the_sentence_has_them(plain_espeak: list[str]) -> None:
    assert sounds_of("a house, a cat!", "hi") == "a house, a cat!"
    assert sounds_of("घर।", "hi") == "घर."
    plain_espeak.clear()
    # Not in the middle of a number, and nobody can write sounds for espeak-ng.
    sounds_of("3.5 at 10:30, 1,000 [[h@l'oU]]", "hi")
    assert [part.strip() for part in plain_espeak] == ["3.5 at 10:30", "1,000   h@l'oU"]


def test_a_very_long_sentence_is_cut_between_words() -> None:
    space = 16
    numbers = ([5] * 99 + [space]) * 13
    parts = pieces(numbers, space)
    assert [one for part in parts for one in part] == numbers
    assert all(len(part) <= MOST_SOUNDS for part in parts)
    assert all(part[0] == space for part in parts[1:])
    assert [len(part) for part in pieces([5] * 1200, space)] == [500, 500, 200]


@pytest.mark.skipif(not shutil.which("espeak-ng"), reason="needs espeak-ng")
def test_the_real_espeak_writes_sounds_that_kokoro_knows() -> None:
    assert sounds_of("Good morning! I found two tasks.", "en") == (
        "ɡˈʊd mˈɔɹnɪŋ! I fˈWnd tˈu tˈæsks."
    )
    assert sounds_of("नमस्ते!", "hi") == "nəmˈʌsteː!"
    assert "ɽ" in sounds_of("पढ़ाई", "hi")
