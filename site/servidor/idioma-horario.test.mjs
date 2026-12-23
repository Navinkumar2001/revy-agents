import test from 'node:test';
import assert from 'node:assert/strict';
import { descreverHorario } from '../../ops/aprovacao/crons.mjs';
import { horarioEmIngles } from './idioma-horario.mjs';
import { traduzirResposta } from './idioma.mjs';
import { ERROS_CONHECIDOS, MOTIVOS_SEM_ENTREGA, resultadoDaExecucao } from './rotinas-tela.mjs';

const en = (cron) => horarioEmIngles(descreverHorario(cron));

test('o horário da rotina em inglês', () => {
  for (const [cron, frase] of [
    ['0 8 * * *', 'Every day, at 08:00'], ['0 8 * * 1-5', 'Monday to Friday, at 08:00'], ['30 7 * * 1,3,5', 'Monday, Wednesday and Friday, at 07:30'],
    ['0 9 * * 6', 'Every Saturday, at 09:00'], ['0 8,12 1,15 * *', 'Days 1 and 15 of every month, at 08:00 and 12:00'], ['0 8 1 1 *', 'Day 1 of January, at 08:00'],
    ['0 8 * 3 *', 'Every day in March, at 08:00'], ['*/30 9-18 * * 1-5', 'Monday to Friday, every 30 minutes, from 09:00 to 18:30'],
    ['5 * * * *', 'Every day, every hour, at 05 minutes past'], ['* * * * *', 'Custom schedule'], ['x', 'Invalid schedule'],
  ]) assert.equal(en(cron), frase, cron);
});

test('nenhuma frase de horário sobra em português', () => {
  const partes = { min: ['0', '5', '*/15', '*'], hora: ['*', '8', '8,12', '9-18', '*/2', '8-18/2'], dia: ['*', '1', '1,15'], mes: ['*', '1', '3,12'], sem: ['*', '0', '1-5', '2,4', '6'] };
  for (const m of partes.min) for (const h of partes.hora) for (const d of partes.dia) for (const x of partes.mes) for (const s of partes.sem) {
    const cron = `${m} ${h} ${d} ${x} ${s}`, frase = en(cron);
    assert.doesNotMatch(frase, /[à-ÿº]|\b(de|e|a|dias?|todo|toda|cada|hora|horas|minutos|das|aos)\b/i, `${cron}: ${frase}`);
  }
});

test('a resposta do painel em inglês traz o horário traduzido; texto da pessoa e o português ficam como estão', () => {
  const corpo = { pendentes: [{ quandoTexto: 'Todo dia, às 08:00', pedido: 'Todo dia, às 08:00' }, { quando: 'pedir nota fiscal' }] };
  assert.deepEqual(traduzirResposta('en', '/api/fila', corpo), { pendentes: [{ quandoTexto: 'Every day, at 08:00', pedido: 'Todo dia, às 08:00' }, { quando: 'pedir nota fiscal' }] });
  assert.deepEqual(traduzirResposta('pt', '/api/fila', corpo), corpo);
});

test('todo resultado de rotina tem inglês', () => {
  const linhas = [...ERROS_CONHECIDOS.map((erro) => ({ erro })), ...MOTIVOS_SEM_ENTREGA.map((motivo) => ({ motivo })), { erro: 'outro' }, { motivo: 'outro' }, { motivo: 'nada a enviar' }, { entregue: true }];
  for (const l of linhas) {
    const { texto } = resultadoDaExecucao([l]);
    assert.notEqual(traduzirResposta('en', '/api/rotinas', { ultimas: [{ texto }] }).ultimas[0].texto, texto, texto);
  }
});
