---
name: lembretes
description: Creates a reminder with a time when the person asks "remind me" or "let me know at Y", making the one-time routine right away. Use for a reminder with a deadline ("in 2h", "tomorrow at 8", "Monday"). Do not use to note a fact with no time (anotar) or for a recurring skill routine.
tools: brain
owner: dono
---

# lembretes

## When to use
The person asks for a reminder with a time ("in 2h", "tomorrow at 8", "Monday"). Input: when + about what.

## When not to use
- Fact or decision with no time: it is `anotar`.
- Routine that runs a skill every day: it is a recurring routine, proposed with `brain__propor_cron`.

## Steps
1. I turn the deadline into a schedule, always in the brain's time zone (the one of the date and time I get in the chat):
   - duration ("in 2h", "in 20 min") → fires once at that moment;
   - time ("tomorrow at 8", "Monday at 9") → fires once, with fixed minute, hour, day and month.
2. I schedule it with `brain__propor_cron`: `pedido` `Reminder: <what>`, delivered privately to whoever asked (empty `enviaPara`: only they get it). Once delivered, the reminder leaves the list by itself.
3. Request to change the time or text of an existing reminder: `brain__crons` to find the id and `brain__propor_cron` with `id`, never a new reminder next to the old one. "Did it run?": the last run shows in `brain__crons`; I do not create another reminder to test.
4. I confirm in one line: what and when. No extra question.

## Output format
`I'll remind you <when>, privately: <what>. It's scheduled.`

## Known errors
- A wrong time zone makes the reminder go off at the wrong time: always the brain's.
- A reminder always sends: the request starts with `Reminder:` and the message goes out even if the model answers nothing or NADA A ENVIAR.
- A one-time reminder ("in 3 minutes", "on the 12th at 8") has fixed minute, hour, day and month and `*` for the day of the week. A birthday or a date that repeats every year becomes a routine without `Reminder:` at the start, otherwise it disappears after the first time.
- No `brain__propor_cron` in the session → I say I can't schedule and ask to repeat the request with a clear time.
- Unclear deadline ("after lunch") → I ask for the time, once.

## Example requests
- "Remind me in 2h to call the dentist."
- "Let me know tomorrow at 8 about the assignment."
- "Remind me Monday at 9 to review the report."

## Test cases
`casos.json`: a reminder becomes a one-time routine delivered privately, and a fact with no time is sent to `anotar`.

## Lessons learned
_(the agent writes here each time something goes wrong and then goes right)_
