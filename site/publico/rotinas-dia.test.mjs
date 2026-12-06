// Contas da tela de rotinas (a semana), com os valores do fixture: segunda, 7 dez 2026, 12:00 em São Paulo.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  dataCurta, diaEmPalavras, diasEmTexto, diasEntre, estadoEm, faixaDeDias, fraseDoCartao, horaSP, lerHorario, minutoSP,
  nomeDoDia, parteDoDia, passadoCurto, proximaEmPalavras, quandoFoi, rodaNoDia, somarDias, vezesDoDia,
} from './rotinas-dia.mjs';

const HOJE = '2026-12-07';
const CTX = { hoje: HOJE, agoraMin: 12 * 60 };
const r = (id, horario, extra = {}) => ({ id, nome: id, horario, ligada: true, deUmaVez: false, hoje: [], ultimas: [], ...extra });

test('horaSP e minutoSP: o instante em São Paulo, sem depender do fuso do navegador', () => {
  assert.equal(horaSP('2026-12-07T12:00:00.000Z'), '09:00');
  assert.equal(horaSP('2026-12-08T02:05:00.000Z'), '23:05');
  assert.equal(minutoSP('2026-12-07T10:30:00.000Z'), 7 * 60 + 30);
});

test('dias: diferença, soma e nome do dia (Hoje, Amanhã, Ontem, o dia da semana)', () => {
  assert.equal(diasEntre(HOJE, '2026-12-10'), 3);
  assert.equal(somarDias(HOJE, 5), '2026-12-12');
  assert.equal(somarDias('2026-12-30', 3), '2027-01-02');
  assert.equal(nomeDoDia(HOJE, HOJE), 'Hoje');
  assert.equal(nomeDoDia(HOJE, '2026-12-08'), 'Amanhã');
  assert.equal(nomeDoDia(HOJE, '2026-12-06'), 'Ontem');
  assert.equal(nomeDoDia(HOJE, '2026-12-09'), 'Quarta');
  assert.equal(dataCurta('2026-12-09'), '9 de dezembro');
});

test('faixaDeDias: "7 a 11 de dezembro" e, na virada do mês, os dois meses', () => {
  assert.equal(faixaDeDias(['2026-12-07', '2026-12-11']), '7 a 11 de dezembro');
  assert.equal(faixaDeDias(['2026-11-29', '2026-12-03']), '29 de novembro a 3 de dezembro');
});

test('parteDoDia: Madrugada, Manhã, Tarde e Noite nos cortes de 6h, 12h e 18h', () => {
  assert.equal(parteDoDia(5 * 60 + 59), 'Madrugada');
  assert.equal(parteDoDia(6 * 60), 'Manhã');
  assert.equal(parteDoDia(12 * 60), 'Tarde');
  assert.equal(parteDoDia(18 * 60), 'Noite');
});

test('lerHorario: horas, dias da semana, intervalo e data do lembrete', () => {
  const dia = lerHorario(r('a', '0 9 * * 1-5'));
  assert.deepEqual(dia.horas, [{ texto: '09:00', min: 540 }]);
  assert.deepEqual([...dia.dias], [1, 2, 3, 4, 5]);
  assert.equal(dia.intervalo, null);
  assert.equal(lerHorario(r('b', '*/30 * * * *')).intervalo, 'A cada 30 min');
  assert.equal(lerHorario(r('c', '0 * * * *')).intervalo, 'A cada hora');
  assert.equal(lerHorario(r('c2', '*/10 */2 * * *')).intervalo, 'Várias vezes ao dia');
  assert.equal(lerHorario(r('c3', '0 */2 * * *')).intervalo, null);
  assert.equal(lerHorario(r('d', '0,10,20,30,40,50 * * * *')).intervalo, 'Várias vezes ao dia');
  const uma = lerHorario(r('e', '30 14 7 12 *', { deUmaVez: true }));
  assert.deepEqual(uma.data, { dia: 7, mes: 12 });
  assert.deepEqual(uma.horas, [{ texto: '14:30', min: 870 }]);
  assert.deepEqual(lerHorario(r('f', null)).horas, []);
  assert.deepEqual(lerHorario(r('g', 'quebrado')).horas, []);
});

test('rodaNoDia: dias da semana, data do lembrete e dia do mês', () => {
  const util = r('a', '0 9 * * 1-5');
  assert.equal(rodaNoDia(util, '2026-12-07'), true);
  assert.equal(rodaNoDia(util, '2026-12-12'), false);
  const lembrete = r('e', '30 14 7 12 *', { deUmaVez: true });
  assert.equal(rodaNoDia(lembrete, '2026-12-07'), true);
  assert.equal(rodaNoDia(lembrete, '2026-12-08'), false);
  const mensal = r('m', '0 8 10 * *');
  assert.equal(rodaNoDia(mensal, '2026-12-10'), true);
  assert.equal(rodaNoDia(mensal, '2026-12-09'), false);
});

