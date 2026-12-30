# 14. Nexora speaks

**Status:** accepted, December 2026

## Context

Listening is useful while you cook or walk. The browser has voices of its own, but some of them send the text to a company, and they sound different on each device. The answers are private.

## Decision

- **Kokoro on this computer, on the processor.** It is a small, free model with natural voices. We use the smaller file of 92 MB. The big one, 326 MB, needs 0.7 GB of memory instead of 0.4, and twice as long to load.
- **Two voices, chosen by ear.** From samples of two female and two male English voices, our user chose "Heart" for English. "Beta" is the one for Hindi. The letters decide the language of each sentence.
- **Our own small program instead of Kokoro's package.** That package does not support our Python version. The model needs a sentence in phonetic letters. `espeak-ng` writes them, and a short list changes them into those that Kokoro knows.
- **Node.js chooses what is said.** The browser sends only the ID of an answer. Node.js looks for it with the ID of the logged-in person, reads the Markdown with a real parser, and leaves out code, tables, pictures, addresses and source numbers. So the page cannot make Nexora say something else, and nobody can hear the answers of another person.
- **Sentence by sentence.** While you hear one, the next one is made. A short sentence gives little time for the next, so the first four grow slowly, and long ones are cut at a comma.
- **The same walls as for the microphone (note 13).** A separate program for each answer, with limits for time (15 minutes) and for the memory that it can reserve (4 GB, of which it really uses 0.4 GB). It gets no secrets, it can write only files with 0 bytes, and Linux forbids it every connection. The text goes in through its input, not through its command line, which other programs can see. The log has the number of sentences, the result and the times.
- **One command downloads the voice**, with a fixed version and fingerprints.
- **One voice at a time.** A new click of the same person ends the older one, also on another device. Stop closes the request, and the program ended after less than 0.2 seconds in our test.
- **New answers are read when they are complete.** Reading while the chat model still writes would make both slow, and a sentence can still change its meaning with the source behind it. This is off by default and saved for each device, so that a phone does not suddenly speak on a train.
- **The sound is only in the memory of the page.** The wave and the orb ask the player for its loudness, one number. A pause is silent, so they stand still.
- **The orb beside the answer moves, not the one on the home page.** Leaving the chat stops the voice, so the big orb never has something to show.

## What we measured

On our computer (Intel i5-1334U, 16 GB of memory, no graphics card). The time from the click to the first word, and the pauses in which the listener waits for the next sentence:

| Answer               | Alone: first word | Alone: pauses | While the chat model writes: first word | Pauses then |
| -------------------- | ----------------- | ------------- | --------------------------------------- | ----------- |
| 2 sentences, English | 2.8 to 3.4 s      | 0.2 to 0.9 s  | 8.4 to 8.9 s                            | 4 to 5 s    |
| 3 sentences, Hindi   | 2.6 s             | 0.6 s         | 9.6 s                                   | 9 s         |
| 50 s of English      | 2.0 s             | 1.1 s         | 8.1 s                                   | 49 s        |

- So while the chat model writes, a long answer is heard with a pause after nearly every sentence. The numbers for this are from a chat model that wrote without a break. When it ends, the voice is fast again.
- In the first of these tests, with two processor threads, the wait during another answer was 17 seconds. With four threads, a sentence was ready about a quarter sooner during an answer. Alone, there was no real difference.
- The longest answer that we read, 8,930 letters, gave 530 seconds of speech. It was ready after 336 seconds and needed 0.4 GB of memory. If the chat model wrote during all of that time, the limit of 15 minutes could end it early.
- With automatic reading, a short question, its answer and the first spoken word took 14 seconds together.

**How good are the voices?** We let our own speech model from note 13 write down what the voices say. That is a rough test, because it makes mistakes itself:

| Voice                      | Wrong words |
| -------------------------- | ----------- |
| English: Heart, the chosen | 7 %         |
| English: Bella, Michael    | 7 %         |
| English: Fenrir            | 8 %         |
| Hindi: Beta, the chosen    | 29 %        |
| Hindi: Omega, Psi          | 32 %        |
| Hindi: Alpha               | 36 %        |

In Hindi, the voice sometimes says another sound: we heard "चाता" for "छाता" and "बेजने" for "भेजने". It is enough to follow an answer, and not enough to enjoy one.

## Licences

| Part                                                                                  | What it does                          | Licence        |
| ------------------------------------------------------------------------------------- | ------------------------------------- | -------------- |
| [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) 1.0, with its voices          | The voice                             | Apache 2.0     |
| [The same model for ONNX](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX) | The file that we download             | Apache 2.0     |
| List of phonetic letters from [misaki](https://github.com/hexgrad/misaki)             | Changes the letters for Kokoro        | Apache 2.0     |
| [onnxruntime](https://github.com/microsoft/onnxruntime), was already there            | Runs the model                        | MIT            |
| [NumPy](https://numpy.org/), was already there                                        | Calculates with the sound             | BSD            |
| [espeak-ng](https://github.com/espeak-ng/espeak-ng) 1.52                              | Writes the phonetic letters           | GPL 3 or later |
| mdast-util-from-markdown, mdast-util-gfm, micromark-extension-gfm                     | Read the Markdown, as in the web page | MIT            |

**About the GPL.** We start espeak-ng as a program of its own and do not link our code with it. It comes from Debian and is not in our repository. If you give somebody the finished Docker image, you also give them espeak-ng, and then the rules of the GPL count: they must be able to get its source code. Debian offers that.

Debian installs these with it, only because espeak-ng can also use a sound card, which we never do:

- LGPL: libasound2 with its data, libasyncns, libmpg123, libmp3lame, libpulse, libsndfile
- BSD: libogg, libvorbis, libvorbisenc, libopus, libflac (its library)
- MIT and similar: libx11 with its data, libx11-xcb, libxcb, libxau, libxdmcp
- Apache 2.0: libsonic
- AFL 2.1 or GPL 2 or later: libdbus
- GPL 3 or later: libpcaudio, and libespeak-ng with its data, which belong to espeak-ng

Some of these packages also contain small parts or tools with other free licences. The full text for each is in the image, in `/usr/share/doc/<name>/copyright`.

## Consequences

- The model is loaded for each answer. That is 1 to 2 of the 3 seconds. A program that stays would be faster, and would keep 0.4 GB of memory from the chat model. A voice mode may need it.
- Numbers, short forms and names can sound wrong. Our code changes only "km/h" into words.
- On Windows without Docker there is no limit for memory and no filter for connections, as in note 13.
