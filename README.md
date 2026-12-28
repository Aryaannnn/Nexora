# AI Personal Assistant

A personal assistant with long-term memory, document answers with sources, and tools that ask before they act.

**Status: milestone 1 of 12, foundation.** The services start, check each other and report their health. Login, chat and AI features come in later milestones.

## How it fits together

| Part             | Folder               | Job                                                              |
| ---------------- | -------------------- | ---------------------------------------------------------------- |
| React app        | `apps/web`           | Everything the user sees                                         |
| Node.js API      | `apps/api`           | Accounts, data, permissions. The only service browsers can reach |
| AI service       | `apps/ai`            | Prompts, tools, memory and retrieval, in Python                  |
| Shared contracts | `packages/contracts` | Data shapes that both languages must follow                      |

MongoDB stores the data. Ollama runs the AI models on your own computer. Nothing here needs a paid service.

## Start it

You need [Docker Desktop](https://docs.docker.com/get-started/get-docker/) and [Ollama](https://ollama.com/download).

1. Copy `.env.example` to a new file called `.env`.
2. Download the chat model named in `.env`. With 8 GB of memory, change it to `qwen3.5:2b` first.

   ```bash
   ollama pull qwen3.5:4b
   ```

3. Start everything:

   ```bash
   docker compose up --build --wait --remove-orphans
   ```

4. Open <http://localhost:5173>. The page names anything that is missing and how to fix it.

| To do this                     | Run                                   |
| ------------------------------ | ------------------------------------- |
| Follow the logs                | `docker compose logs --follow api ai` |
| Stop everything                | `docker compose down`                 |
| Stop and delete all local data | `docker compose down --volumes`       |

Changes inside the `src` and `app` folders appear at once. After changing a package file or `.env`, run the start command again.

**On Linux without Docker Desktop:** containers cannot reach Ollama at its usual address. Set `OLLAMA_HOST=172.17.0.1` for the Ollama service and restart it. Avoid `0.0.0.0`, which opens Ollama to your whole network.

### With 8 GB of memory

Run only MongoDB in Docker, and the rest directly. You need Node.js 22.24 or later and [uv](https://docs.astral.sh/uv/).

```bash
npm ci
docker compose up mongodb --wait
```

Then use one terminal for each of these:

```bash
npm run dev:ai
npm run dev:api
npm run dev:web
```

## Run the checks

You need Node.js 22.24 or later, and [uv](https://docs.astral.sh/uv/) for Python.

```bash
npm ci
npm run lint
npm run typecheck
npm test
npm run test:ai
```

## Change a shared data shape

1. Edit the schema in `packages/contracts/schemas`.
2. Run `npm run contracts:generate`.
3. Commit the schema together with the generated files.

CI fails if the generated files do not match the schemas.

## Decisions

Short notes on why things are the way they are: [docs/decisions](docs/decisions).
