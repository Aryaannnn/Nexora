# 11. A memory that only you write

**Status:** accepted, December 2026

## Context

Nexora should later know a few facts about you. A memory lasts for a long time and would reach many answers, so a wrong or planted one does more harm than a wrong sentence in one chat. So first comes the part that you control, without any AI.

## Decision

- Node.js owns the memories, in the collection `memories`. Every query includes the user's ID. The data shapes are generated for TypeScript only, and the AI service has no code, address or tool for them.
- Nothing is saved by itself. That is why the switch can be on from the beginning.
- "Off" is enforced by the API, not only by the page. It refuses adding, editing and pausing. Reading, downloading and deleting always work, because "off" must never lock people out of their own data.
- One memory has at most 300 characters, and a person has at most 200. All of them must stay readable for a person. The API counts after adding and takes the new one back if it is too many, so two requests at once cannot exceed the limit for good.
- The API refuses text that looks like a secret: names such as "password is", known beginnings of keys, card numbers with a correct check digit, and long random codes. The answer names the kind and never repeats the text.
- "Delete all" has an address of its own, `POST /memories/delete-all`. A program that forgets the ID in `DELETE /memories/:id` then deletes nothing.
- The file for the download is made in the browser, from a fresh list.

## Consequences

- The check for secrets knows only typical forms, mostly in English. It misses "the word for my mail is sunshine" and refuses some harmless text. The page says so. It is a safety net, not a promise.
- Deleting removes the record. Until MongoDB uses the space again, traces can remain in its files on the disk, as with every database. A copy that you made of the Docker volume keeps what was in it.
- The setting of the switch stays after "Delete all". It contains no text.
- Memories are stored as plain text. Whoever can use your Windows account can read them. The AI container is in the same private network as the database, so only our code keeps it away from them, not a separate database login.
- When answers start to use memories, paused ones and the switch must be checked in Node.js, before anything is sent to Python. [Note 12](0012-memories-in-answers.md) describes how.
