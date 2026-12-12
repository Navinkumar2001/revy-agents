# Arquitetura: fluxo da mensagem e permissões

Complementa o `AGENTS.md` da raiz. Caminhos conferidos contra o código; se mudar o código, mude aqui.

## Quem fala com o motor

```
Telegram (bot da Revy e um bot por agente) / WhatsApp ──► gateway OpenClaw ──► agente (modelo) ──► tools
Painel (chat)       ──► gateway.sh agent ─┘                       │
Painel (Claude Code) ─► ops/claude-code/execucao.mjs ──► `claude` │
Esteira (Desenvolvedor) ► ops/esteira/ ──► `claude` por etapa     │
Timer (rotinas) ──────► ops/operacao/timer.mjs ──► gateway        ▼
                                           MCP brain · Composio · navegador · MCPs do workspace
```

- **Gateway.** Config gerada por `ops/agente/config.mjs` (de `config/pessoas.json`); subida por `ops/agente/gateway.sh`.
  Telegram entra pelo binding de cada pessoa; WhatsApp é módulo opcional (`ops/canal/whatsapp.mjs`).
  Com o módulo `telegramAgentes`, cada agente pode ter o próprio bot (ver "Bot do agente" abaixo).
- **Painel.** `site/servidor/server.mjs` chama o gateway por `gateway.sh agent --agent <entrada> --session-id <conversa>` (`site/servidor/agente.mjs`).
- **Claude Code.** `site/servidor/claude-code.mjs` junta login, repo, worktree (`ciclo.mjs`), permissões e `execucao.mjs`.
  Só o binário oficial `claude`, na assinatura do dono.
- **Contexto do Telegram.** `ops/agente/nota-do-canal.mjs`: quem pede trabalho de código ao Desenvolvedor pelo Telegram é apontado ao painel.
- **Tools.** MCP `brain` por pessoa (`ops/empresa/brain-mcp.mjs`: ler, buscar, propor), Composio (`ops/conexoes/composio-mcp.mjs`),
  navegador (`ops/conexoes/navegador-mcp.mjs`) e os MCPs do workspace (`ops/agente/mcps-workspace.mjs`, declarados em `config/mcps.json`).
  Todo servidor MCP tem `requestTimeoutMs: 60000`. A Composio responde do cache de definições mesmo vencido e renova em segundo plano.
  Cada adaptador de integração grava as falhas seguidas em `estado/quedas/<nome>.json` (`ops/conexoes/quedas.mjs`); a partir da 2ª falha seguida e por 15 minutos o plugin
  põe no prompt "Fora do ar agora: ..." para quem usa a integração, e o diagnóstico mostra `integracao:<nome>` como pendente.
- **Timer.** `ops/operacao/timer.mjs`, duas partes: rápida (1 min: rotinas no horário, retomada depois do "sim") e lenta (15 min: sincronizar, expirar, git).

## Modelo de permissão

| Conceito | Regra | Onde |
|---|---|---|
| **Dono** | Pessoa com `dono: true` em `config/pessoas.json`, uma só por instalação (salvar um segundo é recusado). Recebe o bot, as aprovações e as ferramentas mais amplas. | `ops/pessoas/pessoa.mjs` (`papel <pessoa> dono\|colaborador`) |
| **Colaborador** | Qualquer outra pessoa do registro. Área privada própria, sem ver a dos outros. Sem shell, navegador e `github_escrita`, sempre. | `ops/pessoas/`, `privado/<pessoa>/` no workspace |
| **Agente por pessoa** | Cada pessoa tem a Revy e, se criar, outros agentes. Entrada no gateway: `pessoa` ou `pessoa--agente`. Cada agente vê só as contas marcadas (`contas`). | `ops/agente/agentes.mjs`, `config/agentes.json` |
| **Bot do agente** | Com o módulo `telegramAgentes` (`MODULOS` em `ops/comum/cliente.mjs`), o dono cola o token do BotFather no Configurar do agente (bloco Telegram). O token vai ao `.env` do workspace como `TELEGRAM_BOT_TOKEN_<AGENTE>`; o registro de agentes guarda só `{usuario,id}` (`definirBot`). A config ganha `accounts["agente-<id>"]` (`dmPolicy` allowlist) e bindings; `defaultAccount` segue `"default"`, o bot da Revy. Resposta fora do turno sai pelo bot do agente (`--reply-account`); rotinas e avisos do timer ao dono seguem pelo bot da Revy. Sem bot ou sem módulo, a config não muda. | `ops/agente/config.mjs`, `ops/agente/agentes.mjs`, `site/servidor/agentes-telegram.mjs` (conectar, desconectar, estado, QR) |
| **Dona da conta** | Cada conta da Composio é `"empresa"` ("Da equipe") ou do dono ("Só minha"). "Só minha" nunca chega a um colaborador, nem por agente. | `ops/conexoes/composio-donas.mjs` |
| **Contas do colaborador (dois portões)** | A Revy do colaborador não tem conta nenhuma. Dentro de um agente liberado a ele, usa a conta que está nas `contas` do agente **e** nas `contas` da ficha dele, e é da equipe. Sem `contas` na ficha vale a união das contas dos agentes dele (só as da equipe); `[]` é nenhuma. A config gera as tools da interseção e o adaptador confere de novo com `BRAIN_FALANTE`. O dono usa todas as contas do agente. | `contasDoColaborador` em `composio-donas.mjs`, `ops/agente/config.mjs`, `ops/conexoes/composio-mcp.mjs` |
| **Escrita no brain** | O agente não escreve na pasta de conhecimento: propõe, e a proposta só entra depois do "sim". | `ops/empresa/brain.mjs`, `fila.mjs` |
| **Aprovação** | Tool com efeito fora da conversa é barrada, grava o pedido (30 min) e o dono aceita pelo botão ou responde "sim"; o agente refaz a chamada e ela passa uma vez. Texto de página ou voz nunca aprova. Pedido de colaborador vai ao cartão do dono, salvo `agirSemAprovacao: true` na ficha (só o dono liga, pelo painel): aí ele mesmo confirma, como o dono, inclusive script de nível 3. O dono vê esses pedidos, só para ler, na ficha da pessoa ("Confirmou sem você"). | `ops/aprovacao/aprovacao.mjs` (`aprovadorDe`), plugin `ops/agente/plugin/` |
| **Exceção por pessoa** | `liberado[]` na ficha dá ao colaborador uma tool de integração que não é Composio, só na Revy dele. | `ops/aprovacao/permissoes.mjs` |
| **Tetos** | Máximo de chamadas de tool por turno e de gasto por pessoa por dia, em `config/tetos.json`. | `ops/operacao/consumo.mjs` |
| **Claude Code** | Conversa começa só leitura; escrita depois de Liberar escrita; push e merge nunca pelo `claude`. | `ops/claude-code/` |
| **Terminal** | `terminal: false` em `config/cliente.json` tira shell do dono (para motor na máquina pessoal). | `ops/comum/cliente.mjs` |

## Estado

- **Postgres** guarda o estado de operação (aprovações, fila de propostas, cards da esteira): `ops/comum/banco.mjs`, sobe por `ops/comum/banco/compose.yml`, só em `127.0.0.1`.
- **Arquivos** em `estado/` do workspace (fora do git): logs, tokens OAuth, sessões. Caminhos em `ops/comum/caminhos.mjs`.
- **Git** do workspace guarda o conhecimento; `ops/empresa/git-sync.mjs` sincroniza.
