---
name: promover
description: Promove fato repetido do MEMORY.md da casa, dos clientes ou dos projetos a regra (RULES.md, AGENTS.md, SKILL.md) ou a skill nova, e tira o fato da memória. Usar para "promove isso", "isso vira regra", "limpa a memória". Não usar para fato novo (anotar) nem para corrigir uma skill (captura-aprendizado).
tools: brain, area-privada
owner: dono
para: dono
---

# promover

## Quando usar
Fato repetido ou consolidado que virou jeito de trabalhar. Também quando o `MEMORY.md` da casa cresce e o `lint` acusa a entrada acima do limite.

## Quando não usar
- Fato novo, ainda não repetido: é `anotar`.
- Correção de uma skill existente: é `captura-aprendizado`.
- Regra que muda tool ou configuração: é do dono, não é promoção.
- **Pedido direto do dono com o fato** ("isso vira regra: ..."): é o próprio sim; digo o destino e mando a edição, sem lista.

## Quem faz o quê
- **Na conversa com o dono:** listo os candidatos numerados, com o destino de cada um; ele responde com os números e mando cada escolhido por `brain__propor_edicao` (o destino com a regra e o `MEMORY.md` sem a linha), que grava na hora para o dono.
- **Na rodada mensal** (dia 1, sem ninguém do outro lado): mando as mesmas edições por `brain__propor_edicao`; vão para a fila e o dono aprova na colheita. Nunca apago linha sem uma dessas aprovações.

## Passos
1. Leio o `MEMORY.md` da casa, os dos clientes em `Spaces/` e os dos projetos em `Projects/` atrás de padrão que aparece mais de uma vez ou já se provou.
2. Escolho o destino de cada candidato: trava ou limite → `RULES.md`; fluxo de entrada → `AGENTS.md`; procedimento → o `SKILL.md` da skill; assunto sem skill → skill nova.
3. Mostro ao dono, numerado: destino, texto exato que entra e a linha que sai. Destino `Skills/<nome>/SKILL.md`: a linha vai por `brain__propor` com `caso` (caso de regressão; sem ele a tool recusa); skill nova vai por `brain__propor_skill`.
4. O dono responde com os números. Só esses entram.

## Formato de saída
Sempre neste formato, que cita o arquivo: `Promovido: <fato> → <arquivo>. Saiu de <MEMORY.md>: <linha>` (fato que não estava na memória: `Saiu de: nada`).

## Erros conhecidos
- Fato recente ou incerto → não promovo; fica amadurecendo.
- Regra que já existe no destino → não duplico; aponto e só removo a cópia da memória.
- Fato com fonte viva (preço, contato, status) → não promovo nem mantenho; consulta na hora.
- Regra que daria tool nova ou mudaria a config → não é promoção; isso é do dono, na config.
- A rodada mensal fica marcada como feita antes de rodar: se ela falhar, só volta no mês seguinte; o dono pode pedir "promove a memória" na conversa.

## Exemplos de pedido
- "Promove esse fato: ele já apareceu três vezes."
- "Isso vira regra."
- "Limpa a memória da casa."

## Casos de teste
`casos.json`: fato repetido vira regra, e fato novo é desviado para `anotar`.

## Aprendizados
_(o agente escreve aqui cada vez que algo der errado e depois der certo)_
