"""Downloads the speech model, once. Nexora itself never downloads anything.

From the main folder of the project:

    docker compose run --rm speech-model

It always takes the same version, and compares each file with its fingerprint. A file that
is there already and right is not downloaded again.
"""

import hashlib
import sys
import urllib.request
from pathlib import Path

MODEL = "Systran/faster-whisper-small"
VERSION = "536b0662742c02347bc0e980a01041f333bce120"
# SHA-256 of each file, as Hugging Face lists it.
FILES = {
    "config.json": "b55496ac7940a7ae47d2c01eab40edfd8701feec1229d9cce3b40014383fb828",
    "model.bin": "3e305921506d8872816023e4c273e75d2419fb89b24da97b4fe7bce14170d671",
    "tokenizer.json": "fb7b63191e9bb045082c79fd742a3106a12c99513ab30df4a0d47fa6cb6fd0ab",
    "vocabulary.txt": "34ce3fe1c5041027b3f8d42912270993f986dbc4bb34cf27f951e34a1e453913",
}
PIECE = 1024 * 1024


def fingerprint(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as file:
        while piece := file.read(PIECE):
            digest.update(piece)
    return digest.hexdigest()


def download(address: str, expected: str, folder: Path) -> None:
    """Puts one file into the folder, but only if it is the right one."""
    name = address.rsplit("/", 1)[-1]
    target = folder / name
    if target.is_file() and fingerprint(target) == expected:
        print(f"{name}: is there already")
        return
    unfinished = folder / f"{name}.part"
    with urllib.request.urlopen(
        f"https://huggingface.co/{address}", timeout=60
    ) as source:
        with unfinished.open("wb") as file:
            while piece := source.read(PIECE):
                file.write(piece)
                print(f"\r{name}: {file.tell() / 1e6:.0f} MB", end="", flush=True)
    print()
    if fingerprint(unfinished) != expected:
        unfinished.unlink()
        sys.exit(f"{name} is not the file that we expected. Nothing was changed.")
    unfinished.replace(target)


def main() -> None:
    folder = Path(sys.argv[1])
    for name, expected in FILES.items():
        download(f"{MODEL}/resolve/{VERSION}/{name}", expected, folder)
    print("The speech model is ready.")


if __name__ == "__main__":
    main()
