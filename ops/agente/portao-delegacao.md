# Portão da delegação (entrega 7, Task 1)

Medido em 10/12/2026, entre 02:28 e 02:40 (horário de Brasília), na VPS, com OpenClaw 2026.9.6 (eb377ac).

## Montagem

- Gateway de teste: `BRAIN_PERFIL=agentes-teste`, porta 18799, estado em `~/.openclaw-agentes-teste/`. O gateway de produção (18789) não foi tocado.
- Workspace temporário `~/portao-agentes7/ws`:
  - pessoas `chefe` (dono) e `teste`, com `agentes: ["sonda"]`;
  - agente `sonda`, com `contas: ["github"]`;
  - nenhuma pessoa com Telegram ou WhatsApp.
- `.env` mínimo, só com a chave do modelo e um token novo do gateway.
- Config gerada por `ops/agente/config.mjs` da branch `agentes-8-timesheet` e ajustada à mão só neste perfil:
  - sem canais, sem MCP e sem o plugin do brain, para nada tocar o banco de produção nem o bot;
  - `teste` (a Revy): `web_fetch` tirado do allow e posto no deny; `sessions_spawn` no allow; `subagents.allowAgents: ["teste--sonda"]`;
  - `teste--sonda`: `web_fetch` no allow; `sessions_spawn` e `sessions_send` no deny;
  - `agents.defaults.subagents.allowAgents: []` e `tools.agentToAgent.enabled: false`.
- `config validate` aceitou a config, inclusive `subagents.allowAgents` por entrada.
- Modelo: `opencode-go/deepseek-v4.1-flash`.

## Resultado

| Caso | O que rodou | Resultado |
|---|---|---|
| A. Revy com `web_fetch` no deny pede ao Sonda | `sessions_spawn` criou `agent:teste--sonda:subagent:…` | O filho roda como `teste--sonda` (workspace e `AGENTE.md` dele), mas **sem `web_fetch`**. Ele procurou a tool, não achou e respondeu de memória. |
| Controle: Sonda chamado direto | `agent --agent teste--sonda` | `web_fetch` funciona (status 200, "Example Domain"). |
| Revy chamando `web_fetch` direto | `agent --agent teste` | Negado: a tool não existe para ela. |
| B. Revy com `web_fetch` no allow pede ao Sonda | `sessions_spawn` | O filho usa `web_fetch` e a Revy repassa `Sonda: … Example Domain`. |
| C. Revy sem `web_fetch` no allow e sem deny pede ao Sonda | `sessions_spawn` | O filho fica sem `web_fetch` (`Sonda: SEM WEB_FETCH`). |

**Conclusão:** no OpenClaw 2026.9.6, o filho de `sessions_spawn` só fica com as tools que a Revy que o chamou também pode usar. Ele carrega a política do solicitante, além da sua. Não importa se a tool está no deny da Revy ou só fora do allow dela.

Para o filho usar uma tool, a Revy precisa ter essa tool liberada, e aí pode chamá-la sozinha. Os dois pontos do portão se excluem:
- o agente chamado não herda as restrições da Revy: **falhou** (casos A e C);
- a Revy não enxerga as tools do agente: só vale enquanto o filho também não as tem (caso B).

**Anúncio depois do fim do turno (Step 4):** funciona. No caso A, a Revy encerrou o turno com "Sonda está cuidando disso, te aviso aqui.". O resultado do filho chegou cerca de 60 s depois, num turno `announce:v1:agent:teste--sonda:subagent:…` da conversa dela.

**Memória:** o gateway de teste chegou a 1,5 GB de RSS. A VPS manteve 3,2 GB disponíveis durante o teste.

## Decisão

Pelo plano, o portão falhou: as Tasks 2 a 6 da entrega 7 esperam o Gustavo. Caminhos possíveis estão no PR e no ledger.
