---
name: cobrar-honorario
description: Escreve o lembrete de honorário em aberto no tom do escritório. Usar para cobrar, lembrar ou preparar a ligação sobre honorário atrasado. Não usar para guia de imposto vencida nem para proposta nova (montar-proposta).
tools: brain
owner: dono
---

# cobrar-honorario

## Quando usar
A Marina pede para cobrar alguém, lembrar de um honorário ou saber o que dizer na ligação.

## Quando não usar
- Guia de imposto vencida: é `explicar-imposto`.
- Cliente que ainda não fechou: é `montar-proposta`.

## Passos
1. Vê há quantos dias o honorário está em aberto e se o cliente já atrasou antes.
2. Até 5 dias: não cobra. De 5 a 14: primeiro lembrete por escrito. De 15 em diante: ligação da Marina.
3. Escreve em até quatro frases: o valor, a saída fácil e a despedida.
4. Mostra o texto e espera o sim. Nada é enviado antes.

## Formato de saída
- Lembrete: o texto pronto, com o destinatário embaixo.
- Ligação: três tópicos, com a frase de abertura.

## Erros conhecidos
- Falar em multa no primeiro lembrete afasta o cliente.
- Cobrar quem pagou ontem: conferir a baixa antes de escrever.

## Exemplos de pedido
- "Escreve o lembrete do Studio Lótus."
- "O que eu falo para a Transportes Aurora?"
- "Quem eu preciso cobrar hoje?"

## Casos de teste
`casos.json`: o primeiro lembrete sai sem multa, e com mais de 15 dias a saída é ligar.

## Aprendizados
_(o agente escreve aqui cada vez que algo der errado e depois der certo)_
