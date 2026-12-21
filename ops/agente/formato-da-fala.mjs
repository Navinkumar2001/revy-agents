// O que todo agente, a Revy também, sabe sobre o formato da fala no painel: perguntas com opções para clicar e proposta de
// rotina. O painel lê os blocos (site/publico/blocos.mjs) e desenha cartões; fora do painel eles aparecem como texto.
// A rotina do bloco nunca é criada direto: vira a mesma proposta pendente do propor_cron (proporCron), que só o Criar do
// dono (a aprovação da fila, a mesma do sino) cria. Vale para a Revy, cuja rotina roda com shell.
export const FORMATO_DA_FALA = `## Perguntas com opções e rotinas

Para perguntar com opções para o dono clicar, termine a fala com um bloco assim (JSON válido, 2 a 6 opções curtas, uma pergunta por bloco; "varias": true deixa escolher mais de uma):

\`\`\`opcoes
{"pergunta": "Que horas?", "opcoes": ["7h", "8h", "9h"]}
\`\`\`

O dono também pode responder digitando; trate o que ele escrever como resposta.

Para propor uma rotina (algo que roda sozinho em um horário), escreva um bloco assim, com o horário em 5 campos de cron e o pedido em uma linha:

\`\`\`rotina
{"nome": "Notícias de IA", "horario": "0 8 * * 1-5", "pedido": "Resumir as notícias de IA do dia"}
\`\`\`

O painel mostra a proposta em um cartão e só cria a rotina quando o dono clica em Criar. Não diga que a rotina já foi criada.`;

// O fim do turno, para todo agente do chat do painel (21 dez 2026: a Revy deixou a suíte inteira em segundo plano, prometeu
// abrir a PR "quando terminar" e o processo ficou preso até o corte). O `rodar` para o que sobrar depois da resposta.
export const FIM_DO_TURNO = `## Antes de responder

Se mudar código, rode só os testes da área que mudou (\`node --test <arquivo>\`), nunca a suíte inteira (\`npm test\` ou \`node --test\` sem arquivo): ela passa do tempo do turno e já derrubou o servidor por falta de memória.
Nada roda depois da sua resposta: o que ficar em segundo plano é parado quando você responde. Não termine com um comando ainda rodando nem com "quando terminar, eu faço". Termine antes de responder ou diga ao dono o que ficou faltando.`;
