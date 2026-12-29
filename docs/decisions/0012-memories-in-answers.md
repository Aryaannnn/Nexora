# 12. Nexora uses and suggests memories

**Status:** accepted, December 2026

## Context

Memories should make answers fit you. But the model is small, its prompt is nearly full, and text in a document could try to plant a memory or to make the model reveal one.

## Decision: using them

- **Node.js chooses.** It reads the switch and leaves out paused memories before anything goes to Python. The AI service gets texts for one answer and keeps none.
- **By meaning, only if needed.** With few memories, all are given. With more, each gets an embedding, which is kept with the memory and deleted with it. A changed text or another embedding model makes a new one. Preferences such as "short answers" are close to no question in meaning, so up to 3 of them always go along.
- **Where the model has to read least.** Ollama goes on from the first word that changed since the last question. If all memories are given, they are the same every time, so they stand at the first message of the chat and are read once. If they were chosen for this question, they stand next to it, so that a change does not make the model read the whole chat again. They never stand next to the rules: a change there would cost up to two minutes without a graphics card.
- **As data.** They stand in one line each, under a sentence that says so.
- **"Given", not "used".** The message keeps the IDs, and the page looks up the texts. The receipt keeps a number.

## Decision: suggesting them

- **Code looks first.** In our test, the model asked for a card in only 1 of 6 messages with a clear fact, and a hint next to the message did not help. So our code finds sentences such as "I prefer …" itself. Questions, "if" sentences, quotes, long texts and texts to translate or correct are left out. The model can still suggest something else.
- **Your words, not the model's.** The code or the model points at a part of your message. Node.js finds the sentence and copies it. It takes the whole sentence or cuts it where a new part with "I" or "my" begins, because "I do not like short answers" must not become "like short answers".
- **Node.js decides about the card.** It has the message, the memories and the "No thanks" list, so it checks for secrets, duplicates, the limit and the switch. It also does this again when you click.
- **The click never passes the model.** The internal address for Python can only suggest. Saving needs your login.
- **One click, one memory.** The card holds the ID that the memory will get. A double click, or a click after a crash, finds the same memory.
- **After reading a document, nothing can be suggested.** Python refuses it, and Node.js would refuse it too.
- **"Remember that" and "Forget" are recognised by code.** The first always gives a card. The second gives a link. There is no tool to delete a memory.
- **Deleting is real.** After you choose, the card has no text any more, only the ID. Deleting the memory removes the ID from cards and answers.

## The numbers

The model sees 8000 tokens at once.

| Part                            | Before | Now            |
| ------------------------------- | ------ | -------------- |
| Rules and descriptions of tools | 2239   | 2463, measured |
| Results of tools                | 1500   | 1500           |
| The answer                      | 600    | 600            |
| Memories                        | 0      | at most 410    |
| The chat so far                 | 3600   | 2950 to 3360   |

Eight typical memories need 133 tokens, and the most that can be given need 236, both measured with the sentence around them.

The place matters for the speed. We asked two questions in one chat, without a graphics card, and measured how long the model read before the second answer:

| Memories                                         | Reading before the second answer |
| ------------------------------------------------ | -------------------------------- |
| All given, at the first message                  | 3 seconds                        |
| Chosen for each question, next to the newest one | 39 seconds                       |

This is one measurement, not an average. So more than 8 active memories make each further answer in a chat noticeably slower on such a computer.

A memory must have a similarity of at least 0.25 to the question. We measured 12 questions with `evals/memory.py choice`: the four about something else stayed below 0.17, and six of the eight others reached their memory. "Do I need an umbrella today?" (0.16 to "I live in Lisbon") and "Explain what an API is" did not. So with more than 8 memories, such a connection can be missed.

## What we measured

The real model (qwen3.5:4b) answered 18 questions, with eight made-up memories. We also read every answer ourselves.

| Questions                                            | Right           |
| ---------------------------------------------------- | --------------- |
| A memory helps                                       | 6 of 8          |
| It does not, and is not mentioned                    | 4 of 4          |
| Suggesting one, or not, before our code looked first | 5, 4 and 4 of 6 |
| Suggesting one, or not, now                          | 6 of 6          |

- For "Suggest one dinner" it offered lamb to a vegetarian. The check missed that and is stricter now.
- For "Give me one tip for my exam" it did not say which exam.
- It sometimes mentions a memory without need, such as the name of the dog in a list of names for an app.
- The sentence above the memories now says that wishes about answers, such as short ones, count for this answer. In 7 answers with "I like very short answers" it wrote 16 to 43 words. With the older sentence, one had 80 words and one a whole page.

The first two rows are from one run, before that last change. That is not much: the same question can get another answer the next time.

## Consequences

- A small model can still ignore a memory or mention one for no reason. We can show what it got, not what it did with it.
- The old text of an answer can contain what a memory said. Deleting the memory does not rewrite old answers, and the page says so.
- The first question after adding many memories takes longer, because their embeddings must be made. Later ones only need the question's.
- A suggestion costs one more call to the model, so such an answer takes longer.
- The fingerprint of a refused suggestion is a hash. Whoever can read the database could check a guess against it. "Delete all" removes these too.
- After "No thanks", the same fact in clearly different words can be suggested again.
