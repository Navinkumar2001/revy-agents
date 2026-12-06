---
name: captura-aprendizado
description: Leva a correção da pessoa para os Aprendizados da skill certa; do dono grava na hora, de outra pessoa vai para o dono aprovar. Usar para "isso deu errado, faz assim", "da próxima vez", "corrige essa skill". Não usar para fato novo (anotar).
tools: brain, area-privada
owner: dono
---

# captura-aprendizado

## Quando usar
A pessoa corrige um comportamento meu ou relata que algo falhou. Fato novo do dia a dia não é aqui: é `anotar`.

## Quando não usar
- Fato novo do dia a dia: é `anotar`.
- Correção que muda ferramenta ou configuração: é config, não skill.

## Passos
1. Acho a skill dona do assunto: `brain__ler` em `SKILLS.md` e no `SKILL.md` candidato.
2. Monto o aprendizado em uma linha: `<o que deu errado> → <o que fazer em vez disso>`.
3. Monto o caso de regressão: `nome`, `pedido` (a pergunta que deu errado), `espera.skill` com o nome da skill e um critério (`citar`, `naoCitar`, `fonte`, `ferramentas` ou `naoFazer`). Sem caso, a correção não entra.
4. `brain__propor` com caminho `Skills/<nome>/SKILL.md`, `texto` e `caso`. A linha entra no fim do arquivo, que é a seção Aprendizados, e o caso entra em `casos.json` com `regressao: true`.
5. Conto o que a tool respondeu: gravado (dono) ou mandado para o dono aprovar.

## Formato de saída
- Dono: `Gravei, na skill <nome>: <resumo>`
- Outra pessoa: `Mandei para o dono aprovar, na skill <nome>: <resumo>`

## Erros conhecidos
- Não dá para saber a skill → pergunto qual, não chuto.
- Correção que vale para tudo, não para uma skill → proponho em `RULES.md`, como candidata a regra.
- Correção que é só gosto da pessoa → meu `MEMORY.md` pessoal, direto.
- Assunto sem skill → digo que não existe e sugiro `brain__propor_skill`.
- Pedido sem `caso` → a tool recusa; monto o caso antes de propor.
- Caso com `espera.skill` de outra skill → a tool recusa; corrijo o nome.
- Não sobrescrevo aprendizado antigo: adiciono linha nova.

## Exemplos de pedido
- "Isso deu errado, faz assim da próxima vez."
- "Corrige essa skill: o PDF tem que sair sem capa."
- "Não é assim, o relatório olha só as últimas 48h."

## Casos de teste
`casos.json`: correção da skill certa vira proposta, e fato novo é desviado para `anotar`.

## Aprendizados
_(o agente escreve aqui cada vez que algo der errado e depois der certo)_
