# AGENTS.md

Guia de quem mexe no código do **brain-motor** (agente de código ou pessoa nova). Português, como o resto do repo.
Palavras do domínio (esteira, card, entrada, dona...) estão em `docs/glossario.md`.

## O que é

O motor da Revy: um agente de IA pessoal que conhece o dono, lê os sistemas dele e pede um "sim" antes de agir
fora da conversa. O **mesmo código serve todo cliente**; cada cliente tem uma VPS própria e um repo de
**workspace** próprio. Negócio e para quem se vende: `docs/negocio/plano-2027.md`.

- **Motor** (este repo): gateway do agente (OpenClaw), servidores MCP, painel web, timer, deploy e operação.
- **Workspace** (outro repo, um por cliente): `config/`, `estado/`, `privado/`, `Skills/`, `Projects/`, `.env`, MCPs próprios.
  O do primeiro cliente também é um repo à parte.
- O motor acha o workspace por `BRAIN_WORKSPACE` (`BRAIN_RAIZ` vence). Sem nenhum dos dois, motor e workspace
  são a mesma pasta. Nomes por máquina (prefixo das units, canal de deploy, módulos ligados) vêm de
  `config/cliente.json` do workspace, lido por `ops/comum/cliente.mjs`.

## Mapa de pastas

Stack: Node 24, ESM (`.mjs`), `node:test`, Postgres (`pg`). Sem build, sem framework no navegador.

| Pasta | O que mora ali |
|---|---|
| `ops/agente/` | config do gateway OpenClaw (`config.mjs`, gerada de `config/pessoas.json`), subida (`gateway.sh`), agentes, delegação, plugin `brain-tetos` (`plugin/`) |
| `ops/claude-code/` | roda o `claude` oficial: `execucao.mjs`, worktree por conversa (`ciclo.mjs`), permissões e travas de git |
| `ops/esteira/` | esteira do agente Desenvolvedor: pedido, etapas, PR |
| `ops/prospeccao/` | agente de Prospecção: etapas do lead (máquina de estados), regras de horário, preço e telefone |
| `ops/aprovacao/` | aprovação do "sim" antes de ação com efeito, rotinas e crons; `escolha-do-sim.mjs` decide o "Qual?" numerado (10 min) e `sim-no-canal.mjs` trata "sim"/"não"/"1"/"2" antes do modelo |
| `ops/empresa/` | pasta de conhecimento: MCP `brain-mcp.mjs`, fila de propostas, busca, memória, git-sync; `propor_cron` cria rotina por evento (gatilho/executor/entrega) sempre pela fila, inclusive a do dono; gatilho github só do dono da instalação; na colheita, rotina por evento só aparece como "esperando no painel"; `linhasDoEvento` (`brain.mjs`) é o texto do cartão de aprovação |
| `ops/rotinas/` | rotinas por evento: fila, leitura das fontes, passo do timer, executor claude-code do painel (`executor-claude.mjs`), entrega de review (`review.mjs`) e envio/vigia dos reviews (`enviarAceitos`/`vigiarAbertos` em `review.mjs`); o `event` do envio (`COMMENT`/`APPROVE`/`REQUEST_CHANGES`) é escolha do dono, gravada em `review.evento` do pedido aceito de uma lista fechada (`EVENTOS_DO_REVIEW` em `constantes.mjs`; fora dela é `COMMENT`): "manda"/"pode mandar"/"envia" = comentário, "aprova"/"pode aprovar" = aprovar ("aprovo" não: é um "sim" genérico), "pede mudança(s)"/"pedir mudanças" = pedir mudanças (mesmas regras: janela de 30 min, "qual?", painel, nunca no bot de agente), "sim" sozinho nunca aprova; o painel tem Aprovar e Pedir mudanças ao lado de Enviar e o claude da rotina de review nunca escolhe; `evento.mjs` valida e descreve em palavras (`descreverGatilho`/`descreverExecutor`/`descreverEntrega`) |
| `ops/conexoes/` | Composio, MCPs externos, navegador, fontes de coleta |
| `ops/canal/` | Telegram, WhatsApp, avisos, sessões de conversa |
| `ops/pessoas/` | pessoas do registro, papel dono/colaborador, senha, área privada |
| `ops/docker/` | a imagem (`Dockerfile`, `compose.yml`): ponto de entrada `revy` e supervisor dos serviços |
| `ops/operacao/` | `deploy.mjs`, `servico.mjs` (units), `timer.mjs`, `diagnostico.mjs`, backup, consumo |
| `ops/skills/` | lint e testes de skills, scripts de skill |
| `ops/comum/` | base compartilhada: `raizes.mjs`, `cliente.mjs`, `banco.mjs`, `caminhos.mjs`, `identidade.mjs`, `linhas.mjs` (stdin de JSON por linha: nunca `node:readline`, que corta em U+2028) |
| `ops/arquivos/`, `ops/evals/`, `ops/testes/` | geração de docx/xlsx/pptx; evals do agente; ajuda de teste com Postgres |
| `site/servidor/` | painel: `server.mjs` e uma rota/módulo por tela (roda como `brain-painel`) |
| `site/publico/` | front do painel (HTML/CSS/JS puro, lido do disco a cada pedido). Design: `site/DESIGN.md`, `site/PRODUCT.md` |
| `Skills/` | skills do motor (`SKILL.md` + `casos.json`) |
| `landing/` | landing estática da Revy (`landing/README.md`) |
| `docs/` | `negocio/`, `produto/`, `motor/`, `superpowers/` (planos e ledgers) |
| `modelos/` | `workspace/`, o molde que o instalador copia para um workspace novo |
| `vendor/superpowers/` | cópia das skills superpowers (origem em `ORIGEM.md`) |

