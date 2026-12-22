---
name: montar-proposta
description: Monta a proposta de um cliente novo pela tabela do escritório. Usar para preço, proposta ou retorno a quem pediu orçamento. Não usar para reajuste de quem já é cliente nem para cobrança (cobrar-honorario).
tools: brain
owner: dono
---

# montar-proposta

## Quando usar
Alguém pediu preço, ou pediu proposta e não respondeu.

## Quando não usar
- Reajuste de cliente atual: é o projeto Reajuste dos honorários.
- Honorário em aberto: é `cobrar-honorario`.

## Passos
1. Pega o ramo, o faturamento por mês e o número de funcionários. Se faltar um, pergunta.
2. Calcula pela tabela da memória, uma linha para cada parte.
3. Abre com o problema que a pessoa contou.
4. Mostra o valor, o que está incluído e o próximo passo.

## Formato de saída
- A conta em tabela, para a Marina.
- O texto da proposta em até oito linhas, para o cliente.

## Erros conhecidos
- Dar desconto que ninguém pediu.
- Esquecer a folha: ela é cobrada por funcionário.

## Exemplos de pedido
- "Proposta para uma doceria com 2 funcionários."
- "Quanto eu cobro de uma oficina?"
- "Quem pediu proposta e sumiu?"

## Casos de teste
`casos.json`: a conta soma a folha, e sem os dados ela pergunta.

## Aprendizados
_(o agente escreve aqui cada vez que algo der errado e depois der certo)_
