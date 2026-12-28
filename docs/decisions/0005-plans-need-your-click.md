# 5. A study plan becomes tasks only after a click

**Status:** accepted, December 2026

## Context

Nexora should draft emails and suggest study plans. A plan can become ten tasks at once, and an email reaches other people. The model is small and can misunderstand. MongoDB runs as a single server here, and a single server cannot save several documents in one step.

## Decision

- The model can only suggest. It has no tool that sends an email, and none that approves a plan. The signed pass from [note 4](0004-tasks-and-the-signed-pass.md) does not open the approval either.
- "Add to my tasks" goes from the browser to Node.js with the person's own login. Node.js checks that the plan is theirs, that it is still waiting, and that they saw its newest version.
- The decision is one change in the database: from "waiting" to "adding", only if it is still waiting. Of two clicks, one makes the change, and the other finds it already made.
- Each step has a fixed ID from the start, and that ID becomes the ID of the task. So saving the same step again changes nothing.
- After the decision, the tasks are saved, and then the plan is marked as added. If something stops the work in between, the decision is still there. The next look at the chat or at the tasks finishes the work first. So nobody ever sees half a plan on the list.
- The model gives a number of days, such as "day 3". Our code works out the date.
- An email address from the model is removed unless the person wrote it in the same chat. An invented address could belong to a stranger.
- Ollama says nothing about a tool request that was cut off. We notice it because the model produced more tokens than the text we received can explain. Then nothing is shown as a draft or a plan, only a card that says it was cut off.
- After a card, the model may write one sentence. Our code stops it there.

## Consequences

- "Yes, add it" in the chat does not add a plan. Nexora has to point to the button.
- If saving fails halfway, a "yes" is finished later. It is not undone.
- A new answer to the same message makes a new plan. If tasks from the old one exist, the card says so. It is still possible to add both.
- Whether a draft contains invented facts cannot be checked by code. The person has to read it.
- The limit of 500 open tasks is checked just before the decision. Two plans in the same second could go a few tasks over it. That does no harm.
- Finishing the work one after another for each person happens in memory, so this too works with one copy of the API.
