# Arquitetura: fluxo da mensagem e permissões

Complementa o `AGENTS.md` da raiz. Caminhos conferidos contra o código; se mudar o código, mude aqui.

## Quem fala com o motor

```
Telegram / WhatsApp ──► gateway OpenClaw ──► agente (modelo) ──► tools
Painel (chat)       ──► gateway.sh agent ─┘                       │
Painel (Claude Code) ─► ops/claude-code/execucao.mjs ──► `claude` │
Esteira (Desenvolvedor) ► ops/esteira/ ──► `claude` por etapa     │
Timer (rotinas) ──────► ops/operacao/timer.mjs ──► gateway        ▼
                                           MCP brain · Composio · navegador · MCPs do workspace
```

- **Gateway.** Config gerada por `ops/agente/config.mjs` (de `config/pessoas.json`); subida por `ops/agente/gateway.sh`.
  Telegram entra pelo binding de cada pessoa; WhatsApp é módulo opcional (`ops/canal/whatsapp.mjs`).
- **Painel.** `site/servidor/server.mjs` chama o gateway por `gateway.sh agent --agent <entrada> --session-id <conversa>` (`site/servidor/agente.mjs`).
- **Claude Code.** `site/servidor/claude-code.mjs` junta login, repo, worktree (`ciclo.mjs`), permissões e `execucao.mjs`.
  Só o binário oficial `claude`, na assinatura do dono.
- **Tools.** MCP `brain` por pessoa (`ops/empresa/brain-mcp.mjs`: ler, buscar, propor), Composio (`ops/conexoes/composio-mcp.mjs`),
  navegador (`ops/conexoes/navegador-mcp.mjs`) e os MCPs do workspace (`ops/agente/mcps-workspace.mjs`, declarados em `config/mcps.json`).
- **Timer.** `ops/operacao/timer.mjs`, duas partes: rápida (1 min: rotinas no horário, retomada depois do "sim") e lenta (15 min: sincronizar, expirar, git).

## Modelo de permissão

| Conceito | Regra | Onde |
|---|---|---|
| **Dono** | Pessoa com `dono: true` em `config/pessoas.json`. Recebe o bot, as aprovações e as ferramentas mais amplas. | `ops/pessoas/pessoa.mjs` (`papel <pessoa> dono\|colaborador`) |
| **Colaborador** | Qualquer outra pessoa do registro. Área privada própria, sem ver a dos outros. | `ops/pessoas/`, `privado/<pessoa>/` no workspace |
| **Agente por pessoa** | Cada pessoa tem a Revy e, se criar, outros agentes. Entrada no gateway: `pessoa` ou `pessoa--agente`. Cada agente vê só as contas marcadas (`contas`). | `ops/agente/agentes.mjs`, `config/agentes.json` |
| **Escrita no brain** | O agente não escreve na pasta de conhecimento: propõe, e a proposta só entra depois do "sim". | `ops/empresa/brain.mjs`, `fila.mjs` |
| **Aprovação** | Tool com efeito fora da conversa é barrada, grava o pedido (30 min) e o dono aceita pelo botão ou responde "sim"; o agente refaz a chamada e ela passa uma vez. Texto de página ou voz nunca aprova. | `ops/aprovacao/aprovacao.mjs`, plugin `ops/agente/plugin/` |
| **Tetos** | Máximo de chamadas de tool por turno e de gasto por pessoa por dia, em `config/tetos.json`. | `ops/operacao/consumo.mjs` |
| **Claude Code** | Conversa começa só leitura; escrita depois de Liberar escrita; push e merge nunca pelo `claude`. | `ops/claude-code/` |
| **Terminal** | `terminal: false` em `config/cliente.json` tira shell do dono (para motor na máquina pessoal). | `ops/comum/cliente.mjs` |

## Estado

- **Postgres** guarda o estado de operação (aprovações, fila de propostas, cards da esteira): `ops/comum/banco.mjs`, sobe por `ops/comum/banco/compose.yml`, só em `127.0.0.1`.
- **Arquivos** em `estado/` do workspace (fora do git): logs, tokens OAuth, sessões. Caminhos em `ops/comum/caminhos.mjs`.
- **Git** do workspace guarda o conhecimento; `ops/empresa/git-sync.mjs` sincroniza.
