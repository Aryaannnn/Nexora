import secrets
from collections.abc import Callable
from typing import Annotated

from fastapi import Header, HTTPException


def only_our_api(secret: str) -> Callable[[str], None]:
    """Makes a check that lets only Node.js in. It has already checked who the user is."""
    expected = f"Bearer {secret}".encode()

    def check(authorization: Annotated[str, Header()] = "") -> None:
        # An ordinary comparison stops at the first difference, and that timing leaks.
        if not secrets.compare_digest(authorization.encode(), expected):
            raise HTTPException(401, "This address is only for our own API.")

    return check
