# 3. Our own tool loop, and what may leave the computer

**Status:** accepted, December 2026

## Context

Nexora should calculate, know the date and look up the weather. A small model does these badly on its own, or not at all. The weather can only come from the internet, and until now nothing left the computer.

## Decision

- Python runs the loop itself, without LangChain. It is short, and it shows how tools work.
- The model only asks. Our code checks every tool name and every argument before anything runs.
- Weather comes from Open-Meteo: free for non-commercial use, and without a key.
- Only a short place name may leave the computer, never the chat. The code refuses anything with digits, symbols or more than six words.
- Tools only look things up. A tool that changes something will need its own decision, and a question to the user first.

## Consequences

- Open-Meteo learns which places someone asks about, and sees their internet address. The home page says so.
- The model writes the place name, so in theory it could put other short words there. The limits keep that small, and the card in the chat shows exactly what was sent.
- Text in a tool result cannot do harm by itself, because no tool can change or send anything else.
- An answer with a tool needs at least two calls to the model, so it is slower.
