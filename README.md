# revy-motor

Motor da Revy. Começou como cópia do `gacherubini/revy` (commit `32dfbb0`), que fica como remoto `base`
(só leitura: `git fetch base` para trazer correções; push para ele está bloqueado). Diferenças: painel com a marca
Revy (tokens de `site/publico/revy-tokens.css`, temas escuro e claro), `ocultar` e `terminal` em `config/cliente.json`.

`"terminal": false` (padrão `true`) tira o shell do dono: sem `exec`/`process`/Code Mode no agente, `read`/`write`/`edit`
só na área privada e sem Claude Code no Chat. Use quando o motor roda na máquina pessoal do cliente, onde o shell lê
o disco inteiro.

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