Guias por módulo, em arquivo próprio (o mais próximo do arquivo que você edita vale): `ops/esteira/AGENTS.md`,
`ops/agente/AGENTS.md`, `ops/claude-code/AGENTS.md`, `ops/prospeccao/AGENTS.md`, `site/AGENTS.md`.

## Como uma mensagem anda

Detalhe e modelo de permissão em `docs/arquitetura.md`. Resumo:

1. **Telegram/WhatsApp** entram direto no gateway OpenClaw (um binding por pessoa, em `ops/agente/config.mjs`).
   O **painel** (`site/servidor/agente.mjs`) chama o mesmo gateway por `ops/agente/gateway.sh agent --agent <entrada>`.
2. O agente usa **tools**: MCP `brain` (`ops/empresa/brain-mcp.mjs`), Composio (`ops/conexoes/composio-mcp.mjs`), navegador e MCPs do workspace.
3. Tool com efeito fora da conversa é barrada pelo plugin `brain-tetos` e espera o "sim" (`ops/aprovacao/aprovacao.mjs`).
4. **Claude Code no chat do painel** é outro caminho: `site/servidor/claude-code.mjs` → `ops/claude-code/execucao.mjs`
   (o binário `claude` oficial, na assinatura do dono, nunca por chave de API: `SEM_CHAVE` tira as chaves do ambiente).
5. O **Desenvolvedor** (esteira) usa o mesmo `claude`, uma rodada por etapa: `ops/esteira/esteira.mjs`.
6. **Timer** (`ops/operacao/timer.mjs`, units de `servico.mjs`): rotinas no horário e por evento (passo `rotinas-evento`, `ops/rotinas/rodada.mjs`), envio dos reviews aceitos (`reviews-enviar`, rápida) e vigia dos abertos (`reviews-vigia`, lenta), retomada depois do "sim", manutenção.

## Rodar e testar

