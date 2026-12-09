# brain-motor (motor da Revy)

O motor da Revy: o mesmo código para todo cliente, um workspace por cliente. Junta o que antes estava em três
repos: este, o `elio/revy-motor` (painel com a marca Revy, dez/2026) e o `elio/revy-site` (landing).

| Pasta | O que é |
|---|---|
| `ops/`, `site/` | o motor: gateway, MCPs, painel, timer, deploy, operação |
| `landing/` | a landing da Revy, estática, no ar em https://revy-ai.pages.dev (ver `landing/README.md`) |
| `docs/negocio/` | plano de negócio 2027 (PDF e resumo): para quem vendemos e o que o motor tem que sustentar |
| `docs/produto/` | propostas de produto em discussão, como o painel por agentes |

## Painel Revy e campos novos (dez/2026, Elio)

- **Painel com a marca Revy.** Cores e fontes vêm de `site/publico/revy-tokens.css` (cópia da marca); o `casca.css`
  só aponta os nomes antigos (`--ink`, `--acao`...) para os papéis da Revy. Monocromático, cor só para estado.
  Tema claro é o principal; escuro pelo botão no menu do perfil (`tema.js`, guardado no `localStorage`). Sora,
  Manrope e JetBrains Mono servidas localmente (a CSP barra o Google Fonts). Logo e símbolo oficiais, ícones do app
  novos, e "Revy" no lugar de "Brain" em tudo que aparece na tela. Detalhes em `site/DESIGN.md`.
- **`config/cliente.json` ganhou dois campos** (`ops/comum/cliente.mjs`), ambos com padrão que não muda nada:
  - `"ocultar": ["tela", "whatsapp", "telegram"]`: tira essas telas do menu (rota dá 404) e o Telegram do mapa e da Saúde.
  - `"terminal": false` (padrão `true`): o dono fica sem `exec`/`process`/Code Mode, `read`/`write`/`edit` só
    na área privada, e sem Claude Code no Chat. Para quando o motor roda na máquina pessoal do cliente, onde o
    shell lê o disco inteiro. O timer e o diagnóstico respeitam o campo ao regenerar a config.
- **Nomes por cliente onde ainda havia `brain-` fixo:** tarefas agendadas do Windows (`servico.mjs`) e o
  reinício do deploy (`deploy.mjs`) usam o `prefixoUnits` do workspace.
- **Testes sem depender do workspace do primeiro cliente:** os de geração de arquivo usam um design fixo em
  `ops/arquivos/teste/design/`; os que checam skills, rotinas e identidades de um cliente específico são pulados
  quando o workspace não as tem; os de caminho POSIX e symlink são pulados no Windows. Resultado no Windows com o
  `elio-revy` e com o `gustavo-brain`: zero falha.
- **Gateway:** `@openclaw/parallel-plugin` documentado como pré-requisito (`ops/agente/gateway.sh`).

O código do brain: gateway do agente (OpenClaw), MCPs, painel, timer, deploy e operação. É o mesmo para todo
cliente. O que é de cada cliente (pessoas, skills, projetos, memória, `.env`, `config/`) mora no repo do
**workspace** dele.

## Duas pastas

- **Motor** (este repo): `ops/`, `site/`, `package.json`.
- **Workspace** (um repo por cliente): `config/`, `estado/`, `privado/`, `Skills/`, `Projects/`, `.env`,
  `mcps/` (MCPs próprios, declarados em `config/mcps.json`).

O motor acha o workspace por `BRAIN_WORKSPACE` (ou `BRAIN_RAIZ`, que vence). Sem nenhum dos dois, motor e
workspace são a mesma pasta. Regra do código: ler ou gravar dado usa `raizDoWorkspace()`; achar código usa
`raizDoMotor()` (`ops/comum/raizes.mjs`).

Nomes por máquina (prefixo das units, projeto do banco, pasta de dados, canal do motor) vêm de
`config/cliente.json` do workspace (`ops/comum/cliente.mjs`); sem ele valem os padrões `brain-*`.

## Rodar

```sh
npm ci
export BRAIN_WORKSPACE=/caminho/absoluto/do/workspace
node --env-file="$BRAIN_WORKSPACE/.env" site/servidor/server.mjs     # painel em 127.0.0.1:8787
bash ops/agente/gateway.sh config validate                           # gera e valida a config do gateway
node ops/operacao/servico.mjs units                                  # units do systemd em <workspace>/estado/systemd
BRAIN_WORKSPACE=/caminho/do/workspace npm test
```

## Canais

A VPS segue o canal de `config/cliente.json` (`canalMotor`): `estavel` anda até a tag `estavel`; `main` segue
a main. O deploy (`ops/operacao/deploy.mjs`) guarda em `~/motor-patches/` o que foi mexido à mão no motor da
VPS e volta ao oficial. No canal `main`, commit novo espera 10 min antes de entrar no motor da VPS, com aviso no
tópico Alertas; um revert nesse meio recomeça a contagem.

A VPS do primeiro cliente roda este repo em `~/motor` desde 03/12/2026.