test('estadoEm: hoje vem de `hoje`, dia que passou de `ultimas`, o que vem ainda é futuro', () => {
  const rot = r('a', '0 9,18 * * *', {
    hoje: [{ quando: '2026-12-07T12:00:00.000Z', estado: 'entregue' }, { quando: '2026-12-07T21:00:00.000Z', estado: 'previsto' }],
    ultimas: [{ quando: '2026-12-06T12:00:20.000Z', resultado: 'falha', texto: 'Falhou' }],
  });
  assert.equal(estadoEm(rot, HOJE, 9 * 60, CTX), 'entregue');
  assert.equal(estadoEm(rot, HOJE, 18 * 60, CTX), 'previsto');
  assert.equal(estadoEm(rot, '2026-12-06', 9 * 60, CTX), 'falha');
  assert.equal(estadoEm(rot, '2026-12-06', 18 * 60, CTX), 'passou');
  assert.equal(estadoEm(rot, '2026-12-08', 9 * 60, CTX), 'futuro');
  assert.equal(estadoEm({ ...rot, ligada: false }, '2026-12-08', 9 * 60, CTX), 'desligada');
});

test('fraseDoCartao: só quando há o que dizer (resultado, Desligada, Lembrete); dia que vem fica sem frase', () => {
  assert.equal(fraseDoCartao(r('a', '0 9 * * *'), 'entregue'), 'Entregue');
  assert.equal(fraseDoCartao(r('a', '0 9 * * *'), 'nada'), 'Nada a avisar');
  assert.equal(fraseDoCartao(r('a', '0 9 * * *'), 'falha'), 'Falhou');
  assert.equal(fraseDoCartao(r('a', '0 9 * * *'), 'previsto'), '');
  assert.equal(fraseDoCartao(r('a', '0 9 * * *'), 'futuro'), '');
  assert.equal(fraseDoCartao(r('a', '0 9 * * *'), 'passou'), '');
  assert.equal(fraseDoCartao(r('a', '0 9 * * *', { ligada: false }), 'desligada'), 'Desligada');
  assert.equal(fraseDoCartao(r('l', '0 9 7 12 *', { deUmaVez: true }), 'previsto'), 'Lembrete');
  assert.equal(fraseDoCartao(r('l', '0 9 7 12 *', { deUmaVez: true }), 'entregue'), 'Lembrete, entregue');
});

test('vezesDoDia: ordenadas por hora e depois pelo nome; a faixa de intervalo e o que não roda ficam de fora', () => {
  const a = r('b-tarde', '0 18 * * *', { nome: 'Tarde' }), b = r('a-manha', '0 9 * * *', { nome: 'Manhã' });
  const c = r('c-igual', '0 9 * * *', { nome: 'Antes' }), faixa = r('f', '*/30 * * * *'), sabado = r('s', '0 8 * * 6');
  const v = vezesDoDia([a, b, c, faixa, sabado], HOJE, CTX);
  assert.deepEqual(v.map((x) => `${x.x.texto} ${x.r.nome}`), ['09:00 Antes', '09:00 Manhã', '18:00 Tarde']);
});

test('diasEmTexto e quandoFoi', () => {
  assert.equal(diasEmTexto(r('a', '0 9 * * 1-5'), HOJE), 'Seg a sex');
  assert.equal(diasEmTexto(r('a', '0 9 * * *'), HOJE), 'Todo dia');
  assert.equal(diasEmTexto(r('a', '0 9 * * 5'), HOJE), 'Toda sexta');
  assert.equal(diasEmTexto(r('e', '30 14 7 12 *', { deUmaVez: true }), HOJE), 'Só hoje');
  assert.equal(quandoFoi('2026-12-07T12:00:00.000Z', HOJE), 'hoje às 09:00');
  assert.equal(quandoFoi('2026-12-06T21:00:30.000Z', HOJE), 'ontem às 18:00');
  assert.equal(quandoFoi('2026-12-04T12:00:00.000Z', HOJE), 'sexta às 09:00');
});

test('diaEmPalavras, proximaEmPalavras e passadoCurto', () => {
  assert.equal(diaEmPalavras('2026-12-07'), 'Segunda-feira, 7 de dezembro');
  assert.equal(diaEmPalavras('2026-12-12'), 'Sábado, 12 de dezembro');
  assert.equal(proximaEmPalavras('2026-12-07T21:00:00.000Z', HOJE), 'hoje, às 18:00');
  assert.equal(proximaEmPalavras('2026-12-08T12:00:00.000Z', HOJE), 'amanhã, às 09:00');
  assert.equal(proximaEmPalavras('2026-12-11T12:00:00.000Z', HOJE), 'sexta, às 09:00');
  assert.equal(proximaEmPalavras('2026-12-14T12:00:00.000Z', HOJE), '14 de dezembro, às 09:00');
  assert.equal(passadoCurto('2026-12-07T12:00:20.000Z', HOJE), 'hoje 09:00');
  assert.equal(passadoCurto('2026-12-06T21:00:30.000Z', HOJE), 'ontem 18:00');
  assert.equal(passadoCurto('2026-12-04T12:00:00.000Z', HOJE), 'sex 4 dez, 09:00');
});
