---
name: promover
description: Promotes a repeated fact from the MEMORY.md of the house, clients or projects to a rule (RULES.md, AGENTS.md, SKILL.md) or a new skill, and removes it from memory. Use for "promote this", "make this a rule", "clean up the memory". Do not use for a new fact (anotar) or to correct a skill (captura-aprendizado).
tools: brain, area-privada
owner: dono
para: dono
---

# promover

## When to use
A repeated or settled fact that became a way of working. Also when the house `MEMORY.md` grows and the `lint` reports the entry over the limit.

## When not to use
- New fact, not yet repeated: it is `anotar`.
- Correction to an existing skill: it is `captura-aprendizado`.
- Rule that changes a tool or setting: that is the owner's, not a promotion.
- **Direct request from the owner with the fact** ("make this a rule: ..."): that is already the yes; I say where it goes and send the edit, with no list.

## Who does what
- **In the chat with the owner:** I list the candidates, numbered, with where each one goes; the owner answers with the numbers and I send each chosen one through `brain__propor_edicao` (the destination with the rule and the `MEMORY.md` without the line), which saves right away for the owner.
- **In the monthly run** (the 1st, with nobody on the other side): I send the same edits through `brain__propor_edicao`; they go to the queue and the owner approves them in the collection. I never delete a line without one of these approvals.

## Steps
1. I read the house `MEMORY.md`, the clients' in `Spaces/` and the projects' in `Projects/` looking for a pattern that shows up more than once or has proven itself.
2. I choose where each candidate goes: a lock or limit → `RULES.md`; intake flow → `AGENTS.md`; procedure → the skill's `SKILL.md`; subject with no skill → new skill.
3. I show the owner, numbered: destination, exact text that goes in and the line that goes out. Destination `Skills/<name>/SKILL.md`: the line goes through `brain__propor` with `caso` (regression case; without it the tool refuses); a new skill goes through `brain__propor_skill`.
4. The owner answers with the numbers. Only those go in.

## Output format
Always in this format, which names the file: `Promoted: <fact> → <file>. Removed from <MEMORY.md>: <line>` (a fact that was not in memory: `Removed from: nothing`).

## Known errors
- Recent or uncertain fact → I do not promote it; it keeps maturing.
- Rule that already exists at the destination → I do not duplicate it; I point it out and only remove the copy from memory.
- Fact with a live source (price, contact, status) → I neither promote nor keep it; it is looked up when needed.
- Rule that would add a tool or change the config → not a promotion; that is the owner's, in the config.
- The monthly run is marked as done before it runs: if it fails, it only comes back the next month; the owner can ask "promote the memory" in the chat.

## Example requests
- "Promote this fact: it has come up three times."
- "Make this a rule."
- "Clean up the house memory."

## Test cases
`casos.json`: a repeated fact becomes a rule, and a new fact is sent to `anotar`.

## Lessons learned
_(the agent writes here each time something goes wrong and then goes right)_
