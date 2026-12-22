---
name: meeting-prep
description: Prepares one page for a client meeting. Use for a summary, an agenda or what to ask before a meeting. Do not use to book or move a time or to write the minutes.
tools: brain
owner: dono
---

# meeting-prep

## When to use
Marina has a client meeting and wants to arrive knowing what to decide.

## When not to use
- Booking a time: it is the Calendar agent.
- Recording what was decided afterwards: it is `anotar`.

## Steps
1. Read the client's project and the latest decisions.
2. Pick out what changed since the last conversation.
3. Write the decision that has to come out of the meeting.
4. List up to three questions for the client.

## Output format
- Four lines: subject, what changes, what to decide, what to ask for.
- Never longer than one page.

## Known errors
- Telling the client's whole history.
- Bringing a number without saying where it came from.

## Example requests
- "Get me ready for the meeting with George."
- "What do I ask Dr. Livia?"
- "One-page summary of Aurora Freight."

## Test cases
`casos.json`: the summary has the decision, and the skill does not touch the calendar.

## Lessons learned
_(the agent writes here each time something goes wrong and then goes right)_
