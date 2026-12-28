# 1. Two backend services

**Status:** accepted, December 2026

## Context

The assistant needs ordinary application work (accounts, permissions, storage) and AI work (prompts, retrieval, tools). One FastAPI service could do both at our expected traffic.

## Decision

Node.js owns accounts, data and permissions. Python owns everything that involves a model. Browsers can reach only Node.js.

## Consequences

- Code that handles model output never sees passwords or Google credentials.
- Each service can be scaled, deployed and restarted alone. If the AI service fails, login and history still work.
- We pay for this with a network hop, two test setups and two deployments.
- The two languages could disagree about data shapes. We prevent that by generating both sides from the same JSON Schemas.
