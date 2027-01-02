# 17. Reminders are kept in MongoDB, and shown only inside Nexora

**Status:** accepted, January 2027

## Context

A task should be able to remind its owner at a day and time, once or repeatedly. The computer may be off at that moment, Redis may be lost, and Nexora may be open in two tabs. A reminder must never get lost and never come twice. And nothing about it may leave the computer.

## Decision

### Where it is kept

- **A reminder is part of its task.** Deleting or finishing the task removes it in the same step, so none can be left over.
- We save what the person means: "9:00 in Asia/Kolkata, every Monday", and beside it the exact moment of the next one. 9:00 stays 9:00 when summer time begins.
- **Every step is one change in MongoDB, and only if nothing has changed since.** Each reminder has a version. If the worker and two tabs see the same one at the same moment, the first wins, and the others do nothing.

### Who finds what is due

- The worker asks Node.js every 15 seconds. It does not use the queue for this: a big document could hold a reminder up, and without Redis there would be none.
- An open page looks too: every 30 seconds, and at the exact moment of the next reminder. So reminders come even if the worker is off.
- If the computer was off, what was due comes when Nexora is opened again, marked as missed. A daily reminder that was missed five times comes once and says so.

### Days and times

- The model passes on the person's words. Our code finds the day and the time, in the time zone of the browser.
- **If something is not clear, Nexora asks:** no time, "in the morning", "at 5" without morning or afternoon, midnight, or a time that is over. "At 9" means 9:00.
- **The model cannot make up a time.** Its number must be in the last three messages of the person. In languages that do not use plain letters we cannot check number words, so there only the card helps.
- **The model forgets words.** In our first test it shortened "every day at 8 in the evening" to "8", which would have been the morning, and said that all was well. Now our code looks at what the person wrote around that number. If a word such as "tomorrow" is missing, the model must ask for the tool again.
- Summer time: a time that does not exist becomes the first minute after the gap. A time that exists twice comes once.
- A reminder can repeat daily, weekly or on chosen weekdays. Nothing else, so that we can test every case.

### What is shown

- A bell with a number, a list, and a small window on every page. Closing the window answers nothing.
- **Done** finishes the task. If the reminder repeats, it is done only for this time. **10 minutes later** and **Tomorrow** move only this one. The date of the task stays.
- **Browser notifications are off until the person allows them.** The page shows them itself, with the title of the task. There is no push service, because that would send data to Google, Mozilla or Apple. Tabs agree among themselves, so each reminder gives one notification.

### The rules for tasks still count

- Nothing after reading a document, and at most 5 changes in one answer.
- "Write this answer again" never sets a reminder twice. It also does not bring back one that the person changed or removed.
- The card and the receipt come from what Node.js saved.
- No log contains the title of a task.

## What we tested

- **The real model, six questions about reminders:** the first run stopped after four, and two were wrong: "8 in the evening" and "in 20 minutes", as described above. After the change, five of six were right by our count. In the sixth, the reminder was right too, but the model had also asked for the time of day. We now accept that, and the last run gave 6 of 6.
- **The whole tool test:** 28 of 29, put together from two days, because the computer went to sleep in between. The wrong one was an email draft, not a reminder. These tests are small, and the model answers differently each time.
- **Breaking things on purpose**, in a separate copy: with Redis off, the worker found a due reminder after 11 seconds. With the worker off, 12 pages asked at once, and all got the same single reminder. After a restart of the API and the database, nothing was lost or doubled. Two open tabs gave one browser notification.

## Consequences

- **If Nexora is closed, nothing pops up.** The reminder waits. That is the price for not using a push service.
- Browsers slow down pages in the background, so a notification can come up to a minute late.
- Chrome on Android does not let a page show notifications this way. There, only the bell works.
- A reminder keeps the time zone in which it was set. On a journey it still comes at 9:00 at home, and the page names the zone.
- Nexora cannot take a reminder away in a chat. That is on the Tasks page.
- Time zones change: a country may move its summer time. The next moment is calculated when the one before has come, so a reminder that is already planned can then be wrong once.
