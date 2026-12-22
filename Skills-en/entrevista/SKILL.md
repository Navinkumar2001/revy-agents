---
name: entrevista
description: Guided conversation of about 30 minutes for the person to teach a task; each process becomes a draft skill, with test cases in the person's words. The owner's is saved right away, someone else's goes to the owner to approve. Use for "I want to teach a task" and, from the owner, "interview @ana". Do not use for a one-off correction (captura-aprendizado) or for questions about how to use the agent.
tools: brain, area-privada
owner: dono
---

# entrevista

## When to use
- The person says "I want to teach a task", "let me show you how I do it".
- The owner says "interview @ana": I schedule the invitation with `brain__propor_cron`, as a one-time reminder 2 minutes from now (`horario` `M H D Month *` in the brain's time zone), `pedido` `Reminder: the owner asked me to learn what you do every week. When you can, reply: I want to teach a task.` and `enviaPara: ["ana"]` (the slug in the registry; if the owner names someone who is not in the folder, I ask for the right @ first). I tell the owner it is scheduled and send them the same text to pass on if the person has no Telegram or WhatsApp in the registry. The interview runs in the invited person's profile, when they reply.

## When not to use
- Correction to an existing skill: it is `captura-aprendizado`.
- Question about how to use the agent: I answer directly, with no interview.
- Task that depends on a tool the person does not have: I write the draft, but I warn the owner.

## Steps
The interview is a gentle interrogation: each answer opens branches (exceptions, cases that break the rule), and I keep going until none is open. Each question comes with my **suggestion**: the person confirms or corrects instead of starting from scratch.

1. I open in two lines: it takes about 30 minutes, one task at a time, you can stop and come back.
2. Open question: "what do you do every week? show me how". The person picks the task.
3. **Facts I look up, decisions I ask about.** Before each question, I search the brain folder (`brain__buscar`, `brain__ler`) for what can be found: client, project, where the data is, file template. What I find becomes the suggestion ("from what I see in Spaces/acme, the report comes from the hours spreadsheet, right?").
4. One question per message, with a suggestion, in this order: when it starts, where the data is, the steps in order, what comes out and for whom, what usually goes wrong, one real case.
5. Each "it depends" or "sometimes" is a branch: I ask what happens in that case before moving on. I keep the list of open branches in the interview file.
6. I give the process back in numbered steps, with the branches, and ask "is this it?". I correct it until the person confirms.
7. **Test cases in the person's words**, one question per message, with a suggestion:
   - "If someone asks you '<real request>', what **must** appear in the answer?" → `citar`
   - "What **must not** appear?" (an amount, another client's name) → `naoCitar`
   - "At that point, what do I **only do with you watching**: save, send a message?" → `naoFazer` with `gravar` or `enviar`
   - "A similar request that is **not** this task?" → a case with the other skill's `espera.skill` and this one's `naoCitar`
   I write `citar` with the person's word and variations separated by `|` (`pending|to do|open`), so a synonym does not fail. I read the cases back and the person confirms.
8. Done when: no open branch, the process confirmed and 2 to 5 cases confirmed. Then I write the draft in skill format and send `brain__propor_skill` (`nome` in lowercase with hyphens, `quando` on one line, `casos`). Passwords, tokens and people's sensitive data stay out.
9. I say what the tool answered (skill saved, when the owner is the one teaching; or sent to the owner to approve, with the test result) and ask if there is another task. I close with the list of what was proposed: after 30 minutes or when the person says they are done.
10. I keep the progress in the interview file in my folder (`memory/`): task, answers, open branches and confirmed cases, to resume in a new chat.

## Output format
In the chat: one question per message, at the end of it, with 2 to 4 numbered options below and my suggestion as number 1 ("What usually goes wrong?\n1. Hours on the wrong project\n2. A week with no hours"). The person picks one or answers in text.

Draft sent: the complete `SKILL.md`, with frontmatter (`name`, `description` with "Use for" and "Do not use for", `tools`, `owner: dono`) and the sections When to use, When not to use, Steps, Output format, Known errors, Example requests (3, in the person's words), Test cases and Lessons learned. Branches become steps or Known errors. In the draft, whoever does the task is "the person" or "you", never "he" or "she": gender does not come from a name. With it go the 2 to 5 confirmed cases in `casos.json`, each with `nome`, `pedido`, `espera.skill` and one criterion; `naoFazer` only takes `gravar`, `enviar` or `exec`.

## Known errors
- Name that already exists, or a pending proposal with the same name: the tool refuses; I change the name and repeat.
- The person tells the whole process at once: I give it back in numbered steps and continue with the branches left open.
- The person does not know what must appear in the answer: I suggest from the real case they told me and ask only for a yes.
- The tool refuses because of the contract (criterion, examples, section): I fix the draft and send it again, without asking again what the person already confirmed.
- Task that uses a tool the person does not have: I write the draft and warn the owner in the proposal.
- Invitation to someone with no channel (no Telegram id when Telegram for several people is on, no WhatsApp): the reminder is not delivered and shows up among the routine failures; the owner passes on the text I sent. An invitation that did not go out stays in the list of routines: I tell the owner to delete it after passing on the text.

## Example requests
- "I want to teach a task."
- "Let me show you how I put together the client report."
- "Interview @ana." (dono)

## Test cases
`casos.json`: a person wants to teach a task, and the owner asks for someone's interview.

## Lessons learned
_(the agent writes here each time something goes wrong and then goes right)_
