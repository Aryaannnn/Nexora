# 9. A receipt for every answer

**Status:** accepted, December 2026

## Context

Nexora says that it runs on your computer. People should be able to check that for each answer, without reading logs or trusting the model.

## Decision

- **One door in each service.** In Python, only `apps/ai/app/core/outgoing.py` opens connections. In Node.js, only `apps/api/src/shared/outgoing.ts` calls `fetch`. A test in each service reads all other files and fails if one of them sends requests itself.
- Python may contact two internet addresses, both of Open-Meteo. The door checks the full address, the method, the names of the parameters and the headers. The list of Node.js is empty. Redirects are refused, and so are cookies.
- Settings for proxies are ignored, because a proxy would see everything.
- **Our code records, never the model.** The record is kept next to the request while it runs. The model has no tool for it, and it is not part of the chat that the model reads.
- A request is written down before it goes. So "Stop" in the middle cannot hide it. If no connection was made, the record says that the data was not sent.
- Node.js collects the record after each answer, also after "Stop" or a failure. It adds what it knows itself: which tasks really changed, and what it refused.
- **Three states.** Blue: nothing left. Amber: something left. Grey: not known, because the record is missing or a connection failed. Without grey, a crash would look like good news.
- A try that gave no answer keeps its receipt at the question. Only the newest one is kept, and editing the question removes it.
- **No private text.** The receipt has names of tools, counts and the IDs of files. The page looks up the name of a file when you open the receipt, so the name of a deleted file is gone from it.
- The receipt says what was tried and refused. It does not say who caused it, because we cannot know that.

## What it cannot prove

- What other programs do: the browser, Windows, Docker, or Ollama itself. If a model with a local name really runs in the cloud, Ollama says so in its answer, and the receipt turns amber. We believe Ollama there.
- What Open-Meteo does with a place name, and that it sees your internet address.
- Work outside an answer, such as reading a new file.
- Connections to MongoDB do not go through the door. In our Docker setup it runs on this computer. If you enter another address in `.env`, your chats are stored there.
- That the code itself was not changed. It is a record by Nexora about Nexora. To check from outside, use a firewall or a network monitor.
- That the answer is right.

## What we measured

The real model (qwen3.5:4b) got four questions, and we compared the record with what really happened: a sum, the weather, a question about a file, and a file with a hidden instruction.

| Test                                         | Result |
| -------------------------------------------- | ------ |
| The record is right about the four questions | 4 of 4 |

This test is small. The model did not try to follow the hidden instruction, so only the automated tests show that such a step is refused.

## Consequences

- A new tool that needs the internet needs a line in the list, a word in the contract and a sentence in the page. That is on purpose.
- Records are kept in memory for the last 100 answers. If the AI service restarts during an answer, that receipt is grey.
