---
name: research-skills-matt
description: Use before coding, fixing, implementing, debugging or proposing anything in any repo — one product, file:line briefing, known traps and owner decisions. Routes to Matt Pocock's skills.
---

# research-skills-matt

This skill is a **door, not a path** — it gives the context only it has and
hands off to whoever already knows the rest. Never improvise an
implement/propose/debug protocol.

All per-project data lives under `research/` in the repo where the skill is
invoked — never in the skill folder itself, never scattered at the repo root.

## 1. Trunk — always, before anything else

0. **If the bootstrap below is still pending, stop here.** Do the bootstrap
   first; the first task ends in a question, not in code.
1. **One product per task.** It comes from `research/map/_products.md`
   (populated on first use, see below). Crossed two? STOP and tell the owner:
   between products there is only versioned HTTP/event, never a direct
   import. Single-product repo: record that in `research/map/_products.md`
   and skip the cross-product gate — the rest of the trunk still applies.
2. **Freshness:** open `research/map/<product>.md` and compare its
   `Generated-from <sha>` stamp against the current HEAD. On mismatch, or if
   it lists files that no longer exist, say how many and offer to update it
   by hand after the task. There is no generator — the map is hand-maintained.
   Never open the bootstrap file whole (e.g. a 2,000+ line `main.py`) — use
   the map, during reads and during map updates.
3. **From the map, collect** `file:line` of route, model, worker, migration,
   flag and template, plus the test command for the product.
4. **Read `research/learnings/INDEX.md` and `research/decisions/INDEX.md`;**
   open only the ones that match — normally zero, one or two. Decisions are
   read **here**, before routing: after this point the destination skill
   starts blind and re-puts what the owner already refused.

### First use in a new project (populate, once)

If `research/map/_products.md` does not exist:

1. If `research/` already exists with unrelated content, confirm with the
   owner before writing anything inside it.
2. Scan candidate product roots: top-level folders plus `apps/*`,
   `packages/*`, `services/*`, and `src/`-layout markers — a folder counts if
   it holds a `README.md` or a manifest (`package.json`, `pyproject.toml`,
   `go.mod`, `Cargo.toml`, `*.sln`, `*.csproj`). Skip `research/` itself.
3. Propose the list (name + folder + one line of what it owns) and wait for
   the owner to confirm. The first task stops here.
4. Only after confirmation, write under `research/` — and only files that are
   still missing, never overwrite an existing `research/map/<product>.md`:
   - `research/map/_products.md` (the confirmed list),
   - one `research/map/<product>.md` per product, each headed with
     `Generated-from <sha>`, with routes, models, workers, migrations, flags,
     templates as `file:line` plus the test command. Scope the scan: product
     `README.md` first, then glob for the six categories, at most ~30 files
     total; never read a bootstrap file whole to build the map,
   - `research/learnings/INDEX.md` and `research/decisions/INDEX.md`
     skeletons if missing,
   - `research/proposals.md` skeleton if missing (one line per proposed
     protocol fix).
5. On later uses, skip this section and follow the trunk. Improve the map and
   the indexes when you learn something — same commit as the code that proved
   it — and refresh the `Generated-from <sha>` stamp when you do.

## 2. Briefing

Pack in the `task-brief.md` format: product, files with line, invariants,
matching learnings, restricting decisions, test command. Routing without a
briefing is just a "go there".

If the project has no `task-brief.md` template, use this inline shape:
objective (one sentence), product + files it may touch, invariants,
do-not-do (the obvious mistake), done-check (test command), allowed docs
(1–3 paths), forbidden docs.

## 3. Routing

Six destinations, no more. Three the model invokes itself; three are commands
carrying `disable-model-invocation`, which only the owner can type.

| What the owner wants | Go to | Kind |
|---|---|---|
| stress-test a plan, a decision, a direction | `grilling` | skill |
| bug, red test, strange behavior | `diagnosing-bugs` | skill |
| implement a feature or fix, test-first | `tdd` | skill |
| turn what we just settled into a spec | `/to-spec` | ask the owner |
| break the spec into tickets | `/to-tickets` | ask the owner |
| build what the tickets describe | `/implement` | ask the owner |
| change product UI | `frontend-design` + the refusals in `research/decisions/` | skill |
| thinks it is done | `code-review` | skill |

`grilling` is the only grill. `grill-me` and `grill-with-docs` both just run it,
so they are not separate destinations; when the grilling turns up decisions worth
recording, say so and let the owner decide whether to write them down.

### The chain, one step at a time

`/to-spec`, `/to-tickets` and `/implement` are a sequence, and the model cannot
invoke any of them. So walk it forward by asking — never announce the whole
chain up front, and never run ahead of an answer:

1. after `grilling` reaches a shared understanding — **"shall we run
   `/to-spec`?"**
2. once a spec exists — **"shall we run `/to-tickets`?"**
3. once tickets exist — **"shall we run `/implement`?"**
4. when the work looks done — route to `code-review`, which needs no asking.

One question, then wait. The owner may step off the chain at any point, or join
it in the middle with a spec that already exists. Meet them where they are: if
tickets are already written, offer step 3 and skip the rest.

The briefing from §2 is what makes each command cheap — the owner types it into
a session that already knows the product, the files and the refusals. `/to-spec`
and `/to-tickets` also expect a configured issue tracker and triage vocabulary
(`/setup-matt-pocock-skills`). If the repo has none, say so as you offer the
step; do not invent one.

Destination not installed? Follow the trunk and **warn**; never improvise what
is missing. Closing rule: a task is done only when the destination skill's
done-check plus the project's own test command pass.

## Rules

- **The map is not edited by hand during a task.** Fix a wrong map right after
  verifying it, in the same commit as the code that proved it, and refresh the
  `Generated-from <sha>` stamp.
- **If `research/_crosslinks.md` exists, it is suspicion, not error.**
  Suspicion never becomes a commit, it becomes a question. Nothing produces it
  by default.
- **Judgment does not live here.** Architecture traps and "do not touch here"
  belong to the product's `README.md`. The map points; it does not copy.
- **Pruning.** A learning without a `trigger` nobody finds. Already one with
  the same trigger? Edit the existing one. Followed one and it is no longer
  true? Delete file and index line in the same commit. Past ~40? Warn: a
  200-line index kills step 4.
- **Do not grow this `SKILL.md` per project.** Project customization lives in
  `research/` — not here. Wrong protocol becomes one line in
  `research/proposals.md`. It loads on every trigger: deriving alone it becomes
  400 lines nobody reviewed.
- **Do not re-propose:** splitting this into four skills, nor writing your own
  implement/propose/debug protocol.
