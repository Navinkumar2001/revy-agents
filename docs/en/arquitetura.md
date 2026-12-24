# Architecture: message flow and permissions

*[Em português](../arquitetura.md), the full version with the helper (subagent) limits and Telegram routing in detail*

This complements `AGENTS.md`. Names in the code are Portuguese; the [glossary](glossario.md) translates them.

## Who talks to the engine

```
Telegram (Revy's bot and one bot per agent) / WhatsApp ──► OpenClaw gateway ──► agent (model) ──► tools
Dashboard (chat)        ──► gateway.sh agent ─┘                   │
Dashboard (Claude Code) ─► ops/claude-code/execucao.mjs ──► `claude`
Pipeline (Developer)    ─► ops/esteira/ ──► one `claude` per stage │
Timer (routines)        ─► ops/operacao/timer.mjs ──► gateway      ▼
                                       brain MCP · Composio · browser · the workspace's MCPs
```

- **Gateway.** `ops/agente/config.mjs` generates its config from `config/pessoas.json`; `ops/agente/gateway.sh` starts it.
  Telegram comes in through each person's binding. WhatsApp is an optional module (`ops/canal/whatsapp.mjs`). With the
  `telegramAgentes` module, each agent can have its own bot.
- **Dashboard.** `site/servidor/server.mjs` calls the gateway with
  `gateway.sh agent --agent <entry> --session-id <chat>` (`site/servidor/agente.mjs`).
- **Claude Code.** `site/servidor/claude-code.mjs` brings together sign-in, repo, worktree (`ciclo.mjs`), permissions and
  `execucao.mjs`. It only runs the official `claude` binary, on the owner's subscription.
- **Developer on Telegram.** The owner's message to a pipeline agent's bot doesn't reach the gateway's model: the plugin hands
  it to the dashboard over loopback, which moves the card. A new card only opens after the owner's "yes"
  (`ops/canal/telegram-painel.mjs`, `ops/canal/proposta-de-card.mjs`).
- **Tools.** The `brain` MCP per person (`ops/empresa/brain-mcp.mjs`: read, search, propose), Composio
  (`ops/conexoes/composio-mcp.mjs`), the browser (`ops/conexoes/navegador-mcp.mjs`) and the workspace's own MCPs
  (`config/mcps.json`). When an integration fails twice in a row, the agent is told for 15 minutes that it is down.
- **Timer.** `ops/operacao/timer.mjs` has a fast part (every minute: routines on time, resuming after a "yes") and a slow one
  (every 15 minutes: sync, expiry, git).

## Permission model

