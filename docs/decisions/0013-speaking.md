# 13. You speak, Nexora writes

**Status:** accepted, December 2026

## Context

Speaking is faster than typing, above all on a phone. But a voice is private, and the browser's own speech recognition can send it to a company.

## Decision

- **faster-whisper on this computer, on the processor.** It is free and works without internet. The browser only records.
- **One simple format.** The page makes WAV with 16 kHz, one channel and 16 bit. So neither Node.js nor Python needs a decoder, which would have to open unknown data. Both check it: the first bytes decide, not the name of the type. A minute has 1.9 MB.
- **Only in memory.** The page uses an AudioWorklet and not MediaRecorder, because browsers may put the recordings of that on the disk.
- **A program for each recording.** As with files (note 6), a separate program does the risky and heavy part. Linux limits its time to 180 seconds and the memory that it can reserve to 5 GB, of which it really uses 0.8 GB. It may write files with 0 bytes only and gets no secrets. When it ends, its memory is free for the chat model. The price is that the speech model is loaded each time.
- **Linux forbids it every connection.** onnxruntime, the part of faster-whisper that finds voices, sends reports about its use to Microsoft by default. It is not written in Python, so our "one door" test cannot see it. We switch the reports off with `ORT_DISABLE_TELEMETRY`. We do not rely on that alone: a small filter (seccomp) makes Linux refuse every new connection of this program, whatever language the code is in. A test tries both ways. On Windows without Docker there is no such filter, only the switch.
- **One at a time.** Node.js takes one recording from each person, and Python listens to one, because each keeps two processor threads busy. Cancel closes the request, and that ends the program.
- **A clear command downloads the model.** It has a fixed version and fingerprints. Nexora can only read the folder, and it is given a folder, not a name. With a name, the library would download by itself.
- **The person sends it, not Nexora.** The text is only put into the message box. From there it is a typed text, with the same checks, and it gets no extra rights.
- **English and Hindi only.** With "Automatic", Whisper sometimes takes Hindi for Urdu, which has other letters. So we choose the more likely one of our two.
- **A voice detector looks first.** Whisper invents sentences when it hears nothing. Our first own limit for silence was too high: it refused 2 of 15 real, quiet voices. Now only a microphone without any signal is below it, and the detector decides about the rest.

- **One try, and no repeats.** By itself, Whisper tries again up to five times if a text seems to repeat itself, and one recording then took more than 90 seconds. With one try only, the same recording ended in a long row of "ॐ ॐ ॐ". So we use one try and forbid it to repeat six pieces of a word in a row. Mistakes in Hindi went from 51 to 48 of 100 words, and nothing got stuck.

- **A small wave that follows the real voice.** `VoiceWave` stands inside the message box, where the text would be, or in the top row if there is text already. So it never covers words. The first version ran across the whole page, behind the text, and made it hard to read. It gets a mode and a function that gives the loudness, and knows nothing about microphones, so Nexora's own voice uses it too (note 14). The loudness is only one number and stays in the page. The wave is not drawn in a hidden tab or after it has faded, and less often while the speech model needs the processor.
- **The message box always has two rows.** The top row holds "Look in", and while somebody speaks the timer, the language and Cancel. So the box does not grow when a recording starts.

## What we measured

On our computer (Intel i5-1334U, 16 GB of memory, no graphics card), with 15 sentences for each language from [FLEURS](https://huggingface.co/datasets/google/fleurs), read by different people, and with nothing else running. A mistake is a word that is wrong, missing or too much.

| Model                 | Download | Memory | Mistakes in English | Mistakes in Hindi | 9 s of English | 11 s of Hindi |
| --------------------- | -------- | ------ | ------------------- | ----------------- | -------------- | ------------- |
| tiny                  | 75 MB    | 0.3 GB | 12 %                | 103 %             | 2 s            | 4 s           |
| base                  | 142 MB   | 0.4 GB | 9 %                 | 104 %             | 4 s            | 4 s           |
| **small, the chosen** | 464 MB   | 0.8 GB | 8 %                 | 48 %              | 5 s            | 9 s           |

- More than 100 % means that it wrote more wrong words than there were. tiny and base are of no use for Hindi.
- Some mistakes are only another spelling, such as "13" for "thirteen". In Hindi, many wrong words are close to the right one, but you must correct them.
- With "Automatic", all 90 recordings got the right language. It takes 1 to 3 seconds longer.
- A whole minute of Hindi took 51 seconds, and a minute of English 18 seconds.
- The row of small has our final setting, two processor threads. tiny and base ran with four. With four, small was not faster: 7 and 12 seconds.
- While the chat model was writing an answer, one English sentence took 37 seconds instead of 10. With four threads it took 70.
- The times change from run to run, because a laptop gets slower when it is warm.

Fifteen sentences are few. The next fifteen would give other numbers.

## Consequences

- We cannot stop Windows from moving memory to its swap file for a while. This is true for every program.
- The recordings in our test are read aloud from a page. Real speech with noise, dialects or English words in Hindi will have more mistakes.
- If an answer is being written at the same time, both are slower.
- The model is not made smaller or kept in memory between recordings. If waiting is a problem later, a program that stays is the next step.
