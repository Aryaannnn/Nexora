# 2. Local AI and no paid services

**Status:** accepted, December 2026

## Context

The project must cost nothing. It is also a learning project, so each new tool should arrive when its purpose is clear.

## Decision

- Ollama runs the models, installed directly on the computer and not in Docker, so it can use the graphics chip.
- Ordinary MongoDB replaces Atlas. We will write the similarity search ourselves.
- Redis, Celery and MCP are left out until a milestone needs them. Milestone 8 added the first two, see [note 16](0016-a-queue-for-background-work.md).
- The AI service refuses to start with a remote Ollama address or a cloud model name.

## Consequences

- No bills, no API keys and no user data sent to an AI company.
- Answers are slower than from a hosted model, and small models make more mistakes. Validation and evaluation matter more.
- Automated tests use a fake Ollama, because GitHub's computers do not have a real one.