| Concept | Rule | Where |
|---|---|---|
| **Owner** | The person with `dono: true` in `config/pessoas.json`. Exactly one per installation. Gets the bot, the approvals and the widest tools. | `ops/pessoas/pessoa.mjs` |
| **Team member** | Anyone else registered. Has a private area and can't see anyone else's. Never has a shell or a browser. | `ops/pessoas/`, `privado/<person>/` in the workspace |
| **Agents per person** | Each person has Revy and any agents they create. Gateway entry: `person` or `person--agent`. Each agent only sees the accounts ticked for it. | `ops/agente/agentes.mjs`, `config/agentes.json` |
| **Account owner** | Each Composio account is the team's or "Only mine". "Only mine" never reaches a team member, not even through an agent. | `ops/conexoes/composio-donas.mjs` |
| **A team member's accounts (two gates)** | Their Revy has no accounts. Inside an agent shared with them, they use an account only if it is ticked on the agent **and** on their own record, and belongs to the team. The config generates only that intersection, and the adapter checks again on each call. | `contasDoColaborador` in `composio-donas.mjs` |
| **Writing to the brain** | The agent doesn't write to the knowledge folder: it proposes, and the proposal goes in after a "yes". | `ops/empresa/brain.mjs`, `fila.mjs` |
| **Approval** | A tool with an effect outside the chat is blocked and the request is stored for 30 minutes (10 when the question goes out on Telegram or WhatsApp). The owner accepts with the button or answers "yes"; the agent repeats the call and it passes once. Text from a page or from voice never approves. A team member's request goes to the owner, unless the owner turned on `agirSemAprovacao` for them: then they confirm it themselves. | `ops/aprovacao/aprovacao.mjs`, `ops/agente/plugin/` |
| **Acts on its own** | A per-agent choice, off for every agent; the owner turns it on one agent at a time in Configure, with their password, checked on the server. It lives in the database (migration 040), outside git: whatever `config/agentes.json` says is ignored, and every change goes to the bell and to `autonomia_historico`, with who and when. `ops/aprovacao/autonomia.mjs` decides inside `avaliarChamada` and `semPerguntar`, the same in the gateway and in Claude Code, in chat, on Telegram and in routines. When on, the agent does everything without asking except in three cases: spending money, deleting for good, and changing passwords or access. Issuing, cancelling or correcting a tax invoice counts as money, since it creates tax; changing DNS counts as access, since it can divert the site and email. `tres-casos.mjs` recognizes them from the tool name, the parameters and the hint the app gives (`dicas.mjs`); when unsure between them, it asks. No database or an unknown agent: it asks. When on, the three cases also cover tools that pass without a card (`pagarboleto` from a workspace MCP) and the browser in Claude Code, except QA's own clean one. For `gh` and `git` in event routines it is the other way around: only what is listed in `tres-casos-comando.mjs` passes. Whatever such a command reads or publishes (pipe, `--body-file`, gist, release) must be a file inside the work folder, with no secret and no link leading out; otherwise it asks. That covers plain reads too (`cat`, `sed`, `git show`), which the hook checks on disk, and published text that looks like a token or key also asks, as does `git` output sent down a pipe and any command run while the terminal sits outside the folder. Git runs with `core.symlinks=false` in these routines, so a link brought by a PR becomes plain text. Another agent cannot change a routine, skill or instruction that an agent acting on its own follows: it goes to the queue and waits for the owner (`autonomia-dos-outros.mjs`); memory is still written directly. Turning it off takes effect on the next action, mid-turn too. When another agent calls it, the strictest agent in the chain wins; collaborators need `agirSemAprovacao` in their profile. When off, "Always allow" on the card frees one action in one account. The usage log keeps the account, the destination and the result of each action. An agent that reads a malicious text can be tricked, and the screen says so before turning it on. It is not a barrier for an agent with a shell, which reaches whatever the server reaches. | `ops/aprovacao/autonomia.mjs`, `tres-casos.mjs`, `autonomia-banco.mjs` |
| **Limits** | A maximum of tool calls per turn and of spending per person per day, in `config/tetos.json`. | `ops/operacao/consumo.mjs` |
| **Helpers** | With the `subagentes` module, an agent can open up to 4 copies of itself, with exactly its own permissions. A helper never asks for approval and never opens another. Dashboard only. | `ops/agente/ajudantes.mjs` |
| **Claude Code** | Owner only. Every chat can write from the first message and has a shell. At the end of each message the server commits and sends the work to the repository's default branch, or opens a draft PR when it can't; it never merges a PR. `claude` has no reason to push, and in the agents' chats the prompt tells it not to, but no permission blocks it. | `ops/claude-code/` |
| **Terminal** | `terminal: false` in `config/cliente.json` takes the shell away from the owner too: Revy loses `exec`, Claude leaves the chat and the Developer stops. It is the default outside Docker; on Docker it starts `true` (`revy terminal desligar` turns it off). | `ops/comum/cliente.mjs` |

## Language

The dashboard, the server's messages and the agents follow the person's choice in Settings, then `idioma` in
`config/cliente.json`. The Portuguese sentence in the code is the key; the English is in `site/publico/idiomas/en.mjs` and
`site/servidor/idioma-en.mjs`. A sentence without a translation shows in Portuguese.

## State

- **Postgres** holds the operational state (approvals, proposals, pipeline cards), only on `127.0.0.1`: `ops/comum/banco.mjs`.
- **Files** in the workspace's `estado/`, outside git: logs, OAuth tokens, sessions. Paths in `ops/comum/caminhos.mjs`.
- **Git** in the workspace holds the knowledge; `ops/empresa/git-sync.mjs` syncs it.
