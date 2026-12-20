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
