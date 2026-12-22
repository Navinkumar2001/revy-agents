---
name: lembretes
description: Cria lembrete com hora quando a pessoa pedir "me lembra" ou "me avisa às Y", criando a rotina de uma vez na hora. Usar para lembrete com prazo ("em 2h", "amanhã 8h", "segunda"). Não usar para anotar fato sem hora (anotar) nem para rotina recorrente de skill.
tools: brain
owner: dono
---

# lembretes

## Quando usar
A pessoa pede lembrete com tempo ("em 2h", "amanhã 8h", "segunda"). Entrada: prazo + do quê.

## Quando não usar
- Fato ou decisão sem hora: é `anotar`.
- Rotina que roda uma skill todo dia: é rotina recorrente, proposta com `brain__propor_cron`.

## Passos
1. Converto o prazo em um agendamento, sempre no fuso do brain (o da data e hora que recebo na conversa):
   - duração ("em 2h", "em 20 min") → disparo único naquele instante;
   - hora ("amanhã 8h", "segunda 9h") → disparo único, com minuto, hora, dia e mês fixos.
2. Agendo com `brain__propor_cron`: pedido `Lembrete: <o quê>`, entrega no privado de quem pediu (`enviaPara` vazio: só quem pediu recebe). Depois de entregue, o lembrete sai da lista sozinho.
3. Pedido para mudar o horário ou o texto de um lembrete que já existe: `brain__crons` para achar o id e `brain__propor_cron` com `id`, nunca um lembrete novo ao lado do antigo. "Rodou?": a última execução aparece em `brain__crons`; não crio outro lembrete para testar.
4. Confirmo em uma linha: o quê e quando. Sem pergunta extra.

## Formato de saída
`Te lembro <quando>, no seu privado: <o quê>. Já está agendado.`

## Erros conhecidos
- Fuso errado faz o lembrete cair na hora errada: sempre o do brain.
- Lembrete sempre manda: o pedido começa com `Lembrete:` e a mensagem sai mesmo que o modelo responda vazio ou NADA A ENVIAR.
- Lembrete de uma vez ("daqui 3 minutos", "dia 12 às 8h") leva minuto, hora, dia e mês fixos e `*` no dia da semana. Aniversário ou data que se repete todo ano vira rotina sem `Lembrete:` no começo, senão some depois da primeira vez.
- Sem `brain__propor_cron` na sessão → aviso que não consigo agendar e peço para repetir o pedido com a hora clara.
- Prazo ambíguo ("depois do almoço") → pergunto a hora, uma vez.

## Exemplos de pedido
- "Me lembra em 2h de ligar pro dentista."
- "Me avisa amanhã às 8h da entrega do trabalho."
- "Me lembra segunda 9h de revisar o relatório."

## Casos de teste
`casos.json`: lembrete vira rotina de uma vez entregue no privado, e fato sem hora é desviado para `anotar`.

## Aprendizados
_(o agente escreve aqui cada vez que algo der errado e depois der certo)_
