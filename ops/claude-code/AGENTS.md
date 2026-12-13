# ops/claude-code

Roda o `claude` oficial para o painel (Claude Code no chat) e para a esteira.

## Entradas

- `execucao.mjs`: spawn do `claude -p` com saída `stream-json`; `fluxo.mjs` traduz os eventos em passos do painel.
- `ciclo.mjs`: uma branch e uma worktree por conversa; ao fim de cada mensagem que mudou algo, lint e testes, depois commit.
- `permissoes.mjs`, `trava.mjs`, `trava-hook.mjs`, `git-seguro.mjs`: o que o `claude` pode fazer e as travas de push e de repos protegidos.
- `ajudantes-hook.mjs`: com o módulo `subagentes`, o chat ganha `Agent`; o hook nega o 5º ajudante aberto na conversa,
  `Agent` dentro de ajudante e `run_in_background`. Regra e modelo do ajudante em `ops/agente/ajudantes.mjs`.
- `login.mjs`, `contas.mjs`: login e conta por assinatura. `repos.mjs`, `escopos.mjs`: repos citados e escopo de escrita.
- Chamador: `site/servidor/claude-code.mjs` (rotas `/api/claude-code/*`) e `ops/esteira/` (`rodarEtapa`).

## Invariantes

- **Só assinatura.** Sem chave de API da Anthropic nem Agent SDK; `SEM_CHAVE` em `execucao.mjs` tira as chaves do ambiente do filho. Exceção documentada: `provedor`.
- Toda conversa começa **só leitura**; escrita só depois do clique do dono em Liberar escrita.
- O `claude` nunca empurra nem faz merge: quem empurra é o servidor, em `ciclo.mjs`. Na dúvida, as travas recusam.
- Os hooks (aprovação, travas, ajudantes) rodam também dentro do ajudante; ele herda o modo da conversa. Com `provedor`,
  o ajudante fica preso ao modelo do provedor (`ambienteDoAjudante`): nunca um id da Anthropic no OpenCode.
- Ambiente do filho por allowlist (`ambiente.mjs`): lint e teste podem rodar código escrito pelo modelo e não veem `.env`.

## Testar

Um arquivo: `node --test ops/claude-code/trava.test.mjs`. Teste de segurança novo vai junto de `ciclo-seguranca.test.mjs` ou `trava.test.mjs`.
