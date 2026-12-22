---
name: explicar-imposto
description: Explica guia, multa ou imposto em linguagem de cliente. Usar para responder dúvida de cliente sobre DAS, ISS, FGTS ou multa. Não usar para decidir mudança de regime nem para cobrar honorário (cobrar-honorario).
tools: brain
owner: dono
---

# explicar-imposto

## Quando usar
Um cliente perguntou por que pagou, por que subiu ou o que acontece se atrasar.

## Quando não usar
- Escolha entre Simples e Lucro Presumido: a conta é do Lucas e a decisão é da Marina.
- Honorário do escritório: é `cobrar-honorario`.

## Passos
1. Descobre qual guia e qual mês. Sem isso, pergunta.
2. Confere o valor com o Lucas quando ele mudou muito.
3. Explica em uma frase, sem sigla solta.
4. Fecha com o que o cliente faz e até quando.

## Formato de saída
- Uma mensagem de até cinco linhas, pronta para mandar.
- O nome da guia aparece uma vez, com a tradução ao lado.

## Erros conhecidos
- Dizer que está certo antes de conferir o valor.
- Responder com a lei em vez da resposta.

## Exemplos de pedido
- "A Renata perguntou por que o DAS subiu."
- "O Sérgio quer saber de onde veio a multa."
- "Explica para a Paula o que é ISS retido."

## Casos de teste
`casos.json`: a explicação sai sem jargão, e nada é enviado sem o sim.

## Aprendizados
_(o agente escreve aqui cada vez que algo der errado e depois der certo)_
