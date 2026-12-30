"""Says the sentences of one answer. Runs as a program of its own.

The sentences come in through stdin, and the sound goes out through stdout, sentence by
sentence. Both are only in memory. As with transcribe.py, this program cannot write files,
gets no secrets, and opens no connections. It is started by speaking.py.

espeak-ng turns the words into sounds, written as letters, and Kokoro turns those into a
voice. espeak-ng is a separate program with its own licence, GPL 3. It gets the same
limits as this one, because Linux hands them on.
"""

import base64
import json
import re
import subprocess
import sys
from pathlib import Path
from typing import Any

sys.path.append(str(Path(__file__).parents[2]))
from app.speech.safety import limit, stay_offline  # noqa: E402

RATE = 24_000
PAUSE_SECONDS = 0.2
MOST_SOUNDS = 500  # Kokoro takes at most 510 at once.
MAX_BYTES = 2_000_000
VOICES = {"en": "af_heart.bin", "hi": "hf_beta.bin"}
MODEL = "model_quantized.onnx"
SOUNDS = "tokenizer.json"
FILES = (MODEL, SOUNDS, *VOICES.values())
ESPEAK = {"en": "en-us", "hi": "hi"}

# espeak-ng and Kokoro write some sounds in different ways. This is the same list as in
# misaki (https://github.com/hexgrad/misaki, Apache 2.0), which Kokoro learned with. The
# order matters.
SPELLING = {
    "en": (
        *(("ʔˌn\u0329", "ʔn"), ("ʔn\u0329", "ʔn"), ("a^ɪ", "I"), ("a^ʊ", "W")),
        *(("d^ʒ", "ʤ"), ("e^ɪ", "A"), ("t^ʃ", "ʧ"), ("ɔ^ɪ", "Y"), ("ə^l", "ᵊl")),
        *(("ʲo", "jo"), ("ʲə", "jə"), ("ʲ", ""), ("ɚ", "əɹ"), ("e", "A"), ("r", "ɹ")),
        *(("x", "k"), ("ç", "k"), ("ɐ", "ə"), ("ɬ", "l"), ("\u0303", "")),
        *(("o^ʊ", "O"), ("ɜːɹ", "ɜɹ"), ("ɜː", "ɜɹ"), ("ɪə", "iə"), ("ː", "")),
        *(("o", "ɔ"), ("ɾ", "T"), ("ʔ", "t")),
    ),
    "hi": (
        *(("a^ɪ", "I"), ("a^ʊ", "W"), ("r.", "ɽ"), ("d^z", "ʣ"), ("d^ʒ", "ʤ")),
        *(("e^ɪ", "A"), ("o^ʊ", "O"), ("ə^ʊ", "Q"), ("s^s", "S"), ("t^s", "ʦ")),
        *(("t^ʃ", "ʧ"), ("ɔ^ɪ", "Y"), ("-", "")),
    ),
}
PAUSES = ",;:!?.—…।"
PARTS = re.compile(rf"[^{PAUSES}]+|[{PAUSES}]+")
# "3.5" and "10:30" and "1,000" are one word, not a place for a pause.
IN_NUMBERS = re.compile(rf"(?<=\d)[{PAUSES}](?=\d)")
PLACEHOLDERS = {mark: chr(0xE000 + at) for at, mark in enumerate(PAUSES)}
# In espeak-ng, "[[...]]" is not text but a list of sounds.
BRACKETS = str.maketrans("[]", "  ")


def say(event: dict[str, str]) -> None:
    sys.stdout.buffer.write(json.dumps(event).encode() + b"\n")
    sys.stdout.buffer.flush()


def sounds_of(text: str, language: str) -> str:
    """The sounds of a sentence, with its commas and full stops. Kokoro pauses there."""
    text = IN_NUMBERS.sub(lambda found: PLACEHOLDERS[found[0]], text)
    written = ""
    for part in PARTS.findall(text):
        if part[0] in PAUSES:
            written = written.rstrip() + ("." if part[0] == "।" else part[0]) + " "
        elif part.strip():
            for mark, placeholder in PLACEHOLDERS.items():
                part = part.replace(placeholder, mark)
            written += spell(part.translate(BRACKETS), language) + " "
    return written.strip()


