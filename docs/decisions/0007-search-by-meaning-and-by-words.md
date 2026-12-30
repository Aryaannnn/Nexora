# 7. Search by meaning and by words, in our own MongoDB

**Status:** accepted, December 2026. Since [note 16](0016-a-queue-for-background-work.md), a separate worker prepares the documents, and the waiting list is the record in Node.js.

## Context

People should find a place in their documents even if they use other words than the file. Everything must run on a computer without a fast graphics card, cost nothing, and leave room for the chat model.

## Decision

- After reading, Python cuts each page into pieces of at most 900 characters, which overlap by up to 150. A piece never goes over the end of a page, so its page number is always exact.
- EmbeddingGemma, running in Ollama, turns each piece into 768 numbers. We use the forms from its model card: `task: search result | query: …` for questions, and `title: … | text: …` for documents, with the file name as the title. Ollama does not add them itself.
- Python stores the pieces in MongoDB, each with its owner, document, page, numbers and the name of the model. Embeddings of two models cannot be compared, so a search uses only those of the current model. After changing the model, all documents are prepared again.
- Our own code compares the question with every piece of that person. It reads 1000 at a time and keeps the best 50. NumPy (BSD licence) does the multiplication. A special vector database would be faster with millions of pieces, but nobody has that many here.
- MongoDB's text index searches by words. A piece counts only if it has at least half of the important words. Without this rule, single common words pushed the right page down: 11 of 15 instead of 14.
- The two lists are combined with reciprocal rank fusion: a piece gets 1 / (60 + place) points from each list. Only places count, because the scores of the two searches mean different things.
- A piece is shown only if it is close enough in meaning (at least 0.25, and at least 70% of the best one), or if it has all important words.
- The waiting list is in MongoDB too, and every group of four pieces is saved. While an answer is being written, and three seconds longer, no new group is started.

## What we measured

`apps/ai/evals/document_search.py` asks about a made-up handbook with 12 pages. The right page was in the top 3:

| Questions                                 | Meaning | Words | Both |
| ----------------------------------------- | ------- | ----- | ---- |
| 15 questions, used to choose the settings | 14      | 4     | 14   |
| 10 new questions, written after that      | 10      | 6     | 10   |

Leaving out what does not fit well hides one of the 10 new answers. For 10 questions that the handbook does not answer, nothing was shown for 7, and something related for 3.

`apps/ai/evals/search_memory.py` measures searching in made-up pieces, without the time for the embedding of the question:

| Pieces | First search | Later searches | Memory of the AI service | Memory of MongoDB |
| ------ | ------------ | -------------- | ------------------------ | ----------------- |
| 1,000  | 0.1 s        | 0.1 s          | 84 MB                    | 226 MB            |
| 10,000 | 1.1 s        | 0.8 s          | 88 MB                    | 351 MB            |
| 50,000 | 5.1 s        | 1.9 s          | 88 MB                    | 777 MB            |

## Consequences

- These tests are small. In them, words added nothing to the top 3, because meaning alone already found almost everything. Words still help with names and numbers, and they work when the model is missing.
- The limit of 0.25 tells other topics apart, but not near ones. "How much does a greenhouse cost?" finds pages about costs, although none has the answer. So the page says that results may not contain the answer.
- The word search follows the rules of English. In other languages, it finds exact words only.
- MongoDB's cache is limited to 0.5 GB. Otherwise it could take half of Docker's memory.
- EmbeddingGemma needs 0.7 GB of memory while it is used. It leaves two minutes after the last use.
- The model is free, but has its own [terms](https://gemma.ai/resources/terms/). Nexora does not contain it. Everyone downloads it from Ollama.
- This works with one copy of the AI service.
