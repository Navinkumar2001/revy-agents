---
name: lint
description: Checks the health of the brain folder (broken path, outdated index, orphan file, skill outside the quality contract, fact with no date, entry too large). Use for "run the lint", "is anything off in the brain?" and in the weekly cron. Do not use to fix things on its own, approve a proposal or test a skill's behavior.
tools: brain
owner: dono
para: dono
---

# lint

## When to use
Explicit request, weekly cron, or before closing a batch of changes in the folder.

## When not to use
- Fixing the finding: no; the capture skill or the owner does that.
- Saving without the owner asking: no; the lint only points things out.
- Testing a skill's behavior: that is the quality runner, not the lint.

## Input
Nothing. Optional: `--json` for structured output.

## Steps
1. Run from the workspace root: `node "$BRAIN_MOTOR/ops/skills/lint.mjs"` (the code belongs to the engine, which the gateway puts in `BRAIN_MOTOR`; the workspace comes from `BRAIN_WORKSPACE`). The script only reads, and exits with code 1 when there is an error.
2. Report briefly: errors first, info after, with `file:line`.
3. Fix nothing on its own. It only points; the fix comes later, on request.

## What it checks
- path quoted in backticks that does not exist (except in a dated note and in `docs/historico.md`, which are records)
- folder with no `_indice.md`, item missing from the index (orphan), listed item that is gone
- skill with no `SKILL.md`, missing from `SKILLS.md`, with bad frontmatter or a tool that is not in `TOOLS.md`
- skill whose description lacks a trigger and a boundary, with no "When not to use", without 3 examples, without `casos.json` or with a case without `espera.skill`
- `casos.json` with fewer than 2 or more than 5 cases, or with a secret or sensitive value
- fact with no date in `MEMORY.md` and in the projects' ones
- `CLAUDE.md` with more than one line; `AGENTS.md` and what it tells the agent to read above 8.5 KB
- empty Lessons learned section (info only)

## Output format
`Lint: <n> error(s)`, followed by one line per finding. No errors: `Lint clean.`

## Known errors
- `node` not in `PATH` → the gateway already depends on Node; I tell the owner instead of trying another path.
- An entry over the limit is almost always a large `MEMORY.md` → I suggest turning a repeated fact into a rule or moving a project fact to the project's `MEMORY.md`.

## Example requests
- "Run the lint."
- "Is anything off in the brain folder?"
- "Check the skills before I approve."

## Test cases
`casos.json`: clean folder, broken path and skill outside the contract.

## Lessons learned
_(the agent writes here each time something goes wrong and then goes right)_
