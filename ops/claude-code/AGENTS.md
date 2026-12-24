# ops/claude-code

Roda o `claude` oficial para o painel (Claude Code no chat), para a esteira e para as rotinas por evento com executor claude-code.

## Entradas

- `execucao.mjs`: spawn do `claude -p` com saída `stream-json`; `fluxo.mjs` traduz os eventos em passos do painel.
- `ciclo.mjs`: uma branch e uma worktree por conversa; ao fim de cada mensagem que mudou algo, lint e testes, depois commit. Antes de a limpeza de 7 dias tirar uma worktree, o que está solto nela vira commit local (ou stash, no QA e no Review de um card); sem conseguir guardar, ela fica.
  No brain, o lint só barra o erro que a conversa trouxe (`portaoPadrao` compara com a main de antes dela, e só roda o lint da main
  quando o primeiro falha); o que já estava lá vai para o log. Falta só a linha de um arquivo novo no `_indice.md`: o servidor a escreve
  no mesmo merge (`ops/empresa/indices.mjs`), dentro do que o agente pode gravar. O que barra fica na branch e toda mensagem seguinte
  tenta de novo: a pessoa lê uma frase sem termo técnico, uma vez por causa (`nao-entrou.mjs`), e o agente recebe o que consertar no
  turno seguinte. O nome da branch e a linha do que deu certo só aparecem com os detalhes técnicos ligados.
- `permissoes.mjs`, `trava.mjs`, `trava-hook.mjs`, `git-seguro.mjs`: o que o `claude` pode fazer e as travas de push e de repos protegidos.
- `ajudantes-hook.mjs`: com o módulo `subagentes`, o chat ganha `Agent`; o hook nega o 5º ajudante aberto na conversa,
  `Agent` dentro de ajudante e `run_in_background`. Regra e modelo do ajudante em `ops/agente/ajudantes.mjs`.
- `memoria-mcp.mjs`, `rotina-mcp.mjs`, `equipe-mcp.mjs`: o brain-mcp com uma fatia só (`BRAIN_MCP_SO`), no `--mcp-config` do chat.
  `equipe` dá o `perguntar_ao_agente` (só no chat, nunca na etapa do card); a chave da conversa vai em `BRAIN_MCP_CHAVE`.
  `tarefas` dá as `tarefa_*` ao chat com `esteira.chat` (`ops/esteira/tarefas-tools.mjs`): a sessão só lê (`configuracaoDoChatDeTarefas`),
  e com o chat ligado toda outra sessão desse agente no painel também (`travado`, em `site/servidor/claude-code.mjs`). O hook de aprovação recebe
  `--so-le`: "Age sozinho" não vale, e clicar, digitar ou rodar código na página pede o sim. A etapa do card não leva a marca.
- `pesquisa-mcp.mjs`: `web_search` e `web_fetch` em toda conversa do chat, para todo agente e todo modelo, pelo provedor grátis do gateway
  (`ops/conexoes/pesquisa-web.mjs`: resultado vazio é erro, endereço interno e segredo são recusados). A etapa do card, a rodada da
  prospecção e a rotina de review não o levam. O WebSearch do próprio Claude Code só fica na Prospecção com o Claude de verdade: com
  outro modelo ele volta "ok" e vazio.
- `login.mjs`, `contas.mjs`: login e conta por assinatura. `repos.mjs`, `escopos.mjs`: repos citados e escopo de escrita.
- `repo-qualquer.mjs`: o que o `ciclo.mjs` precisa para servir a qualquer repo: branch padrão perguntada ao GitHub, repo vazio (primeiro commit na padrão), submódulos, Git LFS, pastas de instalação fora do commit (no `info/exclude` do clone) e `criarRepoPrivado`. O clone é inteiro: o parcial buscaria arquivo no meio do trabalho, sem credencial.
- `so-na-pasta.mjs` e `so-na-pasta-hook.mjs`: a etapa do card do chat antes do plano aprovado (`soNaPasta` do `rodar`): sem terminal nem rede, e só
  grava na pasta do card, menos em `anexos/` (do dono). A mesma regra responde ao pedido de permissão e ao hook, que pega os ajudantes. Ferramenta nova nasce negada.
