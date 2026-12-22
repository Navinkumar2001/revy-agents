---
name: conferir-admissao
description: Confere o que falta para registrar alguém. Usar para admissão de funcionário de cliente, com documentos e prazos. Não usar para férias, desligamento nem para o salário de alguém.
tools: brain
owner: dono
---

# conferir-admissao

## Quando usar
Um cliente vai contratar e é preciso saber o que já chegou e o que falta.

## Quando não usar
- Férias e desligamento: pergunta direto ao agente Pessoal.
- Quanto a pessoa vai ganhar: fica entre o cliente e o Rafael.

## Passos
1. Pega o nome e o primeiro dia de trabalho.
2. Confere identidade, endereço, conta, filhos e exame admissional.
3. Diz o prazo: o registro sai até a véspera do primeiro dia.
4. Mostra quem cobra cada item que falta.

## Formato de saída
- Tabela com uma pessoa por coluna e o que falta em negrito.
- Uma linha no fim com o prazo mais apertado.

## Erros conhecidos
- Dar o registro como certo sem o exame.
- Pedir de novo um documento que já chegou.

## Exemplos de pedido
- "A clínica vai contratar duas recepcionistas. O que falta?"
- "O que eu peço para registrar alguém?"
- "A Priscila já pode começar?"

## Casos de teste
`casos.json`: sem exame não registra, e a lista tem os cinco itens.

## Aprendizados
_(o agente escreve aqui cada vez que algo der errado e depois der certo)_
