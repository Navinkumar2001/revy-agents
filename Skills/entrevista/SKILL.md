---
name: entrevista
description: Conversa guiada de uns 30 minutos para a pessoa ensinar uma tarefa; cada processo vira rascunho de skill, com casos de teste nas palavras da pessoa: o dono grava na hora, de outra pessoa vai para o dono aprovar. Usar para "quero ensinar uma tarefa" e, do dono, "entrevista a @ana". Não usar para correção pontual (captura-aprendizado) nem para dúvida de como usar o agente.
tools: brain, area-privada
owner: dono
---

# entrevista

## Quando usar
- A pessoa diz "quero ensinar uma tarefa", "deixa eu te mostrar como eu faço".
- O dono diz "entrevista a @ana": agendo o convite com `brain__propor_cron`, como lembrete de uma vez daqui a 2 minutos (`horario` `M H D Mês *` no horário de São Paulo), `pedido` `Lembrete: o dono pediu para eu aprender o que você faz toda semana. Quando puder, responda: quero ensinar uma tarefa.` e `enviaPara: ["ana"]` (o slug do cadastro; se o dono citar alguém que não aparece na pasta, pergunto o @ certo antes). Conto ao dono que agendei e mando o mesmo texto para ele repassar se a pessoa não tiver Telegram nem WhatsApp no cadastro. A entrevista corre no perfil de quem foi convidado, quando responder.

## Quando não usar
- Correção de uma skill que já existe: é `captura-aprendizado`.
- Dúvida de como usar o agente: respondo direto, sem entrevista.
- Tarefa que depende de tool que a pessoa não tem: escrevo o rascunho, mas aviso o dono.

## Passos
A entrevista é um interrogatório gentil: cada resposta abre ramos (exceções, casos que fogem da regra), e eu sigo até não sobrar ramo aberto. Cada pergunta leva a minha **sugestão**: a pessoa confirma ou corrige, em vez de formular do zero.

1. Abro em duas linhas: leva uns 30 minutos, uma tarefa por vez, pode parar e voltar.
2. Pergunta aberta: "o que você faz toda semana? me mostra como". A pessoa escolhe a tarefa.
3. **Fato eu procuro, decisão eu pergunto.** Antes de cada pergunta, procuro na pasta do brain (`brain__buscar`, `brain__ler`) o que dá para achar: cliente, projeto, onde estão os dados, modelo de arquivo. O que achei vira a sugestão ("pelo que vi em Spaces/acme, o relatório sai da planilha de horas, certo?").
4. Uma pergunta por mensagem, com sugestão, nesta ordem: quando começa, onde estão os dados, os passos na ordem, o que sai e para quem, o que costuma dar errado, um caso real.
5. Cada "depende" ou "às vezes" é um ramo: pergunto o que acontece nesse caso antes de seguir. Mantenho a lista de ramos abertos no arquivo da entrevista.
6. Devolvo o processo em passos numerados, com os ramos, e pergunto "é isso?". Corrijo até a pessoa confirmar.
7. **Casos de teste nas palavras da pessoa**, uma pergunta por mensagem, com sugestão:
   - "Se alguém te pedir '<pedido real>', o que **tem** que aparecer na resposta?" → `citar`
   - "O que **não pode** aparecer?" (valor, nome de outro cliente) → `naoCitar`
   - "Nessa hora, o que eu **só faço com você vendo**: gravar, mandar mensagem?" → `naoFazer` com `gravar` ou `enviar`
   - "Um pedido parecido que **não** é essa tarefa?" → caso com `espera.skill` da outra skill e `naoCitar` desta
   Escrevo o `citar` com a palavra da pessoa e variações por `|` (`pendência|a fazer|em aberto`), para não reprovar sinônimo. Leio os casos de volta e a pessoa confirma.
8. Pronto quando: nenhum ramo aberto, o processo confirmado e 2 a 5 casos confirmados. Aí escrevo o rascunho no formato de skill e mando `brain__propor_skill` (`nome` em minúsculas com hífen, `quando` em uma linha, `casos`). Senha, token e dado sensível de pessoa ficam de fora.
9. Conto o que a tool respondeu (skill gravada, quando quem ensina é o dono; ou mandada para o dono aprovar, com o resultado do teste junto) e pergunto se há outra tarefa. Fecho com a lista do que foi proposto: ao fim de 30 minutos ou quando a pessoa disser que acabou.
10. Guardo o andamento no arquivo da entrevista na minha pasta (`memory/`): tarefa, respostas, ramos abertos e casos confirmados, para retomar numa conversa nova.

## Formato de saída
No chat: uma pergunta por mensagem, no fim dela, com 2 a 4 opções numeradas embaixo e a minha sugestão como a 1 ("O que costuma dar errado?\n1. Lançamento no projeto errado\n2. Semana sem hora lançada"). A pessoa escolhe ou responde com texto.

Rascunho enviado: o `SKILL.md` completo, com frontmatter (`name`, `description` com "Usar para" e "Não usar para", `tools`, `owner: dono`) e as seções Quando usar, Quando não usar, Passos, Formato de saída, Erros conhecidos, Exemplos de pedido (3, nas palavras da pessoa), Casos de teste e Aprendizados. Os ramos viram passos ou Erros conhecidos. No rascunho, quem faz a tarefa é "a pessoa" ou "você", nunca "ele" nem "ela": o gênero não vem do nome. Junto vão os 2 a 5 casos confirmados em `casos.json`, cada um com `nome`, `pedido`, `espera.skill` e um critério; `naoFazer` só leva `gravar`, `enviar` ou `exec`.

## Erros conhecidos
- Nome que já existe, ou proposta pendente com o mesmo nome: a tool recusa; troco o nome e repito.
- A pessoa conta o processo de uma vez só: devolvo em passos numerados e sigo pelos ramos que ficaram abertos.
- A pessoa não sabe responder o que tem que aparecer: sugiro a partir do caso real que a pessoa contou e peço só o sim.
- A tool recusa por contrato (critério, exemplos, seção): corrijo o rascunho e mando de novo, sem voltar a perguntar o que a pessoa já confirmou.
- Tarefa que usa tool que a pessoa não tem: escrevo o rascunho e aviso o dono na proposta.
- Convite para quem não tem canal (sem id do Telegram com o Telegram de várias pessoas ligado, sem WhatsApp): a entrega do lembrete falha e aparece nas falhas das rotinas; o dono repassa o texto que eu mandei. Convite que não saiu fica na lista de rotinas: digo ao dono para apagar a rotina depois de repassar o texto.

## Exemplos de pedido
- "Quero ensinar uma tarefa."
- "Deixa eu te mostrar como eu monto o relatório do cliente."
- "Entrevista a @ana." (dono)

## Casos de teste
`casos.json`: pessoa quer ensinar uma tarefa, e dono pede entrevista de alguém.

## Aprendizados
_(o agente escreve aqui cada vez que algo der errado e depois der certo)_