- `npm ci`; `npm run painel` (lê `.env`; painel em `127.0.0.1:8787`); `npm run lint`; `npm run skills:teste`.
- **Instalação local** (o brain no computador de alguém, sem VPS): siga o `INSTALAR.md`, passo a passo.
- **Teste um arquivo por vez:** `BRAIN_WORKSPACE=<workspace> node --test ops/esteira/cards.test.mjs`. A suíte inteira (`npm test`) é só para o PC do dono.
- **Nunca rode a suíte inteira na VPS.** Causou OOM em 07/12/2026. Na VPS, só os testes da área que você mudou.
- Testes com Postgres precisam de `BRAIN_DB_URL_TESTE` (database `brain_teste`, `ops/testes/banco-teste.mjs`). Sem a variável, pulam sozinhos.
- Testes de layout (`site/servidor/*-layout.test.mjs`) abrem o Chrome local via Playwright (`encontrarChrome` em `ops/arquivos/arquivos.mjs`); sem Chrome, pulam.
- Testes que dependem de skill ou identidade de um workspace específico pulam quando o workspace não as tem.
- Mudou código: escreva ou ajuste o `*.test.mjs` ao lado do arquivo (`foo.mjs` → `foo.test.mjs`).

## Convenções que os testes cobram

- **Sem o nome do dono no código** de serviço, ferramenta, texto ou tela: `ops/comum/sem-gustavo.test.mjs`. Nome por VPS vem de `config/cliente.json`. Comentário pode citar o histórico.
- **Raízes**: dado do cliente → `raizDoWorkspace()`; código → `raizDoMotor()` (`ops/comum/raizes.mjs`). Só esse arquivo sobe pastas; nunca monte `../..` para achar a raiz. Guarda: `ops/comum/raizes-uso.test.mjs` (a falha diz `arquivo:linha`).
- **Texto de tela em português**, seguindo `site/DESIGN.md` (monocromático, cor só para estado, fontes locais por causa da CSP).
- **Commits em inglês**, assunto curto no imperativo, sem marca de agente.
- Segredo nunca no repo: `.env` e `estado/` ficam fora do git (`.env.example` mostra os nomes). Escrita em arquivo de estado usa `gravarAtomico` (`ops/comum/util.mjs`).
- Módulos novos ficam atrás de `modulos.<nome>` em `config/cliente.json` (`moduloLigado`); desligado é o padrão.

## Deploy e limites

- **Sem merge na main sem o "sim" do dono.** Trabalhe em branch e abra PR; não faça merge nem push direto.
- **A main se publica sozinha:** a VPS roda `ops/operacao/deploy.mjs` pelo timer `brain-deploy` e puxa a main depois de 10 minutos de espera (um revert nesse meio recomeça a contagem). No `config/cliente.json`, `esperarTestes` troca a espera pelo `testes.yml` verde e `voltarSozinho` desfaz o deploy que derruba o painel ou o gateway. Trate todo commit na main como produção.
- **Nunca edite `~/motor` na VPS.** O deploy guarda em `~/motor-patches/` o que foi mexido à mão e volta ao oficial.
- Mudança que reinicia o painel é decidida por `planejar` em `deploy.mjs`: o fecho de imports de `site/servidor/server.mjs`.
- Escrita em sistema externo (email, GitHub do cliente, etc.) pede aprovação; veja `ops/aprovacao/`.

## Onde estão os docs

- `docs/arquitetura.md`: fluxo da mensagem e modelo de permissão. `docs/glossario.md`: vocabulário do domínio.
- `docs/motor/painel-revy-dez-2026.md`: campos de `config/cliente.json` (`ocultar`, `terminal`) e notas do painel Revy.
- `docs/produto/agentes.md`: proposta do painel por agentes. `docs/negocio/plano-2027.md`: negócio.
- `docs/superpowers/`: specs, planos e ledgers das entregas (histórico; não edite).
- `site/DESIGN.md`, `site/PRODUCT.md`: design e produto do painel. Comentário de cabeçalho de cada `.mjs` diz o que ele faz.
