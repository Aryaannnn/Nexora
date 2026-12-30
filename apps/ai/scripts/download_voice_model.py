"""Downloads the voice that reads answers aloud, once. See download_speech_model.py.

From the main folder of the project:

    docker compose run --rm voice-model

Kokoro has the licence Apache 2.0.
"""

import sys
from pathlib import Path

from download_speech_model import download

MODEL = "onnx-community/Kokoro-82M-v1.0-ONNX"
VERSION = "1939ad2a8e416c0acfeecc08a694d14ef25f2231"
# SHA-256 of each file, and where it is.
FILES = {
    "fbae9257e1e05ffc727e951ef9b9c98418e6d79f1c9b6b13bd59f5c9028a1478": (
        "onnx/model_quantized.onnx"
    ),
    "d583ccff3cdca2f7fae535cb998ac07e9fcb90f09737b9a41fa2734ec44a8f0b": (
        "voices/af_heart.bin"
    ),
    "cd83ae0bb9b2e4e4fb92b4973bd8d1822ca0036d3c498bf4fc89aa8e33917cc7": (
        "voices/hf_beta.bin"
    ),
    "77a02c8e164413299b4b4c403b14f8e0e1c1b727db4d46a09d6327b861060a34": "tokenizer.json",
}


def main() -> None:
    folder = Path(sys.argv[1])
    for expected, path in FILES.items():
        download(f"{MODEL}/resolve/{VERSION}/{path}", expected, folder)
    print("The voice is ready.")


if __name__ == "__main__":
    main()
