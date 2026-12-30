# 6. Every file is read in a process of its own

**Status:** accepted, December 2026. Since [note 16](0016-a-queue-for-background-work.md), a worker with a queue reads the files. The rules for the files themselves still hold.

## Context

People add PDF, TXT and MD files, and Nexora needs their text with page numbers. A PDF is a complicated format, and a file from the internet can be broken on purpose: 4 MB can unpack to gigabytes. Reading takes seconds or minutes, and the computer may be switched off in between. We want no paid services, and no extra programs such as Redis.

## Decision

- Node.js owns the files and their records. Python reads the files and owns the text. Both containers share one private Docker volume, and Python can only read it.
- A file is stored under a random ID. Its real name is only a label in the database, so a name can never lead to another folder.
- Node.js counts the bytes as they arrive and looks inside: a PDF must begin like one, and a text must be valid UTF-8. What the browser claims is not trusted.
- The waiting list is the collection of documents itself. Files are read one after another. After a restart, a file that was being read waits again. After three broken tries it fails, so that a bad file cannot keep the service busy forever. If the AI service is just not running, that does not count as a try.
- Python starts a small program for each file. It may use 512 MB of memory and 2 minutes, gets no secrets, and knows nothing about the database. If it crashes, only that file fails.
- The record is written before the file gets its final place, and is removed after everything else. So after a restart nothing is left without a record.
- We read PDFs with [pypdfium2](https://github.com/pypdfium2-team/pypdfium2), which contains PDFium, the PDF engine of Chrome. Both have permissive licences (Apache-2.0 and BSD-3-Clause), which suit a public project. PyMuPDF is also good, but its AGPL licence would put strict conditions on everyone who runs Nexora as a service.

## Consequences

- The text of a document is data. It is shown as plain text, and never as HTML or as instructions.
- This works with one copy of the API. With several, two could disagree after a restart.
- Without Docker on Windows there is no memory limit, only the time limit.
- The program for a file still runs as the same user as the AI service, in the same container. It is kept apart, but it is not a perfect prison.
- Scanned pages have no text. Reading them needs OCR, which we do not have yet.
- The licence texts come with the installed package. Whoever passes on a built image passes them on too.
