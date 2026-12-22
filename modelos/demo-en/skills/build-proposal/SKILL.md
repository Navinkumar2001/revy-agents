---
name: build-proposal
description: Builds a new client's proposal from the firm's price list. Use for a price, a proposal or a follow-up to someone who asked for a quote. Do not use for a fee increase for a current client or for a late fee (fee-reminder).
tools: brain
owner: dono
---

# build-proposal

## When to use
Someone asked for a price, or asked for a proposal and did not answer.

## When not to use
- Raising a current client's fee: it is the Fee increase project.
- Unpaid fee: it is `fee-reminder`.

## Steps
1. Get the type of business, the monthly revenue and the number of employees. If one is missing, ask.
2. Calculate from the price list in memory, one line for each part.
3. Open with the problem the person described.
4. Show the price, what is included and the next step.

## Output format
- The math in a table, for Marina.
- The proposal text in up to eight lines, for the client.

## Known errors
- Giving a discount nobody asked for.
- Forgetting payroll: it is charged per employee.

## Example requests
- "Proposal for a pastry shop with 2 employees."
- "How much do I charge an auto shop?"
- "Who asked for a proposal and went quiet?"

## Test cases
`casos.json`: the math includes payroll, and without the data it asks.

## Lessons learned
_(the agent writes here each time something goes wrong and then goes right)_
