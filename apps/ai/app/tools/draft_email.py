"""Writes an email draft on a card. There is no code here, or anywhere, to send one."""

from typing import Annotated

from pydantic import BeforeValidator, Field, StringConstraints

from app.contracts import ChatEmail
from app.tools.base import Arguments, Card, Tool, ToolContext
from app.tools.tasks import empty_if_missing


class DraftEmailArguments(Arguments):
    recipient: Annotated[
        str,
        BeforeValidator(empty_if_missing),
        Field(
            max_length=254,
            description="The email address, only if the user wrote it. Never guess it.",
        ),
    ] = ""
    subject: Annotated[
        str,
        StringConstraints(strip_whitespace=True, min_length=1, max_length=200),
        Field(description="A short subject"),
    ]
    text: Annotated[
        str,
        StringConstraints(strip_whitespace=True, min_length=1, max_length=4000),
        Field(
            description="The whole email as plain text, at most 200 words. Use "
            "[brackets] for every detail that the user did not give."
        ),
    ]


class DraftEmail(Tool[DraftEmailArguments]):
    name = "draft_email"
    description = (
        "The only way to give the user an email. Always use it when they want an email "
        "drafted, written or changed, also without an address. It shows a draft that "
        "they can edit, copy or open in their own mail app. Sends nothing."
    )
    arguments = DraftEmailArguments

    def describe(self, arguments: DraftEmailArguments) -> str:
        return " ".join(arguments.subject.split())

    async def run(self, arguments: DraftEmailArguments, context: ToolContext) -> Card:
        # The model likes to put a name here. Node.js also removes an address that the
        # person never wrote, because it knows the whole chat.
        recipient = arguments.recipient if "@" in arguments.recipient else ""
        email = ChatEmail(
            to=recipient,
            subject=self.describe(arguments),
            text=arguments.text,
        )
        return Card(email, "The draft is on a card. Nothing was sent.")
