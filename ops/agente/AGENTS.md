# ops/agente

A ligação com o **gateway OpenClaw**: quem gera a config dele, quais agentes existem e como um passa trabalho a outro.

## Entradas

- `config.mjs`: gera a config do gateway a partir de `config/pessoas.json` (`node ops/agente/config.mjs [--raiz <dir>]` imprime o JSON).
  Cada pessoa vira um servidor MCP da pasta do brain, uma entrada de agente e, se tem Telegram, um binding.
  Sem segredo na saída: segredo entra por `${VARIAVEL}` do `.env`, trocada pelo OpenClaw.
- `gateway.sh`: sobe o gateway ou repassa um comando do `openclaw` no perfil do brain (`BRAIN_PERFIL`, `BRAIN_CONFIG`).
  `bash ops/agente/gateway.sh config validate` valida a config gerada. Pré-requisito: plugin `@openclaw/parallel-plugin`.
- `agentes.mjs`: registro `config/agentes.json`. A Revy sempre existe; entrada no gateway é `pessoa` (a Revy) ou `pessoa--agente`.
- `delegacao.mjs`: `perguntar_ao_agente`. Qualquer agente da pessoa (a Revy inclusive) pergunta a outro a que ela tem acesso
  (`agentesDaPessoa` + a Revy; nunca a si mesmo), em processo à parte; resposta acima de 45 s volta pelo canal da conversa
  de origem (pelo bot do agente, se a conversa era com ele). Perguntar não pede "sim"; a ação com efeito do chamado pede, como sempre.
  - **Corrente**: cada `*.pedido.json` guarda `chave` (a origem: a conversa com a pessoa), `quem`, `pai`, `via` (o primeiro
    elo) e `corrente: { id, esperando, ancestrais }`. Quem já espera na corrente não é chamado (A→B→A recusa). Teto de
    `TETO_DA_CORRENTE` (4) conversas por pedido da pessoa, somando a corrente inteira: vagas em
    `privado/<pessoa>/agentes/.correntes/<id>/<n>`, criadas com `wx`. A corrente de uma sessão delegada sai do pedido que ela
    atende; sem pedido em andamento, não passa adiante. Quem espera outro agente não ocupa vaga no limite de 3.
  - Chave, sessão e turno vêm do gancho do plugin (`paramsComChave`, sempre por cima do modelo; sem o gancho a tool é barrada)
    ou, no Claude Code, do ambiente do MCP `equipe` (`ops/claude-code/equipe-mcp.mjs`). Sem chave válida da pessoa, recusa.
  - `sessoes/<sessao>.chave` e `.via`: a aprovação do chamado cai na conversa de origem (`ops/aprovacao/aprovacao.mjs`,
    `conversa` e `via`); o plugin espelha o cartão na conversa do painel de origem.
  - Na sessão aberta por delegação, o plugin barra `exec`/`process`/`code_execution`, `rodar` e `prospeccao_*`
    (`barradoNaDelegacao`): um agente não usa a Revy para fazer o que ele mesmo não pode.
- `agentes.mjs` também guarda o bot do agente (`definirBot`: só `{usuario,id}`; o token vai ao `.env` como `TELEGRAM_BOT_TOKEN_<AGENTE>`). Com o módulo `telegramAgentes`, `config.mjs` cria `accounts["agente-<id>"]` (allowlist) e bindings; `defaultAccount` segue `"default"` (a Revy). Sem bot, a config não muda.
- `nota-do-canal.mjs`: no Telegram, pedido de código ao Desenvolvedor é apontado ao painel.
- `plugin/`: plugin `brain-tetos`, roda dentro do gateway (teto de tools por turno, gasto por pessoa por dia, guarda de aprovação).
  Quase só liga ganchos; a regra mora em `ops/operacao/consumo.mjs`, `ops/aprovacao/` e `ajudantes.mjs`, e a das skills no Telegram em
  `ops/empresa/skill-na-conversa.mjs`. O que o plugin ainda decide: a marca da oferta de skill (grava no `reply_payload_sending`, vira `desde` em
  `tratarMensagem`), o filtro de propostas do `after_tool_call` (só as de menos de 2 min desta conversa), `skillsPendentes` e quais resumos já foram vistos.
  Também monta, no `before_prompt_build`, a regra de guardar como skill (`oferta-skill.mjs`), só com o módulo `guardarSkill`.
- `oferta-skill.mjs`: módulo `guardarSkill` (desligado por padrão). `regraDaOferta(pessoa)` é o texto da regra, `FRASE_OFERTA` a pergunta,
  `OFERTA_RE` acha a oferta num texto, `conversaComPessoa` diz "painel" | "telegram" ou null (job, cron, heartbeat, delegação, rotina, WhatsApp).
  Reflexão, perfis `skills-*` e prompt com o PREAMBULO de crons ficam fora, no plugin. Puro, sem I/O.
- `ajudantes.mjs`: regra dos ajudantes (módulo `subagentes`, `docs/arquitetura.md`): `decidir` diz se a tool passa
  (abrir só no painel, ajudante não abre outro nem pede o "sim"), `configOpenClaw` dá `agents.defaults.subagents`,
  `orientacao` o texto do prompt, `ambienteDoAjudante` o modelo do ajudante no Claude Code com provedor. Puro, sem I/O.
- `modelo.mjs`, `provedor.mjs`, `passos.mjs`, `contexto.mjs`: modelos e esforço, provedor, passos mostrados no painel, contexto do turno.
- `guia-tools.mjs`: o guia "Ferramentas à mão" (nomes completos das ferramentas comuns do perfil, no prompt de cada turno, depois do TOOLS.md). `contexto.mjs` também traz `avisoDeQueda` e `permissoesDoPerfil`.
- `nomes-openclaw.mjs`: o nome que o OpenClaw dá a servidor de MCP (corta em 30) e a tool (nome inteiro em 64). O allow/deny (`config.mjs`, `usarNomesDoOpenclaw`) e o guia usam este nome, não o declarado.
- `portao-delegacao.md`: medição da entrega 7 (histórico).

## Invariantes

- O agente não edita a config do gateway: ela é regenerada a cada subida. Pessoa ou agente novo entra em `config/pessoas.json` ou `config/agentes.json`, não em `config.mjs`.
- O plugin roda no processo do OpenClaw e importa código do motor: ache o motor por `raizDoMotor()` (`ops/agente/plugin/raizes.test.mjs` trava isso).
- Um "sim" falado não aprova nada: só canal de texto ou botão do cartão (`plugin/voz.test.mjs`).
- Mudou `config.mjs`: rode `config.test.mjs`; ele checa a forma exata da config por cenário.
- Ajudante é sempre o mesmo agente (sem `allowAgents`): é isso que garante as permissões de quem chamou. Trabalho de outro
  agente continua pela delegação. `sessions_yield` fica no deny: encerra o turno e o painel lê só a resposta dele.

## Testar

`node --test ops/agente/config.test.mjs` (e o arquivo da área). Os testes do plugin sobem um subprocesso com uma `api` de mentira.
