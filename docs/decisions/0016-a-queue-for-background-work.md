# 16. A queue for background work, and MongoDB stays the truth

**Status:** accepted, December 2026

## Context

Reading and preparing documents already worked in the background. The waiting lists were in MongoDB, a restart lost nothing, and chat went first. Four things were weak:

- Preparing ran inside the AI service, the same program that answers chats.
- There were two waiting lists, one in Node.js and one in Python. Each worked with only one copy of its service.
- A failed file was tried again every 5 seconds, three times. After that, only deleting and uploading helped.
- Nobody could see the work on the Status page.

**A queue improves little for one person on one computer.** It does not make files ready faster. The growing pauses, the button and the Status page would have been possible without it. What it does bring is a separate worker, one list, and a base for other kinds of background work.

## Decision

```mermaid
flowchart LR
  B[Browser] --> N[Node.js]
  N <-->|status, tries, who has it| M[(MongoDB: the truth)]
  N -->|put this ID in the queue| A[AI service]
  A -->|only IDs| R[(Redis: a list)]
  R --> W[Celery worker]
  W <-->|may I? how did it go?| N
  W -->|is an answer being written?| A
  W -->|text, pieces, embeddings| M
```

- **MongoDB is the truth, and Redis is only a list.** A job is the ID of a document and nothing else. Node.js looks at least every 30 seconds for unfinished documents without a job. If the queue is empty although something is unfinished, it is ordered again. So Redis saves nothing to the disk.
- **The worker asks before it begins.** Node.js reserves the document for 60 seconds and gives out a token. The worker renews this every 3 seconds. A second job for the same document gets nothing. If the worker dies, the time runs out, and the next job goes on from the last saved step.
- **Every step can run twice.** Reading replaces the text. Cutting begins by removing old pieces. An embedding is written into a piece that exists, and never adds one.
- **Tries:** after 10 seconds, 1 minute and 5 minutes. Then the page says so and offers "Try again". Saved progress sets the count back, so switching off the computer every evening does no harm. If Ollama is off or its model is missing, the file only waits. The pauses are in MongoDB, not in Celery, so they survive too.
- **Deleting while a job runs:** everything is removed at once, but the record stays, hidden, until the worker has let go. Then everything is removed once more, in case the worker saved something in between.
- **Chat goes first.** Before every group of four pieces, the worker asks the AI service whether an answer is being written, and waits until three seconds after it. Chat itself never asks the queue anything.
- **One job at a time.** New files go before preparing, because reading takes seconds. A big file makes room after a minute of work, or a few seconds after a new file has arrived.
- **A watchdog.** While testing, we switched Redis off in the middle of a job. Celery connected again, but never asked for the next job, and still looked alive. So if jobs wait and nobody works for 30 seconds, the worker ends itself, and Docker starts it again. In two tests, all files were finished 50 seconds after Redis came back.
- **Protection:** Redis has a password, no port, 64 MB, a read-only file system and a private network with only the AI service and the worker. The worker accepts only JSON, because "pickle" can run code that is hidden in a job. It takes no commands through Redis. Its log names the kind of an error and not its message, which could contain text of a document.
- **Files are seen by fewer programs.** The AI service has lost its access to the uploaded files. Only Node.js and the worker have it.

## Licences

| Program    | Licence                                                      |
| ---------- | ------------------------------------------------------------ |
| Redis 8.8  | A choice of RSALv2, SSPLv1 or AGPLv3. We use it under AGPLv3 |
| Celery 5.7 | BSD-3-Clause                                                 |
| redis-py 8 | MIT                                                          |

We run Redis unchanged, as a separate program. Valkey, a copy of Redis with the BSD licence, should work with the same code, but we have not tried it.

## What we measured

On a laptop with 16 GB and no fast graphics card, with a made-up handbook, in a separate copy of the system. One run each, so small differences mean nothing.

| What                                           | Before        | After         |
| ---------------------------------------------- | ------------- | ------------- |
| Memory of the AI service, idle                 | 85 MB         | 98 MB         |
| Memory of the worker, idle and working         | –             | 77 and 98 MB  |
| Memory of Redis                                | –             | 7 MB          |
| Handbook with 48 parts, until it can be read   | 1.0 s         | 1.5 s         |
| The same, until it can be searched             | 43 s          | 32 s          |
| First word of an answer, nothing else going on | 0.9 and 1.1 s | 0.7 and 1.0 s |
| First word while a file is being prepared      | 1.6 and 3.5 s | 1.4 and 1.4 s |

We also stopped things on purpose. A worker that was killed in the middle went on by itself after one minute. A file that was added while Redis was off was read 7 to 11 seconds after Redis came back.

## Consequences

- About 100 MB more memory, two more containers, and one more password.
- Running Nexora without Docker, as the README describes for 8 GB of memory, no longer reads new files. That needs Redis and the worker. We accept this for now.
- After a crash, up to a minute passes before the work goes on. That is the price for never having two workers at one document.
- Celery's own way of trying again is not used. It would keep the pauses in Redis.
- The number of waiting jobs on the Status page is public to everyone who can open the page. It says nothing about what the jobs are.
- Ordering still works with one copy of the API. With several, a job could be ordered twice, which does no harm.
- Reminders do not use this queue. The worker looks for them in a thread of its own, as [note 17](0017-reminders.md) explains.
- The worker does not notice changed code by itself. Run `docker compose restart worker` after a change.
