---
name: lint
description: Confere a saúde da pasta do brain (caminho quebrado, índice desatualizado, arquivo órfão, skill fora do contrato de qualidade, fato sem data, entrada grande demais). Usar para "roda o lint", "tem algo torto no brain?" e no cron semanal. Não usar para corrigir sozinho, aprovar proposta ou testar o comportamento de uma skill.
tools: brain
owner: dono
para: dono
---

# lint

## Quando usar
Pedido explícito, cron semanal, ou antes de fechar um lote de mudanças na pasta.

## Quando não usar
- Corrigir o achado: não; quem corrige é a skill de captura ou o próprio dono.
- Gravar sem o dono pedir: não; o lint só aponta.
- Testar comportamento de skill: é o runner de qualidade, não o lint.

## Entradas
Nada. Opcional: `--json` para saída estruturada.

## Passos
1. Roda da raiz do workspace: `node "$BRAIN_MOTOR/ops/skills/lint.mjs"` (o código é do motor, que o gateway põe em `BRAIN_MOTOR`; o workspace vem de `BRAIN_WORKSPACE`). O script só lê e sai com código 1 quando há erro.
2. Reporta curto: erros primeiro, info depois, com `arquivo:linha`.
3. Não corrige nada sozinho. Só aponta; a correção vem depois, por pedido.

## O que ele confere
- caminho citado entre crases que não existe (fora de nota datada e de `docs/historico.md`, que são registro)
- pasta sem `_indice.md`, item fora do índice (órfão), item citado que sumiu
- skill sem `SKILL.md`, fora do `SKILLS.md`, com frontmatter torto ou tool que não está no `TOOLS.md`
- skill sem descrição com gatilho e fronteira, sem "Quando não usar", sem 3 exemplos, sem `casos.json` ou com caso sem `espera.skill`
- `casos.json` com menos de 2 ou mais de 5 casos, ou com segredo e valor sensível
- fato sem data no `MEMORY.md` e dos projetos
- `CLAUDE.md` com mais de uma linha; `AGENTS.md` e o que ele manda ler acima de 8,5 KB
- seção Aprendizados vazia (só info)

## Formato de saída
`Lint: <n> erro(s)`, seguido de uma linha por achado. Sem erro: `Lint limpo.`

## Erros conhecidos
- `node` fora do `PATH` → o gateway já depende de Node; aviso o dono em vez de tentar outro caminho.
- Entrada acima do limite quase sempre é `MEMORY.md` grande → sugiro transformar fato repetido em regra ou mover fato de projeto para o `MEMORY.md` do projeto.

## Exemplos de pedido
- "Roda o lint."
- "Tem algo torto na pasta do brain?"
- "Confere as skills antes de eu aprovar."

## Casos de teste
`casos.json`: pasta limpa, caminho quebrado e skill fora do contrato.

## Aprendizados
_(o agente escreve aqui cada vez que algo der errado e depois der certo)_
