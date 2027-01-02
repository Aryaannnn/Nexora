# 4. Tasks belong to Node.js, and Python shows a signed pass

**Status:** accepted, December 2026

## Context

Nexora should read, add and complete tasks. These are the first tools that change something. Node.js checks who someone is and owns the data. The model runs in Python, can be wrong, and must never decide whose tasks it touches.

## Decision

- Only Node.js reads and writes tasks. Python asks it, through `/internal/tasks`.
- For each answer, Node.js signs a pass with the user's ID, the answer's ID and an end time 5 minutes later. Python shows the pass with every request, and Node.js reads the user from it.
- A pass works only while its answer is being written, even if the 5 minutes are not over.
- The key for passes is made from `ACCESS_TOKEN_SECRET`, but it is a different key. A pass is not a login, and a login is not a pass. Python has no key, so it cannot make a pass.
- The model never sees the pass. The card in the chat is made from what Node.js saved, not from what the model says.
- A clear request in the chat counts as permission, so there is no second question. In return, every change has a card, one answer can make at most 5 changes, and no tool can delete.
- When several tasks match, nothing changes and Nexora asks which one. Node.js compares with the user's own words, because the model likes to guess.
- Each task that Nexora adds remembers its chat message. A new try at the same message adds nothing. After an edit, a task with a similar title is updated instead.
- Setting a reminder is such a change too, with the same pass and the same limits. [Note 17](0017-reminders.md) describes it.
- The model passes on words such as "Friday". Our code finds the date, in the time zone of the browser and from the moment the message was sent.

## Consequences

- Whether a sentence is a request is still decided by a small model. It can be wrong, and then the card shows it.
- After an edit, a task with quite different words counts as a new one: "Get milk" is not recognised as "Buy milk". The old task stays, because Nexora cannot delete it.
- If you delete a task and then ask for the same answer again, Nexora can add it again, because nothing remembers deleted tasks.
- An answer that changed a task is saved even if it has no text. Otherwise the change would go unnoticed.
- The list of running answers is in memory, so this works with one copy of the API.
- Text in a tool result could now try to cause a change. The results come from our own code, the user's own tasks and a weather service, and the limits above keep the damage small. A tool that reads websites or email will need more than this.
