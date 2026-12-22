---
name: fee-reminder
description: Writes the reminder for an unpaid monthly fee in the firm's tone. Use for a follow-up, a reminder or preparing the call about a late fee. Do not use for an overdue tax or for a new proposal (build-proposal).
tools: brain
owner: dono
---

# fee-reminder

## When to use
Marina asks to follow up with someone, remind a client of a fee or know what to say on the call.

## When not to use
- Overdue tax: it is `explain-tax`.
- Client who has not signed yet: it is `build-proposal`.

## Steps
1. Check how many days the fee is late and whether the client has been late before.
2. Up to 5 days: no reminder. From 5 to 14: first reminder in writing. From 15 on: a call from Marina.
3. Write up to four sentences: the amount, the easy way out and the sign-off.
4. Show the text and wait for the yes. Nothing is sent before that.

## Output format
- Reminder: the text ready to send, with the recipient below it.
- Call: three points, with the opening line.

## Known errors
- Mentioning a penalty in the first reminder pushes the client away.
- Chasing someone who paid yesterday: check the payments before writing.

## Example requests
- "Write the reminder for Lotus Studio."
- "What do I tell Aurora Freight?"
- "Who do I need to follow up with today?"

## Test cases
`casos.json`: the first reminder has no penalty in it, and after 15 days the answer is a call.

## Lessons learned
_(the agent writes here each time something goes wrong and then goes right)_
