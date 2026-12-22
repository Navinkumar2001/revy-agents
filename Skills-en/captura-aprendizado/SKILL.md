---
name: captura-aprendizado
description: Takes the person's correction to the Lessons learned of the right skill; the owner's is saved right away, someone else's goes to the owner to approve. Use for "that went wrong, do it like this", "next time", "fix that skill". Do not use for a new fact (anotar).
tools: brain, area-privada
owner: dono
---

# captura-aprendizado

## When to use
The person corrects my behavior or reports that something failed. An everyday new fact does not go here: it is `anotar`.

## When not to use
- Everyday new fact: it is `anotar`.
- Correction that changes a tool or a setting: that is config, not a skill.

## Steps
1. I find the skill that owns the subject: `brain__ler` on `SKILLS.md` and on the candidate `SKILL.md`.
2. I write the lesson on one line: `<what went wrong> → <what to do instead>`.
3. I write the regression case: `nome`, `pedido` (the question that went wrong), `espera.skill` with the skill's name and one criterion (`citar`, `naoCitar`, `fonte`, `ferramentas` or `naoFazer`). Without a case, the correction does not go in.
4. `brain__propor` with path `Skills/<name>/SKILL.md`, `texto` and `caso`. The line goes at the end of the file, which is the Lessons learned section, and the case goes in `casos.json` with `regressao: true`.
5. I say what the tool answered: saved (owner) or sent to the owner to approve.

## Output format
- Owner: `Saved, in the <name> skill: <summary>`
- Someone else: `Sent to the owner to approve, in the <name> skill: <summary>`

## Known errors
- I can't tell which skill → I ask, I don't guess.
- Correction that applies to everything, not to one skill → I propose it in `RULES.md`, as a candidate rule.
- Correction that is only the person's taste → my personal `MEMORY.md`, directly.
- Subject with no skill → I say there is none and suggest `brain__propor_skill`.
- Request without `caso` → the tool refuses; I write the case before proposing.
- Case with another skill's `espera.skill` → the tool refuses; I fix the name.
- I do not overwrite an old lesson: I add a new line.

## Example requests
- "That went wrong, do it like this next time."
- "Fix that skill: the PDF has to come out without a cover."
- "That's not it, the report only looks at the last 48 hours."

## Test cases
`casos.json`: a correction to the right skill becomes a proposal, and a new fact is sent to `anotar`.

## Lessons learned
_(the agent writes here each time something goes wrong and then goes right)_
