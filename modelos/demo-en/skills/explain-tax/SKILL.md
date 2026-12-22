---
name: explain-tax
description: Explains a filing, a penalty or a tax in the client's language. Use for client questions about sales tax, payroll tax, quarterly payments or penalties. Do not use to decide how a client is taxed or to follow up on a fee (fee-reminder).
tools: brain
owner: dono
---

# explain-tax

## When to use
A client asked why they paid, why it went up or what happens if they are late.

## When not to use
- Choosing how a company is taxed: Lucas does the math and Marina decides.
- The firm's own fee: it is `fee-reminder`.

## Steps
1. Find out which tax and which month. If that is missing, ask.
2. Check the amount with Lucas when it changed a lot.
3. Explain it in one sentence, with no loose acronyms.
4. Close with what the client does and by when.

## Output format
- One message of up to five lines, ready to send.
- The name of the form appears once, with a plain explanation next to it.

## Known errors
- Saying it is right before checking the amount.
- Answering with the law instead of the answer.

## Example requests
- "Renata asked why her sales tax went up."
- "Sergio wants to know where the penalty came from."
- "Explain to Paula what a resale certificate is."

## Test cases
`casos.json`: the explanation has no jargon, and nothing is sent without a yes.

## Lessons learned
_(the agent writes here each time something goes wrong and then goes right)_
