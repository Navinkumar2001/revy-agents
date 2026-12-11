# ops/claude-code

Roda o `claude` oficial para o painel (Claude Code no chat) e para a esteira.

## Entradas

- `execucao.mjs`: spawn do `claude -p` com saída `stream-json`; `fluxo.mjs` traduz os eventos em passos do painel.
- `ciclo.mjs`: uma branch e uma worktree por conversa; ao fim de cada mensagem que mudou algo, lint e testes, depois commit.
- `permissoes.mjs`, `trava.mjs`, `trava-hook.mjs`, `git-seguro.mjs`: o que o `claude` pode fazer e as travas de push e de repos protegidos.
- `login.mjs`, `contas.mjs`: login e conta por assinatura. `repos.mjs`, `escopos.mjs`: repos citados e escopo de escrita.
- Chamador: `site/servidor/claude-code.mjs` (rotas `/api/claude-code/*`) e `ops/esteira/` (`rodarEtapa`).

## Invariantes

- **Só assinatura.** Sem chave de API da Anthropic nem Agent SDK; `SEM_CHAVE` em `execucao.mjs` tira as chaves do ambiente do filho. Exceção documentada: `provedor`.
- Toda conversa começa **só leitura**; escrita só depois do clique do dono em Liberar escrita.
- O `claude` nunca empurra nem faz merge: quem empurra é o servidor, em `ciclo.mjs`. Na dúvida, as travas recusam.
- Ambiente do filho por allowlist (`ambiente.mjs`): lint e teste podem rodar código escrito pelo modelo e não veem `.env`.

## Testar

Um arquivo: `node --test ops/claude-code/trava.test.mjs`. Teste de segurança novo vai junto de `ciclo-seguranca.test.mjs` ou `trava.test.mjs`.