- `rotina-gh.mjs`, `rotina-decisao.mjs`, `rotina-hook.mjs`: o Bash do `claude` da rotina por evento. `rotina-gh` classifica o comando
  (passa, pede o "sim" do dono ou nega), `rotina-decisao` monta o cartão e abre o pedido (`github__comando`), `rotina-hook` é a
  casca do hook PreToolUse (falha fechada: nega com 2). As settings vêm de `configuracaoDaRotina` (`permissoes.mjs`). Com
  `--repo/--pr` (rotina de review) tudo que não é `gh` de leitura, o review pendente por heredoc ou leitura local nas pastas nega, e só a escrita do `gh` com ação conhecida pede; sem alvo (genérica) o que não é leitura pede.
  Aprovar e pedir mudanças (ordem do dono, 16 dez): na rotina de review o `claude` nunca escolhe o `event`; `gh pr review`, `event=APPROVE`/`REQUEST_CHANGES`, `/events` e mutation de review seguem NEGADOS e quem escolhe é o dono, depois, pela palavra no Telegram ou pelo botão do painel (`ops/aprovacao/aprovacao.mjs`, `ops/rotinas/review.mjs`). Na genérica esses mesmos comandos PEDEM o "sim", com a ação fixa `ACAO_APROVAR` ("aprovar ou pedir mudanças numa PR": título do cartão não vem do comando, que aparece inteiro nos detalhes; só vale se o resto do comando composto também é só revisão, senão o título é o genérico). Push pelo GraphQL (`createCommitOnBranch`, `updateRef(s)`, `createRef`, `deleteRef`), merge e apagar repo pelo GraphQL, GraphQL ilegível e `gh pr review` com palavra que o bash troca seguem negados nas duas. Continuam negados nas duas: token, `gh auth`, ambiente, variável antes do `gh`, `gh alias`/extensão e `gh` com palavra que o bash troca (`$X`, `$(…)`), `xargs`/`find` com `gh`.
- Chamador: `site/servidor/claude-code.mjs` (rotas `/api/claude-code/*`; `rodarRotina`), `ops/esteira/` (`rodarEtapa`) e
  `ops/rotinas/executor-claude.mjs` (`rodarRotina`, um item por vez, no relógio do painel).

## Invariantes

- **Só assinatura.** Sem chave de API da Anthropic nem Agent SDK; `SEM_CHAVE` em `execucao.mjs` tira as chaves do ambiente do filho. Exceção documentada: `provedor`.
- Toda conversa **escreve** desde a primeira mensagem (decisão do dono, 19 dez 2026); não há mais modo só leitura.
- Quem commita e empurra é o servidor, em `ciclo.mjs`, no fim da mensagem; ninguém faz merge de PR. No chat dos agentes
  o prompt pede ao `claude` que não empurre, mas nenhuma permissão o barra (`LIVRE`, sem deny nem hook, em `permissoes.mjs`). As
  travas de push valem na rotina por evento e no modo restrito.
- Os hooks (aprovação, travas, ajudantes) rodam também dentro do ajudante; ele herda o modo da conversa. Com `provedor`,
  o ajudante fica preso ao modelo do provedor (`ambienteDoAjudante`): nunca um id da Anthropic no OpenCode.
- Ambiente do filho por allowlist (`ambiente.mjs`): lint e teste podem rodar código escrito pelo modelo e não veem `.env`.
  Exceção: o `claude` da rotina por evento (`rodarRotina`) leva o `GH_TOKEN` do `gh` do servidor no ambiente (nunca no argv,
  log ou erro); por isso o Bash dele passa todo pelo `rotina-hook` e o hook roda sem o token (`env -u GH_TOKEN`).

## Testar

Um arquivo: `node --test ops/claude-code/trava.test.mjs`. Teste de segurança novo vai junto de `ciclo-seguranca.test.mjs` ou `trava.test.mjs`.
