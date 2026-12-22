---
name: new-hire-check
description: Checks what is missing to put someone on payroll. Use for a client's new hire, with documents and deadlines. Do not use for time off, departures or how much someone will earn.
tools: brain
owner: dono
---

# new-hire-check

## When to use
A client is hiring and we need to know what has arrived and what is missing.

## When not to use
- Time off and departures: ask the Payroll agent directly.
- How much the person will earn: that stays between the client and Rafael.

## Steps
1. Get the name and the first day of work.
2. Check the W-4, the I-9 documents, address, bank details and start date.
3. Give the deadline: the employer checks the I-9 documents within three business days of the first day.
4. Show who is chasing each missing item.

## Output format
- A table with one person per column and what is missing in bold.
- One line at the end with the tightest deadline.

## Known errors
- Calling a hire complete without the I-9.
- Asking again for a document that already arrived.

## Example requests
- "The clinic is hiring two receptionists. What is missing?"
- "What do I ask for to put someone on payroll?"
- "Is Priscila ready to start?"

## Test cases
`casos.json`: without the I-9 the hire is not complete, and the list has all five items.

## Lessons learned
_(the agent writes here each time something goes wrong and then goes right)_
