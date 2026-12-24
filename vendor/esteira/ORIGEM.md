# Skills da esteira (cópia fixa)

As skills que as etapas do Desenvolvedor abrem (`SKILLS_DA_ETAPA` em `ops/esteira/etapas.mjs`), para a instalação que
não tem kit de skills nem plugin do Claude Code: o app de desktop no modo local e qualquer VPS nova. Copiado em 21 dez 2026.

## De onde vem cada uma

| Skill | Origem | Licença | Versão |
|---|---|---|---|
| grilling, domain-modeling, to-spec, to-tickets, prototype, codebase-design, implement, tdd, diagnosing-bugs, code-review | https://github.com/mattpocock/skills (plugin `mattpocock-skills`) | MIT, `LICENSE` em cada pasta | 1.3.1, commit `49dd158d1076134a641b33efb035946536778336` |
| ponytail, ponytail-review | https://github.com/DietrichGebert/ponytail | MIT, `LICENSE` em cada pasta | commit `356918eba965ee1eac64bd3a7f0dd02108350de5` |
| frontend-design | https://github.com/anthropics/claude-plugins-official (plugin `frontend-design`) | Apache 2.0, `LICENSE.txt` na pasta | 1.1.1, commit `f8c5e7a1dcb71b10cb74586224b5401f3de5db28` |
| research-skills-matt | kit de skills do dono do motor | do próprio dono | 21 dez 2026 |

Ficam fora daqui:

- `receiving-code-review` e `verification-before-completion`: já vêm em `vendor/superpowers`.
- `run` e `security-review`: vêm dentro do binário do Claude Code (`EMBUTIDAS`).

## Fontes da tela (`fontes/`)

As que o Design pode usar (`url(fonte:<nome>)`, `ops/esteira/ver-tela.mjs`). Só o woff2 latino variável e a licença de cada
pacote npm, baixados com `npm pack` em 24 dez 2026. Licença SIL OFL 1.1 (`<nome>.LICENSE`).

| Fonte | Pacote | Versão |
|---|---|---|
| inter | `@fontsource-variable/inter` | 5.3.2 |
| geist | `@fontsource-variable/geist` | 5.3.1 |
| figtree | `@fontsource-variable/figtree` | 5.3.1 |
| instrument-sans | `@fontsource-variable/instrument-sans` | 5.3.1 |
| source-serif-4 | `@fontsource-variable/source-serif-4` | 5.3.2 |

## O que entrou

Só o que o Claude Code lê: `SKILL.md` e os arquivos que ele cita. Ficou fora `agents/openai.yaml` (metadado do Codex) das
skills do mattpocock. Nenhum texto foi mudado.

## Como é usado

`ops/esteira/skills-do-motor.mjs`. Antes de cada etapa, a esteira procura a skill na pasta da conta, no superpowers e nos
plugins instalados da conta (`skillExiste`). As que só existem aqui são copiadas para um plugin montado na pasta do card
(`estado/esteira/<card>/skills-do-motor`), que vai à etapa por `--plugin-dir`. Quem já tem a skill (kit ou plugin) continua
usando a sua, e o motor não repete nome.

## Atualizar

Copie de novo as mesmas pastas de uma versão nova, tire `agents/`, mantenha o `LICENSE` em cada pasta, atualize versão e
commit aqui. Skill nova em `SKILLS_DA_ETAPA` entra aqui também: o teste `ops/esteira/skills-do-motor.test.mjs` cobra.
