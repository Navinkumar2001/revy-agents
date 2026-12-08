# Superpowers (cópia fixa)

- Origem: https://github.com/obra/superpowers (licença MIT, em `LICENSE`)
- Versão: 7.0.2, commit `22f0b463e7a5e579904dd6211a520321035526f7` (3 nov 2026)
- Copiado em 7 dez 2026.

## O que entrou

Só o que o Claude Code usa como plugin: `.claude-plugin/plugin.json`, `hooks/` (o SessionStart que injeta a
`using-superpowers`) e `skills/`. Ficaram de fora testes, docs e os manifestos de outras ferramentas.

## O que saiu

- `skills/using-git-worktrees` e `skills/finishing-a-development-branch`: o painel já cria a worktree da conversa,
  roda o portão e junta ou abre PR (`ops/claude-code/ciclo.mjs`). Outras skills ainda citam as duas; a nota da
  conversa (`site/servidor/claude-code.mjs`, NOTA_SUPERPOWERS) diz que esses passos são do painel.

As skills de subagente (`subagent-driven-development`, `dispatching-parallel-agents`, `requesting-code-review`)
ficaram: o Claude Code do painel ainda não tem a tool `Task`, então elas avisam que não dá para delegar.

## Onde é usado

- Claude Code do painel: `--plugin-dir` em toda conversa (`ops/claude-code/execucao.mjs`).
- OpenClaw: `skills.load.extraDirs`, só no allowlist do dono (`ops/agente/config.mjs`), sem `using-superpowers` e
  `brainstorming` (FORA_DO_OPENCLAW em `ops/claude-code/superpowers.mjs`): lá o agente é o assistente geral.

## Atualizar

Copie de novo as mesmas pastas de uma versão nova, apague as duas skills acima, atualize versão e commit aqui e
confira se alguma skill nova conflita com o fluxo do painel.
