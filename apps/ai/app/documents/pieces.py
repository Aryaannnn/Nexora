"""Cuts the text of a page into pieces that overlap a little.

An embedding describes one piece of text. If the piece is a whole page, the embedding is
a blur of many topics. If it is a single sentence, it lacks context. A piece never goes
over the end of a page, so its page number is always exact.
"""

import re

PIECE_LETTERS = 900  # About 150 words.
OVERLAP_LETTERS = 150  # So that what stands at a cut is complete in one of the two.

# From the best place to cut to the worst: a paragraph, a sentence, a line, a word.
_ENDS = [
    re.compile(end) for end in (r"\n\s*\n", r"[.!?…।。！？]\s+|[。！？]", r"\n", r"\s")
]


def cut(text: str) -> list[str]:
    pieces: list[str] = []
    start = 0
    while start < len(text):
        end = _end_of_piece(text, start)
        if piece := text[start:end].strip():
            pieces.append(piece)
        if end >= len(text):
            break
        start = _start_of_next(text, end)
    return pieces


def _end_of_piece(text: str, start: int) -> int:
    limit = start + PIECE_LETTERS
    if limit >= len(text):
        return len(text)
    # Not too early, or the pieces would become tiny.
    earliest = start + PIECE_LETTERS // 2
    for end in _ENDS:
        places = [match.end() for match in end.finditer(text, earliest, limit)]
        if places:
            return places[-1]
    return limit  # One endless word, or a language without spaces.


def _start_of_next(text: str, end: int) -> int:
    """Goes back a little, to the beginning of a sentence or at least of a word."""
    start = end - OVERLAP_LETTERS
    for before in (_ENDS[1], _ENDS[3]):
        if match := before.search(text, start, end - 1):
            return match.end()
    return start
