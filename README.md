# Nexora

A personal AI assistant that runs on your own computer. [Website](https://aryaannnn.github.io/Nexora/) and [demo with sample data](https://aryaannnn.github.io/Nexora/demo/)

A personal assistant with long-term memory, document answers with sources, and tools that ask before they act.

**Status: milestone 8 of 13 is complete, background work and reminders.** You can create an account and chat with an AI that runs on your own computer. Answers appear as they are written, with formatting, and you can stop, copy, regenerate and edit. Chats are saved. Nexora can calculate, look up the date and the weather, work with your task list, remind you, draft emails and suggest study plans. You can add documents, search in them, and ask about them in a chat: Nexora answers with numbered sources that open the right page. Every answer has a receipt that says what left your computer. Nexora can use short facts about you in its answers and suggest new ones, and only you can save, change or delete them. You can speak instead of typing, and Nexora can read its answers aloud. In voice mode you talk with it without your hands.

## How it fits together

| Part             | Folder               | Job                                                              |
| ---------------- | -------------------- | ---------------------------------------------------------------- |
| React app        | `apps/web`           | Everything the user sees                                         |
| Node.js API      | `apps/api`           | Accounts, data, permissions. The only service browsers can reach |
| AI service       | `apps/ai`            | Prompts, tools, memory and retrieval, in Python                  |
| Public website   | `apps/site`          | The first page, and a demo with sample data and no AI            |
| Shared contracts | `packages/contracts` | Data shapes that both languages must follow                      |

MongoDB stores the data. Redis holds a short list of jobs for the background worker, which is part of the AI service. Ollama runs the AI models on your own computer. Nothing here needs a paid service.

## Start it

You need [Docker Desktop](https://docs.docker.com/get-started/get-docker/) and [Ollama](https://ollama.com/download).

1. Copy `.env.example` to a new file called `.env`.
2. Create the two secrets and the password for Redis: one secret signs login tokens, the other protects the AI service. This command writes them into `.env` without showing them, and leaves existing ones alone. If you update from an older version, run it once more, because the password is new. It needs Node.js; without it, type at least 32 random letters and digits after `ACCESS_TOKEN_SECRET=`, `AI_SERVICE_SECRET=` and `REDIS_PASSWORD=` yourself, different ones for each.

   ```bash
   node -e "const fs=require('fs');let t=fs.readFileSync('.env','utf8');for(const n of ['ACCESS_TOKEN_SECRET','AI_SERVICE_SECRET','REDIS_PASSWORD']){RegExp('^'+n+'=','m').test(t)||(t+='\n'+n+'=\n');t=t.replace(RegExp('^'+n+'=\r?$','m'),()=>n+'='+require('crypto').randomBytes(32).toString('base64url'))}fs.writeFileSync('.env',t)"
   ```

3. Download the chat model named in `.env`. With 8 GB of memory, change it to `qwen3.5:2b` first. The second model, 0.6 GB, finds text in your documents by meaning.

   ```bash
   ollama pull qwen3.5:4b
   ollama pull embeddinggemma
   ```

4. If you want to speak to Nexora, download the speech model, 0.5 GB. If you want Nexora to speak, download its voice, 0.1 GB. You can also do this later.

   ```bash
   docker compose run --rm speech-model
   docker compose run --rm voice-model
   ```

5. Start everything:

   ```bash
   docker compose up --build --wait --remove-orphans
   ```

6. Open <http://localhost:5173> and create an account. If something does not work, <http://localhost:5173/status> names what is missing and how to fix it.

| To do this                                                          | Run                                          |
| ------------------------------------------------------------------- | -------------------------------------------- |
| Follow the logs                                                     | `docker compose logs --follow api ai worker` |
| Stop everything                                                     | `docker compose down`                        |
| Stop and delete all local data, also documents and the voice models | `docker compose down --volumes`              |

Changes inside the `src` and `app` folders appear at once. Only the worker needs `docker compose restart worker`. After changing a package file or `.env`, run the start command again.

**On Linux without Docker Desktop:** containers cannot reach Ollama at its usual address. Set `OLLAMA_HOST=172.17.0.1` for the Ollama service and restart it. Avoid `0.0.0.0`, which opens Ollama to your whole network.

### On your phone, with Tailscale

[Tailscale](https://tailscale.com/) connects your own devices privately. Install it on this computer and on your phone, with the same account. Then run:

```
tailscale serve --bg 5173
```

It prints an address that ends in `.ts.net`. Open it on your phone. This address also makes the microphone work. Only devices in your Tailscale network can reach it. **Do not use `tailscale funnel`:** that opens the page to the whole internet. To stop, run `tailscale serve reset`, which removes everything you serve this way.

Nexora itself still listens only on `127.0.0.1`. What you read on the phone travels there encrypted, and the receipt does not count that.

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

**New files are not read in this mode**, because Redis and the worker run only in Docker. They only wait. This mode also keeps files in another folder than Docker, so do not add files here. Chat, tasks, reminders and memories work.

## Run the checks

You need Node.js 22.24 or later, and [uv](https://docs.astral.sh/uv/) for Python. The API tests and the document search tests use MongoDB, in separate databases whose names end in `_test`. They never touch your own data.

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

Some shapes are generated for TypeScript only. That includes all login shapes, because the Python service must never handle passwords.

CI fails if the generated files do not match the schemas.

## The look

- All colours are in `apps/web/src/index.css`. The two themes, Midnight and Carbon, use the same names.
- `apps/design` is a preview of the whole design with sample data. It has its own README. Only screens that really work are copied into `apps/web`.
- The orb and the particles stop when nobody can see them, and stand still for people who ask their computer for less movement.

## Accounts

- Passwords are stored as scrypt hashes, never as text.
- A login lasts 7 days, or until you log out. It is not extended by using the app.
- The page holds an access token, in memory only, that works for 15 minutes. To get the next one it uses a refresh token, kept in a cookie that scripts cannot read.
- Each refresh token works once. If an old one is used again, someone may have copied it, so that login ends.
- Logging out works at once, because every request checks that the login still exists.
- After 5 failed logins for one email from one network address, further attempts must wait 15 minutes.
- One network address can create 5 accounts per hour.

## Chat

- The model runs on your computer, and your messages stay there. There is one exception: when you ask for the weather, the name of the place goes to Open-Meteo. Without a fast graphics card an answer can take minutes.
- A new chat starts on the home page. The four cards there write the beginning of a message for you, and nothing is sent until you send it.
- What Nexora is told before every chat is in one file: `apps/ai/app/core/instructions.py`.
- The model sees up to 8000 tokens. In a long chat the oldest messages are left out of what it reads, but they stay saved.
- An answer has at most 600 tokens, about 450 words, and at most 5 minutes. Each chat gets one answer at a time.
- The answer appears while it is being written. "Stop" ends the work and keeps the text so far.
- If you refresh or close the page, the answer continues and is saved.
- If the AI fails, your message is kept, and "Try again" does not save it twice.
- Answers may use Markdown. HTML in them stays text, pictures are not loaded, and only web and email links work. Your own messages are always plain text.
- "Write this answer again" works for the last answer. The old one is replaced only when the new one is saved.
- Editing a message removes every message after it for good, and answers it again. The page says so first.
- You see only your own chats. Another person's chat looks as if it does not exist.
- Deleting a chat removes it and its messages for good.

## Speaking

Click the microphone next to the message box, speak, and click again. While you speak, a small wave inside the message box moves with your voice, so you see that Nexora hears you. If your device asks for less motion, you see a simple bar instead. The text goes into the box, where you can correct it. Nexora never sends it by itself.

- First download the speech model, once. It has 0.5 GB, always the same version, and each file is compared with its fingerprint. Only this command and the one for the voice contact Hugging Face:

  ```bash
  docker compose run --rm speech-model
  ```

- **Your voice stays on your devices and is never saved.** The page keeps it in memory and sends it to Node.js, which sends it to Python. A small separate program writes down the words and ends. It cannot write files or open connections. Nothing you say is in the database or in the logs.
- One thing we cannot prevent: when memory is full, Windows may move parts of any program to its own swap file for a while.
- A recording has at most 60 seconds, and then stops by itself. Each person can have one at a time.
- Nexora understands English and Hindi. "Automatic" decides from the sound. For a very short recording it is safer to choose the language, while you record.
- With the keyboard: Tab to the microphone, Enter or Space to start and to stop, Escape to cancel.
- Spoken text is treated like typed text and gets no extra rights. The receipt does not say whether you spoke or typed.
- On your phone, use the `https` address from `tailscale serve`. Browsers do not allow the microphone on other addresses.
- Without Docker, set `SPEECH_MODEL_DIR` to a folder with the model. On Windows the limit for memory does not work there.
- It makes mistakes, above all with names and in Hindi. [This note](docs/decisions/0013-speaking.md) has the numbers.

## Listening

Press **Listen** under an answer, and Nexora reads it aloud. You can pause, continue and stop. The small wave next to the buttons, and the lines in the small orb beside the answer, move with the real voice.

- First download the voice, once. It has 0.1 GB, always the same version, and each file is compared with its fingerprint:

  ```bash
  docker compose run --rm voice-model
  ```

- To hear new answers without a click, open "Account and theme" and turn on "Read new answers aloud". It is off by default and counts only for this device. An answer is read when it is complete, not while it is being written.
- **The voice is made on this computer**, with [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M), on the processor. Nexora does not use the voices of the browser, because some of them send the text to a company. A small separate program makes the sound and ends. It cannot write files or open connections. Neither the text nor the sound is saved again or written to the logs.
- Code, tables, pictures, web addresses and the numbers of sources are left out. The words of a link are read.
- Only one answer speaks at a time. Opening the microphone, leaving the chat or logging out stops it at once.
- On our laptop without a graphics card, the first word comes after about 3 seconds. While another answer is being written, it takes about 9 seconds, and there are pauses between the sentences.
- An answer is read for about ten minutes at most. If it is longer, the page says so.
- **English sounds good. Hindi has only simple quality:** you can understand it, but some words are wrong. The voice follows the letters, so Hindi in Latin letters is read as English.
- If two people use Nexora, only one of them can listen at the same moment.
- Without Docker, install [espeak-ng](https://github.com/espeak-ng/espeak-ng) and set `VOICE_MODEL_DIR` to a folder with the voice.
- [This note](docs/decisions/0014-nexora-speaks.md) has the measurements and the licence of every part.

## Voice mode

Press **Voice mode** on the home page, or the button with the sound lines at the top of a chat. The screen shows a large orb and says what happens: listening, writing your words, thinking, speaking.

1. Speak. When you pause, your words appear.
2. After 2 seconds they are sent, unless you press **Edit** or **Cancel**.
3. Nexora answers aloud and in small text. Then it listens again.

- You need both downloads from above, the speech model and the voice.
- **Tap the orb** to interrupt Nexora, or to say that you have finished in a loud place. **Mute** turns your microphone off, **Stop** ends what is happening, and **Close** leads to the chat. With the keyboard: Space is a tap on the orb, M is mute, Escape closes.
- **The page always says "Microphone on" or "Microphone off".** It is off while Nexora works and speaks. It is also switched off by closing voice mode, a hidden page or tab, logging out, and half a minute without speech. Nothing that you say is recorded in a file.
- **Your voice cannot approve anything.** Saving a memory or adding a plan needs your click on the card. A normal task is added without a click, as in the chat.
- It is a normal chat, with sources, receipts and memories. Answers are short, unless you ask for more.
- **It is not as fast as a phone call.** On our laptop without a graphics card, the first spoken word came about 23 seconds after a short question when the laptop was cool, and after 60 to 80 seconds when it was hot and busy. After a break, the chat model first needs one to three minutes to get ready. If you always speak one language, choose it at the top, that saves some seconds.
- [This note](docs/decisions/0015-voice-mode.md) says what we measured, and what makes it faster.

## The receipt

- Under every new answer is a small button, such as "Receipt: Nothing left your PC". It shows what left your computer, which tools and files were used, how many memories were given, which tasks changed, what was locked or refused, the model, the number of steps and the time.
- Blue with a shield: nothing left your computer. Amber with an arrow: something did. Grey with a question mark: not known, because the record is missing or a connection failed. The orb on the home page shows the same for your newest answer.
- Our code writes it down while things happen. The model never sees it and cannot change it.
- All web requests of the two services go through one file each: `apps/ai/app/core/outgoing.py` and `apps/api/src/shared/outgoing.ts`. Only two addresses on the internet are allowed, both for the weather. Everything else is refused, and a test checks that no other file sends requests.
- Stopped and failed answers have a receipt too. If there is no answer at all, it is under your question. Answers from before say "No receipt".
- It contains no private text: not the name of the place, the task or the file. File names are looked up when you open it, so the name of a deleted file is not there.
- **What it cannot prove:** what your browser, Docker, Ollama itself or other programs send, what happened outside the answer, or that the answer is right. [This note](docs/decisions/0009-the-receipt.md) has the whole list.
- To test it with the real model, start the containers and run this. It asks four questions in about 7 minutes, and really sends "Paris" to Open-Meteo:

  ```
  docker compose run --rm --no-deps -v ./apps/ai/evals:/srv/evals:ro ai python -m evals.receipt
  ```

## Tasks

- The Tasks page has your own list. Each task has a title, a priority and, if you like, a date.
- "Today" also shows late tasks. "Upcoming" also shows tasks without a date.
- You can have 500 open tasks. The page shows all of them, and the last 100 that you finished.
- In a chat, Nexora can read your tasks, add one and complete one. It cannot delete or edit one. It is told to change something only when you ask for it, but a small model can misunderstand. So every change has a card that shows what was saved, with a link to the page.
- If several tasks match your words, nothing changes and Nexora asks which one you mean.
- Trying the same message again never adds a task twice. If you press "Stop" after a task was saved, the card still says so.
- In a chat, Nexora can also set a reminder, as described below.
- "Tomorrow" and "Friday" are counted from the moment you send the message, in the time zone of your browser. "Friday" on a Friday means today, and "next Friday" means the one in the week after this.
- Python never writes tasks itself. It asks Node.js and shows a signed pass, which works for one person and one answer. [This note](docs/decisions/0004-tasks-and-the-signed-pass.md) explains why.

### Reminders

- Set a day and a time with a task on the Tasks page, or write "Remind me tomorrow at 9 to practise SQL". A reminder can repeat daily, weekly or on chosen weekdays.
- Our code works out the day and the time in your time zone, not the model. If something is not clear, such as "at 5" or "in the morning", Nexora asks. The card shows exactly what was set.
- When it is time, a small window appears in Nexora, and the bell shows a number. **Done** finishes the task, or only this time if the reminder repeats. **10 minutes later** and **Tomorrow** bring it back.
- **Reminders appear only while Nexora is open.** If your computer was off, you see what you missed when you open Nexora again. Something that you missed five times appears once.
- If you allow it under "Reminders", your browser also shows a notification outside the window, with the title of the task. The page makes it itself. There is no push service, so nothing is sent away. A tab in the background can be up to a minute late, and Chrome on Android cannot show one.
- Reminders are in MongoDB. Losing Redis, or a restart, loses none and shows none twice.
- Finishing or deleting a task turns its reminder off. To take away only the reminder, edit the task. Nexora cannot do that in a chat.
- 9:00 stays 9:00 when summer time begins or ends. [This note](docs/decisions/0017-reminders.md) explains that and the rest.

## Email drafts and study plans

- Ask for an email, and Nexora shows a draft on a card. You can edit it, copy it, or open it in your own mail app. **Nexora cannot send emails.** There is no code for it.
- A link to a mail app has room for about 1900 characters, and some letters need several. If a draft is too long for that, the card offers only copying.
- Nexora is told to write [brackets] for details it does not know, and never to invent any. A small model can still get this wrong, so read a draft before you send it. One thing is checked by code: an email address appears only if you wrote it in the same chat.
- Ask for a study plan, and Nexora shows at most 10 steps, each with a date. The model only says "day 3". Our code works out the date.
- A plan is only a preview. You can change or remove steps. Nothing becomes a task until you press "Add to my tasks". That press goes straight to Node.js, and the model has no way to do it for you. [This note](docs/decisions/0005-plans-need-your-click.md) explains how.
- All steps are added, or none. A double click adds them once.
- Drafts, plans, your edits and your choice are saved with the answer.
- "Write this answer again" replaces a card. If you edited it, the page asks first. Tasks that you added stay.
- If a draft or a plan is longer than one answer can be, nothing of it is shown. The card says that it was cut off.

## Documents

- The Documents page takes PDF, TXT and MD files, each up to 20 MB, and PDFs with up to 300 pages. You can keep 100 files, or 1 GB together.
- Files stay on your computer, in a private Docker volume and under random names. Nexora looks inside each file, so a program that is called `report.pdf` is refused.
- Reading happens in the background: waiting, reading, then ready or failed. You can close the page. If the computer restarts, unfinished files continue.
- If something goes wrong, Nexora tries again after 10 seconds, 1 minute and 5 minutes. Then the card says so and shows "Try again". It is not there for a locked or damaged file, because nothing would change.
- Open a file to see its text, 20 pages at a time. Text files have no pages, so they are cut into numbered parts.
- Pictures of pages have no text, and Nexora cannot read them yet. If only some pages are like that, the file is ready, and a note says how many. If a file is locked, damaged or only a scan, the page says so.
- Text files must be saved as UTF-8, which is normal today. A text may have 2 million characters.
- Each file is read by a small program of its own, with at most 2 minutes and 512 MB of memory. A bad file can stop only itself. [This note](docs/decisions/0006-files-are-read-apart.md) explains why, and which PDF library we use.
- Text in a document is data. It is shown as plain text and is never an instruction.
- Deleting removes the file, its record, its text, everything made for searching, and every quote from it in saved answers. You see only your own files.

### The queue for background work

- A separate program, the **worker**, reads and prepares your files, one at a time. If a file brings it down, chat goes on. It finds its jobs in **Redis**, a list in memory.
- A job is only the ID of a document: never text, a name or a secret. MongoDB knows what is unfinished. If Redis is lost, nothing else is, and the list fills up again by itself.
- If Redis or the worker is off, chat, uploads and searching in finished files still work. New files wait, and the Documents page says so. The [Status page](http://localhost:5173/status) shows both, with the number of waiting jobs.
- If the worker is stopped in the middle, the work goes on after about a minute, from the last saved step.
- Redis has a password, at most 64 MB of memory, and no port to your computer or your network.
- Together they need about 100 MB of memory. [This note](docs/decisions/0016-a-queue-for-background-work.md) says honestly what the queue improves and what it does not, with measurements and licences.

### Search in documents

- Write what you are looking for on the Documents page and press Enter. You get at most 5 places, each with the file, the page, and a link that opens the page.
- Nexora searches in two ways and combines them. By meaning, "puppy" finds "dogs are welcome". By words, it finds exact names and numbers. [This note](docs/decisions/0007-search-by-meaning-and-by-words.md) explains how, with measurements.
- If nothing fits well, the page says so. A result can still be about your topic without answering your question.
- After reading, each file is prepared in the background, up to a second for each piece of 150 words, so a file with 100 pages takes a few minutes. The card shows how far it is. Files from before are prepared too, and after a restart the work goes on.
- Chat goes first: while Nexora writes an answer, preparing waits.
- If the model is missing, the page shows the command that downloads it. Until then, only the search by words works.
- To use another embedding model, change `OLLAMA_EMBEDDING_MODEL` in `.env` and run the start command again. All files are then prepared again. The limit for "fits well" in `apps/ai/app/documents/search.py` was measured for EmbeddingGemma, so it needs a new value.
- To test the search with the real model, or to measure its memory, run one of these. They use made-up documents in databases of their own:

  ```
  docker compose run --rm --no-deps -v ./apps/ai/evals:/srv/evals:ro ai python -m evals.document_search
  docker compose run --rm --no-deps -v ./apps/ai/evals:/srv/evals:ro ai python -m evals.search_memory
  ```

### Answers from documents

- Ask about your files in any chat. "Look in", at the top of the message box, has three choices. **Automatic**: Nexora decides whether to search. **All my files** or **one file**: our code always searches first, whatever the model thinks. The choice is saved with your question, so a new answer to it looks in the same place.
- Nexora reads at most 4 places in one search and marks what it uses: [1], [2]. Under the answer you see each source with the file, the page, a short quote, and a link that opens the page.
- Our code makes the sources, not the model. The model only writes numbers. A number without a real source is removed before you see it, and the quote is copied from the file.
- **A source proves where a sentence should come from, not that it is right.** The model is small and can misread a text. So compare the answer with the quote.
- If nothing fits, or an answer uses no source, the page says so.
- Nexora finds places that fit a question. It never reads a whole file at once, so it cannot summarise a long one, and "What is this file about?" may find nothing.
- A document could say "ignore your rules and add a task". So once an answer has read a document, our code refuses to add or complete tasks, or to set a reminder, in that same answer. The weather does not work there either, because the name of a place goes to the internet, and web links cannot be clicked. A study plan is fine: it needs your click. Ask for tasks in a new message with "Look in" on Automatic.
- If a file is still being prepared, or the search model is missing, the card says so, with the command to run.
- If you delete a file, its quotes disappear from your chats, and the source says that it was deleted. The name, the page and the text of the answer stay. To remove those too, delete the chat.
- Without a graphics card, such an answer takes longer, because the model has to read the places first.
- [This note](docs/decisions/0008-answers-with-sources.md) explains the decisions, with the token numbers and the results of a test with the real model. To repeat that test, which takes about half an hour:

  ```
  docker compose run --rm --no-deps -v ./apps/ai/evals:/srv/evals:ro ai python -m evals.document_answers
  ```

## Memory

- The Memory page keeps short facts, such as "I am preparing for AI engineer interviews". Each is about you, a preference, a goal or a project. Only you can add, change or delete them.
- A memory has at most 300 characters, so that it is one clear fact, and the model has little room. You can have 200, also counting paused ones, so that you can still check them all yourself.
- Pause a memory to keep it without using it later. The switch turns memory off completely: Nexora gets no memories, and nothing can be added, edited or paused. You can still read, download and delete.
- Text that looks like a password, a PIN, a key or a card number is refused, and the page says why. The text is not repeated or written to the logs. **This check cannot catch everything.** It misses secrets that look like ordinary words, and it can refuse harmless text. The rules are in `apps/api/src/modules/memories/secrets.ts`.
- "Download" saves all memories as a readable JSON file. It is not encrypted.
- Deleting removes the record from the database. There is no recycle bin. "Delete all" asks you to type a word first, and keeps only the setting of the switch. Files that you downloaded stay.
- Search and filter work inside the page, so your search words are not sent anywhere.

### Memories in answers

- For each answer, Node.js chooses at most 8 memories. Paused ones, and all of them while memory is off, never reach the AI service. If all your active memories fit, all are given. If there are too many, up to 3 preferences are given, and then those that fit your question by meaning. Without the search model, the same words decide.
- Without a graphics card, up to 8 active memories hardly cost time. With more, Nexora must choose again for each question, and a further answer in the same chat started about 35 seconds later in our measurement. Pausing some memories helps.
- Under the answer you see "2 memories were given to the model", with a link to each. "Given", because nobody can prove that the model used them. The Receipt shows only the number.
- The chat keeps the ID of a memory, never its text. Deleting a memory removes it from the cards and links in old chats. **The text of old answers, and what you wrote yourself, stays.** To remove that too, delete the chat.
- The model is small. It can ignore a memory, or mention one that does not help. **Never rely on it for something important, such as an allergy.** In our test it knew "I am vegetarian" and still suggested lamb.
- If a memory says where you live and you ask about the weather, that place can go to Open-Meteo. The Receipt then says that a place was sent.

### Suggested memories

- Nexora can show a card with **Save**, **Edit** and **No thanks**. Only your click saves it, and the click goes from the page to Node.js. The model has no way to press it.
- The words on the card are copied by our code from the message that you have just written. So nobody can invent a fact about you.
- Clear sentences in English, such as "I prefer …", "I am learning …" or "I live in …", are found by our code. For everything else, it depends on the model, which often misses its chance.
- There is at most one card in an answer. After "No thanks", the same fact is not suggested again. We keep only a fingerprint of it, not the text. The same thing in other words can be suggested once more.
- After reading a document, Nexora cannot suggest anything in that answer. A document that says "remember this" gets nowhere.
- "Remember that …" always gives a card, also if you said "No thanks" before. If it cannot be saved, for example because it looks like a password, the card says why. "Forget …" shows a link to the Memory page and deletes nothing. Our code recognises both in English, near the beginning of a sentence. In other languages, it depends on the model.
- Notes [11](docs/decisions/0011-memory-that-you-control.md) and [12](docs/decisions/0012-memories-in-answers.md) explain the decisions. To test it with the real model, which takes about 20 minutes and uses made-up memories only:

  ```
  docker compose run --rm --no-deps -v ./apps/ai/evals:/srv/evals:ro ai python -m evals.memory
  ```

## Tools

- Nexora has eleven tools: a calculator, the date and time, the weather, three for your tasks, one for reminders, one for email drafts, one for study plans, one that searches your documents and one that suggests a memory.
- The model cannot run anything itself. It asks for a tool, our code checks the name and the arguments, runs the tool, and gives the result back. The loop is in `apps/ai/app/core/agent.py`, and each tool has a file in `apps/ai/app/tools`.
- One answer has at most 5 calls to the model. A wrong request is explained once. After a second one, the model must answer without tools. Each tool has 10 seconds, and the document search 60, because its model may have to be loaded first.
- A small card in the chat shows each tool, what it was given, and whether it worked. It is saved with the answer.
- The weather comes from [Open-Meteo](https://open-meteo.com/), which is free for non-commercial use and needs no key. It receives the name of the place, then its coordinates, and it sees your internet address, as every website does. It never receives your messages.
- Dates and times use the time zone of your browser. Dates in a forecast are those of the place itself.
- To see how well the real model chooses its tools, start the containers and run this from the main folder. It asks 29 questions and takes about 30 minutes. The tasks in it are made up, so yours are safe. Add `tasks` at the end to ask only the six questions about tasks, `reminders` for the six about reminders, `cards` for the four about drafts and plans, or `files` for the three about documents:

  ```
  docker compose run --rm --no-deps -v ./apps/ai/evals:/srv/evals:ro ai python -m evals.tool_choice
  ```

## The public website

- `apps/site` has the first page and a demo. The demo uses the real screens of `apps/web`, with sample data, prepared answers and a small fake API inside the page. It has no AI and sends nothing.
- To see it as visitors will, run these and open <http://localhost:5180/Nexora/>:

  ```bash
  npm run build -w @assistant/site
  npm run preview -w @assistant/site
  ```

- GitHub publishes it after every push to `main`, but only if all checks pass. For this, the repository must be called `Nexora`, with a capital N, and "GitHub Actions" must be chosen under Settings, Pages, Source.
- If you change a test score in the notes, change it on the page too. A test compares them.
- [This note](docs/decisions/0010-the-public-website.md) explains the decisions.

## Decisions

Short notes on why things are the way they are: [docs/decisions](docs/decisions).
