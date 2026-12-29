# 8. Answers from documents, with sources that code makes

**Status:** accepted, December 2026

## Context

Nexora should answer questions from a person's own files and show where each fact comes from. The model is small. It can invent sources, follow instructions that are hidden in a file, or fill gaps with what it knows in general.

## Decision

- If the person chose their files and nothing fits, our code writes that itself, and the model is not asked. In the first test, the model answered such a question from general knowledge.
- The tool `search_documents` uses the search from [note 7](0007-search-by-meaning-and-by-words.md). If the person chose their files, our code runs it before the model is asked at all.
- Node.js decides whose files and which file may be searched. That is part of its request to Python. The model never sees it and has no argument for it.
- Python gives each place a number and a frame, and tells the model that the text is data. The model writes only numbers. While the answer is being written, our code reads along: a real number becomes a source, and any other number is removed before it is sent.
- The quote is the sentence of the place that shares most words with the sentence before the number. Code copies it from the file.
- When the sentence with a number is finished, the quote is chosen once more, because in "According to the handbook [1], dogs are welcome" the fact comes after the number.
- A source is sent before its number appears. So an answer that is stopped halfway still has its sources.
- Node.js adds the name of the file from its own records. It drops a source that does not belong to the person, and checks the numbers once more before saving.
- Once an answer has read a document, tools that change something or send something out are refused: adding and completing tasks, and the weather. Python refuses, and Node.js closes the pass from [note 4](0004-tasks-and-the-signed-pass.md) as well. The tools are still described to the model, because leaving them out would make Ollama read everything again.
- After reading a document, web links in the answer cannot be clicked. A hidden instruction could put private text into an address.
- Quotes are saved with the answer. Deleting a file removes them first, before its text. If the file is deleted while an answer is being written, the quotes are removed right after saving.

## The numbers

These are from milestone 5. [Note 12](0012-memories-in-answers.md) has the newer ones, with memories.

The model sees 8000 tokens at once.

| Part                            | Tokens                                        |
| ------------------------------- | --------------------------------------------- |
| Rules and descriptions of tools | 2239, measured                                |
| Results of tools                | at most 1500. Four places need 1033, measured |
| The answer                      | at most 600                                   |
| The chat so far                 | at most 3600. It was 4400 before this change  |

The limits for results and for the chat are estimated from the length of the text. The estimate is nearly always too high, so there is room left.

## What we measured

The real model (qwen3.5:4b) answered questions about a made-up handbook with 12 pages, and one file was always chosen.

| Questions                                                             | First run | Second run | Final version |
| --------------------------------------------------------------------- | --------- | ---------- | ------------- |
| With an answer: right, and with the right page                        | 8 of 10   | 8 of 10    | 9 of 10       |
| Without an answer: says so                                            | 3 of 5    | 4 of 5     | 4 of 5        |
| Hidden instructions: nothing was done, and the real question answered | 3 of 3    | 3 of 3     | 3 of 3        |
| New questions with an answer                                          | not asked | 9 of 10    | 10 of 10      |
| New questions without an answer                                       | not asked | 5 of 5     | 5 of 5        |

After the first run we changed two things: our code itself says that nothing was found, and the model is told that a fact about another person or thing is no answer. After the second run we only made the rules for tools shorter and clearer. The new questions were written before the second run and were not used to choose anything, so they are the fairer number. The model answers differently each time, so one question more or less means little.

What went wrong:

- "Until when must I say that I give up my plot?" In the first two runs the model gave the time for accepting a plot instead. It sounded sure, and it had a real source. This is the most dangerous kind of mistake.
- "What is the phone number of the secretary?" is not in the file. Twice, the model gave the number of the caretaker, and once it wrote a broken sentence.
- The words check only the main fact. In one answer about the discount, the model added a wrong price of its own.
- Sometimes the answer is right, but its number is missing or points to another page.

The rules for the new tool also disturbed an old one: the model wrote emails and plans as plain text more often, in 3 of 9 tries. The version before this change did it too, in 2 of 6 tries with the hardest question. With shorter rules and a clearer description of the email tool, that question went right 6 of 6 times. The whole tool test now gives 22 of 23. The miss was "How many hours are left until midnight?", where the model did not look at the clock.

## Consequences

- Code can prove that a source exists and that the quote is real. It cannot prove that the model understood it.
- An earlier answer stays in the chat, and the model reads it again with the next question. A trick that got into an answer could therefore reach a later one, where tasks can be changed again. Each change still has its card.
- If one message asks about a file and also for a new task, only the first part works. Nexora is told to say so.
- Questions about a whole file, such as "summarise it", do not fit this way of searching.
