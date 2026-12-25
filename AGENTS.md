# AGENTS.md

For whoever changes this code, a person or a coding agent. The names in the code are Portuguese:
[docs/en/glossario.md](docs/en/glossario.md) translates them.

## Two folders

- **Engine** (this repo): the agent gateway (OpenClaw), MCP servers, dashboard, timer and operations.
- **Installing on someone's computer:** follow [INSTALAR.md](INSTALAR.md), or [docs/en/install.md](docs/en/install.md) in English.
- **Workspace** (each installation's private repo): `config/`, `estado/`, `privado/`, `Skills/`, `Projects/`, `.env`.

The engine finds the workspace through `BRAIN_WORKSPACE`. Machine names and enabled modules come from the workspace's
`config/cliente.json`, read by `ops/comum/cliente.mjs`.

## Map

| Folder | What lives there |
|---|---|
| `ops/agente/` | the gateway config, generated from `config/pessoas.json`; agents, delegation, the `brain-tetos` plugin |
| `ops/claude-code/` | runs the official `claude`: one worktree per chat, permissions and git locks |
| `ops/esteira/` | the Developer agent's pipeline, from request to PR |
| `ops/aprovacao/` | the "yes" before an action with an outside effect; scheduled routines |
| `ops/rotinas/` | event routines: queue, sources, review delivery |
| `ops/empresa/` | the knowledge folder: `brain` MCP, proposals, search, memory, git sync |
| `ops/conexoes/` | Composio, external MCPs, browser |
| `ops/canal/` | Telegram, WhatsApp, notices |
| `ops/pessoas/` | people, owner and team member roles, passwords |
| `ops/docker/` | the image's entry point and service supervisor |
| `ops/operacao/` | services, timer, installer, diagnostics, backup, spending |
| `ops/observabilidade/` | one row per answer (table `turnos`), for the Monitor screen |
| `ops/comum/` | shared base: roots, database, paths |
| `site/servidor/` | the dashboard server, one module per screen |
| `site/publico/` | the dashboard's plain HTML, CSS and JS; design rules in `site/DESIGN.md` |
| `entrar/` | the Cloudflare Worker that "Continue with Google" passes through; it doesn't run in the installation ([entrar/README.md](entrar/README.md)) |
| `modelos/` | the templates for a new workspace and for the demo |
| `vendor/` | copies of third-party skills, with their licenses and origins |

Some modules named `prospeccao` are empty: they hold the place of an agent that isn't part of this repository. Leave them.

## Test

- `npm ci`, then `node --test <file>`. One file at a time while you work.
- Tests with Postgres need `BRAIN_DB_URL_TESTE`, a database only for tests. Without it they skip.
- Screen tests (`site/servidor/*-layout.test.mjs`) need Chrome. Without it they skip.

## Rules the tests enforce

- No real person's name in code, tools or screens.
- The client's data comes from `raizDoWorkspace()` and code from `raizDoMotor()`. Never climb folders with `../..`.
- On-screen text is Portuguese inside `tx('...')`, with English in `site/publico/idiomas/en.mjs`.
- Secrets never go in the repo. State files are written with `gravarAtomico`.
- A new module stays behind `modulos.<name>` in `config/cliente.json`, off by default.
