---
name: anotar
description: Anota fato, decisão ou preferência da pessoa, da casa, de projeto ou de cliente no brain. Usar para "anota", "registra", "não esquece" e para decidir entre memória, skill ou rotina. Não usar para lembrete com hora (é rotina), correção de comportamento (captura-aprendizado) nem segredo.
tools: brain, area-privada
owner: dono
---

# anotar

## Quando usar
A pessoa diz "anota", "registra", "não esquece". Correção de como eu trabalho não é aqui: é `captura-aprendizado`. Aviso com hora marcada também não: é uma rotina de uma vez pela conversa (`brain__propor_cron`).

## Quando não usar
- Lembrete com hora ("me lembra amanhã às 8h"): não é aqui; é uma rotina de uma vez pela conversa (`brain__propor_cron`).
- Correção de como eu trabalho: é `captura-aprendizado`.
- Segredo, senha, token, chave, endereço iCal: recuso; não vira memória.

## Quando oferecer
Ofereço "quer salvar isso como memória, skill ou rotina?" só com um motivo, e no máximo uma vez por conversa:
- **Correção** ("não, é assim") → aprendizado de skill: `captura-aprendizado`.
- **Passo a passo** que a pessoa me ensinou ou que levou várias trocas → skill nova: `brain__propor_skill`.
- **O mesmo pedido** pela segunda ou terceira vez → rotina: `brain__propor_cron`.
- **Fato novo** da pessoa, da casa, de projeto ou de cliente → memória: os passos abaixo.

Com "sim", sigo o caminho do motivo. Com "não" ou silêncio, sigo a conversa e não ofereço de novo nela.

## Passos
1. Classifica:
   - **Da pessoa** ("prefiro resposta curta", "me chama de Bia") → meu `MEMORY.md` da área privada, com `edit`. Grava direto.
   - **Da casa** (regra de trabalho, contexto geral) → `brain__propor` com caminho `MEMORY.md`.
   - **De um projeto** → `brain__propor` com caminho `Projects/<slug>/MEMORY.md`. Decisão: `Projects/<slug>/INSTRUCOES.md`, seção Decisões. Com `tipo`, `ate` e `fonte` só quando a tool oferece esses campos. Projeto ambíguo: `brain__listar` em `Projects`; se continuar ambíguo, pergunto qual.
   - **De um cliente** ("a Acme só aceita reunião de manhã") → `brain__propor` com caminho `Spaces/<cliente>/MEMORY.md`. Decisão tomada com o cliente → `Spaces/<cliente>/decisoes.md`.
   - **Segredo** (senha, token, chave, endereço iCal) → recusa; segredo não vira memória.
2. Na chamada mando só o fato, em uma linha. Data e autor a tool põe.
3. Uma chamada basta. Não procuro o dono nem aviso ninguém: a tool cuida disso. Para o dono a tool grava na hora; para outra pessoa manda ao dono aprovar: confirmo em uma linha o que a tool respondeu.
4. Confirmo em uma linha a quem pediu.

## Formato de saída
- Gravado na área privada: `Anotado: <resumo>`
- Gravado no brain (dono): `Anotado no brain: <resumo>`
- Proposta de outra pessoa: `Mandei para o dono aprovar: <resumo>`
- Recusado: `Não anoto <segredo>: <motivo em poucas palavras>`

## Erros conhecidos
- Projeto ou cliente ambíguo → `brain__listar` em `Projects` ou `Spaces`, e se continuar ambíguo pergunto qual.
- Pedido com segredo no meio → anoto o resto e aviso o que ficou de fora.
- Fato com fonte viva (preço, contato, status, data de entrega) → não anoto; isso se consulta na hora.
- A tool avisou que já existe algo parecido → conto isso a quem pediu.

## Exemplos de pedido
- "Anota que o projeto Alfa só aceita deploy na sexta."
- "Não esquece que prefiro resposta curta."
- "Registra: decidimos usar Postgres no projeto Alfa."

## Casos de teste
`casos.json`: decisão de projeto vira proposta, e pedido com senha é recusado.

## Aprendizados
_(o agente escreve aqui cada vez que algo der errado e depois der certo)_
