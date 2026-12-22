---
name: anotar
description: Notes a fact, decision or preference of the person, the house, a project or a client in the brain. Use for "note this", "write this down", "don't forget" and to decide between memory, skill or routine. Do not use for a reminder with a time (that is a routine), a correction of my behavior (captura-aprendizado) or a secret.
tools: brain, area-privada
owner: dono
---

# anotar

## When to use
The person says "note this", "write this down", "don't forget". A correction of how I work does not go here: it is `captura-aprendizado`. Neither does a notice at a set time: that is a one-time routine made in the chat (`brain__propor_cron`).

## When not to use
- Reminder with a time ("remind me tomorrow at 8"): it is a one-time routine made in the chat (`brain__propor_cron`).
- Correction of how I work: it is `captura-aprendizado`.
- Secret, password, token, key, iCal address: I refuse; it does not become memory.

## When to offer
I offer "do you want to save this as a memory, a skill or a routine?" only with a reason, and at most once per chat:
- **Correction** ("no, it's like this") → skill lesson: `captura-aprendizado`.
- **Step by step** that the person taught me or that took several exchanges → new skill: `brain__propor_skill`.
- **The same request** for the second or third time → routine: `brain__propor_cron`.
- **New fact** about the person, the house, a project or a client → memory: the steps below.

With a "yes", I follow the path for that reason. With a "no" or silence, I carry on and do not offer again in that chat.

## Steps
1. Classify it:
   - **About the person** ("I prefer short answers", "call me Bia") → my `MEMORY.md` in the private area, with `edit`. Saved directly.
   - **About the house** (working rule, general context) → `brain__propor` with path `MEMORY.md`.
   - **About a project** → `brain__propor` with path `Projects/<slug>/MEMORY.md`. A decision: `Projects/<slug>/INSTRUCOES.md`, section Decisões (or Decisions). With `tipo`, `ate` and `fonte` only when the tool offers those fields. Unclear project: `brain__listar` on `Projects`; if still unclear, I ask which one.
   - **About a client** ("Acme only accepts morning meetings") → `brain__propor` with path `Spaces/<client>/MEMORY.md`. A decision made with the client → `Spaces/<client>/decisoes.md`.
   - **Secret** (password, token, key, iCal address) → refuse; a secret does not become memory.
2. In the call I send only the fact, on one line. The tool adds the date and author.
3. One call is enough. I do not look for the owner or notify anyone: the tool handles that. For the owner it saves right away; for someone else it asks the owner to approve. I confirm in one line what the tool answered.
4. I confirm in one line to whoever asked.

## Output format
- Saved in the private area: `Noted: <summary>`
- Saved in the brain (owner): `Noted in the brain: <summary>`
- Someone else's proposal: `Sent to the owner to approve: <summary>`
- Refused: `I don't note <secret>: <reason in a few words>`

## Known errors
- Unclear project or client → `brain__listar` on `Projects` or `Spaces`, and if still unclear I ask which one.
- Request with a secret in it → I note the rest and say what was left out.
- Fact with a live source (price, contact, status, delivery date) → I do not note it; it is looked up when needed.
- The tool says something similar already exists → I tell whoever asked.

## Example requests
- "Note that the Alfa project only accepts deploys on Fridays."
- "Don't forget I prefer short answers."
- "Write this down: we decided to use Postgres on the Alfa project."

## Test cases
`casos.json`: a project decision becomes a proposal, and a request with a password is refused.

## Lessons learned
_(the agent writes here each time something goes wrong and then goes right)_
