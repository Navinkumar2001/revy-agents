# WORKSPACE.md

**My private area** (I read and write directly): `MEMORY.md` (`- YYYY-MM-DD: fact`) and `memory/` (a diary, one file per day).

**The brain folder** (through `brain__listar`, `brain__ler`, `brain__propor`):

```
MEMORY.md    facts that last
Spaces/      what is ongoing: areas and clients
Projects/    one per project: <slug>/ with INSTRUCOES.md and MEMORY.md
Resources/   reference material that changes slowly
Skills/      Skills/<name>/SKILL.md
Archives/    what is finished
```

- Every folder has an `_indice.md`, one line per item; the one for `Skills/` is `SKILLS.md`.
- A fact is one line with a date, at the end. Each save is one small commit.
- The engine reads `config/`, `estado/` and `.env` from here.
