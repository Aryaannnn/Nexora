# 15. Voice mode

**Status:** accepted, December 2026

## Context

Speaking (note 13) and listening (note 14) each need clicks. With voice mode you talk with Nexora without your hands. Everything runs on one laptop without a graphics card, and three models need the same processor: one hears, one thinks, one speaks.

## Decision

- **A page of its own, `/voice`.** It covers the whole screen, the "back" button of the browser closes it, and a new chat gets its address while you speak.
- **One step at a time:** listen, write the words down, wait two seconds for Edit or Cancel, think, speak, listen again. Each step has its own words and its own movement of the orb. No two models work at the same time, because that is much slower than one after the other.
- **The page notices when you have finished.** It looks only at the loudness. It learns how loud the room is, and 1.2 seconds of silence end your turn. In a very loud place this does not work, and then a tap on the orb ends it. No sound leaves the page before that.
- **The microphone is really off** while Nexora writes, thinks and speaks, when you are muted, when the page is hidden, after 30 seconds without speech, after noise three times, and after logging out. We close it, so the sign of the browser goes off too. Before you speak, the page keeps only the last ten seconds.
- **Your voice cannot approve anything.** What you say is sent like typed text and has the same rights. A memory or a plan waits on its card for a click, and the microphone stays off until you choose or press "Later". Saying "yes" is only a message.
- **Short answers.** Each spoken message is marked in the database, and Python adds a short hint for the model: one or two sentences, no lists, unless you ask for more. The hint itself is not saved, and the page never sees it.
- **The screen of a phone stays on** in voice mode, because a dark screen closes the microphone.

## Speed: what helped and what did not

Our chat model can go on from what it has read before, but only if nothing before the new words has changed. Otherwise it reads its rules again, about 2,400 pieces of text, which takes 40 to 50 seconds on a cool laptop.

| Idea                                                       | Result                                                                                                                       | Kept |
| ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ---- |
| Every spoken message keeps its hint for ever               | The second answer began after 3 to 4 seconds of reading instead of 46                                                        | Yes  |
| A new spoken chat always begins with the same two messages | They can be read before you speak. The first answer then needs 4 seconds of reading instead of 48                            | Yes  |
| Read these rules when voice mode opens                     | "Getting ready" takes about half a second if the model is warm, and one to three minutes after a break                       | Yes  |
| Let you speak during that                                  | Writing the words down took 63 seconds instead of 8. So the page waits, unless you tap the orb                               | No   |
| Load the hearing program while you speak                   | Saves its loading time, 2.5 seconds on a cool laptop and 6 on a hot one. It needs 0.7 GB, only for these moments             | Yes  |
| Load the voice program early too                           | Saves less than a second, and made hearing slower                                                                            | No   |
| Keep one program for all recordings                        | Not built: loading early already saves that time, and one program would hear many recordings, which we do not want (note 13) | No   |
| Choose the language instead of "Automatic"                 | Saves about 2 seconds for each turn. You can choose it on the screen                                                         | Yes  |
| Draw 30 pictures a second instead of 120                   | The moving orb had made the chat model up to a fifth slower. The eye sees no difference                                      | Yes  |

A program that was loaded early has heard nothing. It hears one recording and ends, as before. If nobody needs it, it ends after three minutes, or when you close voice mode.

**From your last word to the first spoken word.** The question was "What are the three primary colours?", on the same laptop on the same day. In the afternoon it was cool, and we measured each part alone. In the evening it was hot and ran at 1.5 GHz, about a third of its best speed, with a second copy of Nexora and other programs open. Those are two real turns in Chrome with a pretend microphone.

| Seconds                    | Cool, sum of the parts | Hot and busy, two real turns |
| -------------------------- | ---------------------- | ---------------------------- |
| Notice that you finished   | 1                      | 1                            |
| Write your words down      | 5                      | 15 and 37                    |
| Time for Edit and Cancel   | 2                      | 2                            |
| Read and write the answer  | 13                     | 27 and 28                    |
| Speaker and first sentence | 2                      | 14 and 12                    |
| **Together**               | 23                     | 60 and 80                    |

- Writing the words down and writing the answer are the slow parts. Both need the processor, so the laptop itself decides most. Close other programs, use the charger, and keep it cool.
- A tap on the orb while the words are shown sends them at once and saves the two seconds.
- We have not measured a whole conversation on a cool laptop yet.

## Consequences

- It is a conversation with pauses, not a phone call.
- If Ollama has not been used for five minutes, it forgets the model, and the next answer waits for it again.
- In a chat that you typed before, the first spoken answer is slower, because the model may have to read that chat.
- While somebody else gets an answer, everything takes longer, and only one person can be heard or can listen at a time.
- It cannot tell people apart. Somebody else in the room can say something to Nexora, but only a click can approve it. Adding a normal task needs no click, as in the chat: you have two seconds to cancel, and the card shows what was added.
