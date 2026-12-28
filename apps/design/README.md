# Nexora design preview

Every screen of Nexora with sample data. Use it to try the design and to copy finished screens into the real app in `apps/web`, one milestone at a time. Nothing here talks to the API, and nothing is saved.

## Start it

```bash
cd apps/design
npm install
npm run dev
```

Open <http://localhost:5174>. The real app keeps port 5173, so both can run together.

`npm run build` makes one file, `dist/index.html`, that opens in any browser. The microphone works only on localhost or HTTPS, not in a file opened from disk.

## Folders

| Folder           | What is inside                                                       |
| ---------------- | -------------------------------------------------------------------- |
| `src/app`        | The frame: sidebar, phone navigation, switching screens              |
| `src/components` | Shared parts: orb, particles, buttons, dialogs, short messages       |
| `src/features`   | One folder per screen                                                |
| `src/services`   | The only two files that would talk to the outside: answers and voice |
| `src/data`       | Types, sample data and the store with every action                   |
| `src/index.css`  | All colours, named by purpose                                        |

## What is real and what is prepared

| Real                                                 | Prepared                        |
| ---------------------------------------------------- | ------------------------------- |
| Microphone level, and noticing when you stop talking | What you said, and every answer |
| The computer's own voice reading the answer          | Waveform while Nexora speaks    |
| Editing, deleting, undo, search, file picking        | Reading and indexing of files   |
| All animations and settings of the look              | Numbers in Analytics            |

## Connect it to the real app

The screens call functions in `src/data/store.ts`. In `apps/web`, those become TanStack Query hooks. The design stays the same.

| Screen    | Replace                                          | With                                                        | Milestone      |
| --------- | ------------------------------------------------ | ----------------------------------------------------------- | -------------- |
| Chat      | `streamAnswer` in `services/assistant.ts`        | `POST /api/v1/conversations/:id/messages`, read as a stream | 3              |
| Tasks     | `saveTask`, `deleteTask`                         | `/api/v1/tasks`                                             | 4              |
| Tools     | `setTool`                                        | `/api/v1/tools`                                             | 4              |
| Documents | `addDocuments`, `deleteDocument`                 | `/api/v1/documents`                                         | 5              |
| Memory    | `saveMemory`, `deleteMemory`, `keepContext`      | `/api/v1/memories`                                          | 6              |
| Analytics | `messagesPerDay`, `toolUse`                      | `/api/v1/usage`                                             | 11             |
| Voice     | The two places marked REAL APP in `use-voice.ts` | A WebSocket to Python: faster-whisper, Ollama, Piper        | Voice, after 6 |

Rules that keep it safe:

- The browser talks only to the Node.js API, never to Python or Ollama.
- Answers stay Markdown. Never turn on raw HTML in `react-markdown`.
- Keep `RequireSession` around every screen except login, register and status.