def spell(words: str, language: str) -> str:
    # The words go through stdin. Other programs can see what is on a command line.
    program = ["espeak-ng", "-v", ESPEAK[language], "-b", "1", "-q", "--ipa", "--tie=^"]
    done = subprocess.run(  # noqa: S603 - a fixed command, without a shell.
        [*program, "--stdin"], input=words.encode(), capture_output=True, check=True
    )
    # It writes "(en)" where it changes the language in the middle.
    sounds = re.sub(r"\([a-z-]+\)", "", " ".join(done.stdout.decode().split()))
    for theirs, ours in SPELLING[language]:
        sounds = sounds.replace(theirs, ours)
    if language == "en":
        sounds = re.sub(r"(\S)\u0329", r"ᵊ\1", sounds)
    return sounds.replace("^", "").replace("\u0329", "")


def pieces(numbers: list[int], space: int) -> list[list[int]]:
    """Cuts between two words if a sentence has more sounds than Kokoro can take."""
    cut = []
    while len(numbers) > MOST_SOUNDS:
        spaces = [at for at in range(1, MOST_SOUNDS) if numbers[at] == space]
        end = spaces[-1] if spaces else MOST_SOUNDS
        cut.append(numbers[:end])
        numbers = numbers[end:]
    return [*cut, numbers]


class Voice:
    def __init__(self, folder: Path, threads: int) -> None:
        # Here and not above, so that the limits are set before these are loaded.
        import numpy as np
        import onnxruntime

        options = onnxruntime.SessionOptions()
        options.intra_op_num_threads = threads
        options.inter_op_num_threads = 1
        # Threads that wait let others work, above all the chat model.
        options.add_session_config_entry("session.intra_op.allow_spinning", "0")
        self.model = onnxruntime.InferenceSession(
            str(folder / MODEL), options, providers=["CPUExecutionProvider"]
        )
        known = json.loads((folder / SOUNDS).read_text(encoding="utf-8"))
        self.numbers: dict[str, int] = known["model"]["vocab"]
        self.styles = {
            language: np.fromfile(folder / name, "<f4").reshape(-1, 1, 256)
            for language, name in VOICES.items()
        }

    def speak(self, text: str, language: str) -> bytes:
        """24 kHz, one channel, 16 bit. Empty if there is nothing that one can say."""
        import numpy as np

        sounds = sounds_of(text, language)
        numbers = [self.numbers[one] for one in sounds if one in self.numbers]
        if not any(letter.isalpha() for letter in sounds):
            return b""
        parts: list[Any] = []
        for piece in pieces(numbers, self.numbers[" "]):
            style = self.styles[language]
            given = {
                "input_ids": np.array([[0, *piece, 0]], np.int64),
                "style": style[min(len(piece), len(style) - 1)],
                "speed": np.array([1.0], np.float32),
            }
            parts.append(self.model.run(None, given)[0].reshape(-1))
        parts.append(np.zeros(int(PAUSE_SECONDS * RATE), np.float32))
        loud = np.clip(np.concatenate(parts), -1, 1) * 32767
        return bytes(loud.astype("<i2").tobytes())


def main() -> None:
    folder, megabytes, seconds, threads = sys.argv[1:]
    limit(int(megabytes), int(seconds), int(threads))
    stay_offline()
    if not all((Path(folder) / name).is_file() for name in FILES):
        return say({"type": "failed", "reason": "model-missing"})
    try:
        sentences = json.loads(sys.stdin.buffer.read(MAX_BYTES))
        voice = Voice(Path(folder), int(threads))
        for sentence in sentences:
            if sound := voice.speak(sentence["text"], sentence["language"]):
                say({"type": "sound", "sound": base64.b64encode(sound).decode()})
        say({"type": "done"})
    except MemoryError:
        say({"type": "failed", "reason": "too-hard"})


if __name__ == "__main__":
    main()
