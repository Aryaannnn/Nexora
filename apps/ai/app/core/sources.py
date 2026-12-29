"""Links an answer to the places in the person's files that it uses.

The model only writes numbers, such as [1]. Everything else is made here: which place a
number means, the quote, and whether the number is real at all.
"""

import re
from collections.abc import Iterator
from uuid import UUID

from app.contracts import ChatSource
from app.documents.piece_store import Piece
from app.documents.search import all_words, important_words
from app.tools.base import Places

QUOTE_LETTERS = 240

_NUMBERS = r"\[\s*\d{1,3}(?:\s*[,;]\s*\d{1,3})*\s*\]"
_CITATION = re.compile(rf"[ ]*{_NUMBERS}")
# The beginning of a citation, at the end of a text that is still growing.
_MAYBE_CITATION = re.compile(r"[ ]*(?:\[[\d,; ]{0,20})?$")
_SENTENCE_BREAK = re.compile(r"(?<=[.!?])\s+")
# Where a sentence with a number ends. A list that follows still belongs to it.
_CLAIM_END = re.compile(r"[.!?]\s|\n\s*\n(?=[^\s*\-\d])")


class Sources:
    """The places that the model got to read for one answer. Each has a fixed number."""

    def __init__(self) -> None:
        self._pieces: list[Piece] = []
        self._used: set[int] = set()

    def __bool__(self) -> bool:
        return bool(self._pieces)

    def __contains__(self, number: int) -> bool:
        return 1 <= number <= len(self._pieces)

    def documents(self) -> list[str]:
        """The files that these places come from."""
        return [piece.document_id for piece in self._pieces]

    def show(self, places: Places, room: int) -> tuple[str, int, int]:
        """The text for the model, how many places are in it, and the room that is left.

        Room is counted in bytes, because scripts that need more bytes for a letter also
        need more tokens.
        """
        blocks: list[str] = []
        for piece in places.pieces:
            known = next((n for n, one in self._numbered() if one.id == piece.id), None)
            if known:
                blocks.append(f"[{known}] You have this text already.")
                continue
            # Numbers in the file itself, as in science, must not look like ours.
            text = re.sub(r"\[([\d\s,;]+)\]", r"(\1)", piece.text)
            size = len(text.encode())
            if size > room:
                break
            room -= size
            self._pieces.append(piece)
            title = " ".join(places.titles.get(piece.document_id, "a file").split())
            head = f"[{len(self._pieces)}] {title}, page {piece.page}:"
            blocks.append(f"{head}\n<<<\n{text}\n>>>")
        return "\n\n".join(blocks), len(blocks), room

    def is_used(self, number: int) -> bool:
        return number in self._used

    def use(self, number: int, claim: str, question: str) -> ChatSource:
        """The source for a number, with the quote that fits this claim best."""
        self._used.add(number)
        piece = self._pieces[number - 1]
        return ChatSource(
            type="source",
            number=number,
            document_id=UUID(piece.document_id),
            page=piece.page,
            quote=best_quote(piece.text, claim, question),
        )

    def use_all(self, question: str) -> Iterator[ChatSource]:
        """For a plan or a draft, which has no room for numbers."""
        for number, _piece in self._numbered():
            if not self.is_used(number):
                yield self.use(number, "", question)

    def _numbered(self) -> Iterator[tuple[int, Piece]]:
        return enumerate(self._pieces, 1)


class Citations:
    """Reads along while the answer is written. Real numbers become sources, and all
    others disappear before anybody sees them.
    """

    def __init__(self, sources: Sources, question: str) -> None:
        self._sources = sources
        self._question = question
        self._shown = ""
        self._held = ""
        # New sources whose sentence is not finished yet: where it begins, and the quote.
        self._open: dict[int, tuple[int, str]] = {}

    def feed(self, text: str) -> Iterator[str | ChatSource]:
        self._held += text
        while match := _CITATION.search(self._held):
            yield from self._show(self._held[: match.start()])
            self._held = self._held[match.end() :]
            yield from self._cite(match.group())
        # "[1" could become a citation. It waits here until that is clear.
        waiting = _MAYBE_CITATION.search(self._held)
        cut = waiting.start() if waiting else len(self._held)
        ready, self._held = self._held[:cut], self._held[cut:]
        yield from self._show(ready)

    def end(self) -> Iterator[str | ChatSource]:
        ready, self._held = self._held.rstrip(" "), ""
        yield from self._show(ready)
        yield from self._improve(is_end=True)

    def _show(self, text: str) -> Iterator[str | ChatSource]:
        if text:
            self._shown += text
            yield text
            yield from self._improve()

    def _improve(self, is_end: bool = False) -> Iterator[ChatSource]:
        """In "According to the handbook [1], dogs are welcome", the claim comes after
        the number. So when the sentence is finished, its quote is chosen once more.
        """
        for number, (start, quote) in [*self._open.items()]:
            claim = self._shown[start:]
            end = _CLAIM_END.search(claim, claim.find(f"[{number}]"))
            if not end and not is_end:
                continue
            del self._open[number]
            claim = re.sub(_NUMBERS, "", claim[: end.start()] if end else claim)
            source = self._sources.use(number, claim, self._question)
            if source.quote != quote:
                yield source  # The same number again replaces the first one.

    def _cite(self, written: str) -> Iterator[str | ChatSource]:
        # In code, "[0]" is a place in a list. So is "items[0]" when nothing was read.
        is_part_of_word = written[0] == "[" and self._shown[-1:].isalnum()
        if self._is_in_code() or (is_part_of_word and not self._sources):
            yield from self._show(written)
            return
        numbers = dict.fromkeys(int(number) for number in re.findall(r"\d+", written))
        real = [number for number in numbers if number in self._sources]
        claim = last_sentence(self._shown)
        for number in real:
            if not self._sources.is_used(number):
                source = self._sources.use(number, claim, self._question)
                if not claim.endswith((".", "!", "?")):
                    start = len(self._shown.rstrip()) - len(claim)
                    self._open[number] = (start, source.quote)
                yield source  # Before its number, so that Stop never leaves one out.
        if real:
            space = " " if written[0] == " " else ""
            yield from self._show(space + "".join(f"[{number}]" for number in real))

    def _is_in_code(self) -> bool:
        if self._shown.count("```") % 2:
            return True
        line = self._shown.rsplit("\n", 1)[-1]
        return line.replace("```", "").count("`") % 2 == 1


def last_sentence(text: str) -> str:
    """What was said just before a number: the claim that its source must support."""
    line = re.sub(_NUMBERS, "", text).rstrip().rsplit("\n", 1)[-1]
    return _SENTENCE_BREAK.split(line)[-1].strip(" -*#")


def best_quote(text: str, claim: str, question: str) -> str:
    """The sentence of the piece that shares most words with the claim, word for word.

    Some answers begin with "According to the handbook [1]". Then the question decides.
    """
    candidates: list[str] = []
    for sentence in _SENTENCE_BREAK.split(" ".join(text.split())):
        part = ""
        for word in sentence.split(" "):
            if part and len(part) + len(word) >= QUOTE_LETTERS:
                candidates.append(f"{part}…")
                part = ""
            part = f"{part} {word}".strip()[:QUOTE_LETTERS]
        candidates.append(part)
    in_claim, in_question = important_words(claim), important_words(question)

    def shared(candidate: str) -> tuple[int, int]:
        words = all_words(candidate)
        return len(in_claim & words), len(in_question & words)

    return max(candidates, key=shared) or "…"
