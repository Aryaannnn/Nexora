# Nexora

A personal AI assistant that runs on your own computer

A personal assistant with long-term memory, document answers with sources, and tools that ask before they act.

**Status: milestone 2 of 12, accounts, in progress.** You can register, log in, stay logged in and log out. Chat and AI features come in later milestones.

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
2. Create the secret that signs login tokens. This command writes it into `.env` without showing it, and leaves an existing one alone. It needs Node.js; without it, type at least 32 random characters after `ACCESS_TOKEN_SECRET=` yourself.

   ```bash
   node -e "const fs=require('fs');fs.writeFileSync('.env',fs.readFileSync('.env','utf8').replace(/^ACCESS_TOKEN_SECRET=$/m,'ACCESS_TOKEN_SECRET='+require('crypto').randomBytes(32).toString('base64url')))"
   ```

3. Download the chat model named in `.env`. With 8 GB of memory, change it to `qwen3.5:2b` first.

   ```bash
   ollama pull qwen3.5:4b
   ```

4. Start everything:

   ```bash
   docker compose up --build --wait --remove-orphans
   ```

5. Open <http://localhost:5173> and create an account. If something does not work, <http://localhost:5173/status> names what is missing and how to fix it.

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

You need Node.js 22.24 or later, and [uv](https://docs.astral.sh/uv/) for Python. The API tests use MongoDB, in separate databases whose names end in `_test`. They never touch your own data.

```bash
npm ci
docker compose up mongodb --wait
npm run lint
npm run typecheck
npm test
npm run test:ai
```

## Change a shared data shape

1. Edit the schema in `packages/contracts/schemas`.
2. Run `npm run contracts:generate`.
3. Commit the schema together with the generated files.

The login shapes are generated for TypeScript only, because the Python service must never handle passwords.

CI fails if the generated files do not match the schemas.

## Accounts

- Passwords are stored as scrypt hashes, never as text.
- A login lasts 7 days, or until you log out. It is not extended by using the app.
- The page holds an access token, in memory only, that works for 15 minutes. To get the next one it uses a refresh token, kept in a cookie that scripts cannot read.
- Each refresh token works once. If an old one is used again, someone may have copied it, so that login ends.
- Logging out works at once, because every request checks that the login still exists.
- After 5 failed logins for one email from one network address, further attempts must wait 15 minutes.
- One network address can create 5 accounts per hour.

## Decisions

Short notes on why things are the way they are: [docs/decisions](docs/decisions).
