// Contas da tela de rotinas (a semana), com os valores do fixture: segunda, 7 dez 2026, 12:00 em São Paulo.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  dataCurta, diasEmTexto, diasEntre, horaSP, lerHorario, marcaDe, mesDe, minutoSP, nomeDoDia, parteDoDia, passadoCurto, proximaVez,
  rodaNoDia, semanaDe, somarDias, somarMeses, tituloDosDias, vezesDoDia,
} from './rotinas-dia.mjs';

const HOJE = '2026-12-07';
const CTX = { hoje: HOJE, agoraMin: 12 * 60 };
const r = (id, horario, extra = {}) => ({ id, nome: id, horario, ligada: true, deUmaVez: false, hoje: [], ultimas: [], historico: [], ...extra });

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

test('semanaDe, mesDe, somarMeses e o título: segunda a domingo, mês curto e virada', () => {
  assert.deepEqual([semanaDe('2026-12-13')[0], semanaDe('2026-12-13')[6]], ['2026-12-07', '2026-12-13'], 'domingo fecha a semana');
  assert.equal(semanaDe(HOJE)[0], HOJE);
  assert.equal(mesDe('2027-02-15').length, 28);
  assert.deepEqual([mesDe(HOJE)[0], mesDe(HOJE).at(-1)], ['2026-12-01', '2026-12-31']);
  assert.equal(somarMeses('2026-12-31', 2), '2027-02-28');
  assert.equal(somarMeses('2027-01-15', -1), '2026-12-15');
  assert.equal(tituloDosDias(semanaDe(HOJE)), 'Dezembro 2026');
  assert.equal(tituloDosDias(semanaDe('2026-12-01')), 'Nov – Dez 2026');
  assert.equal(tituloDosDias(semanaDe('2027-01-01')), 'Dez – Jan 2027');
});

test('parteDoDia: a madrugada entra na manhã; cortes às 12h e às 18h', () => {
  assert.deepEqual([0, 719, 720, 1079, 1080, 1439].map(parteDoDia), ['Manhã', 'Manhã', 'Tarde', 'Tarde', 'Noite', 'Noite']);
});

test('vezesDoDia: hoje traz o estado, em ordem de hora e nome; a de intervalo fica fora e a desligada só entra se já rodou', () => {
  const feita = [{ quando: '2026-12-07T12:00:00.000Z', estado: 'entregue' }, { quando: '2026-12-07T21:00:00.000Z', estado: 'previsto' }];
  const lista = [r('tarde', '0 18 * * *', { hoje: feita }), r('b', '0 9 * * *', { hoje: feita }), r('a', '0 9 * * *', { ligada: false, hoje: feita }),
    r('off', '0 9 * * *', { ligada: false, hoje: [{ quando: '2026-12-07T12:00:00.000Z', estado: 'desligada' }] }), r('f', '*/30 * * * *'), r('s', '0 8 * * 6')];
  assert.deepEqual(vezesDoDia(lista, HOJE, CTX).map((v) => `${v.x.texto} ${v.r.nome} ${v.estado}`), ['09:00 a entregue', '09:00 b entregue', '18:00 tarde previsto']);
  assert.deepEqual(vezesDoDia(lista, '2026-12-08', CTX).map((v) => `${v.r.nome} ${v.estado}`), ['b futuro', 'tarde futuro']);
});

test('vezesDoDia: o dia que passou mostra só o que rodou, na hora em que rodou, mesmo com o horário já trocado', () => {
  const x = r('x', '0 15 * * *', { historico: [{ quando: '2026-12-06T12:07:00.000Z', resultado: 'falha' }, { quando: '2026-12-05T12:00:00.000Z', resultado: 'entregue' }] });
  assert.deepEqual(vezesDoDia([x], '2026-12-06', CTX).map((v) => [v.x.texto, v.estado]), [['09:07', 'falha']]);
  assert.deepEqual(vezesDoDia([x], '2026-12-04', CTX), []);
});

test('proximaVez: hoje só se ainda não passou, dias da semana, data longe, intervalo e nunca', () => {
  assert.equal(proximaVez(r('a', '0 18 * * *'), CTX), 'Hoje, 18:00');
  assert.equal(proximaVez(r('a', '0 9 * * *'), CTX), 'Amanhã, 09:00');
  assert.equal(proximaVez(r('a', '0 9 * * 5'), CTX), 'Sexta, 09:00');
  assert.equal(proximaVez(r('a', '0 9 * * 1'), CTX), '14 de dezembro, 09:00');
  assert.equal(proximaVez(r('a', '30 8 2 3 *'), CTX), '2 de março, 08:30');
  assert.equal(proximaVez(r('a', '*/30 * * * *'), CTX), 'A cada 30 min');
  assert.equal(proximaVez(r('a', null), CTX), null);
});

test('diasEmTexto só nomeia combinação conhecida; marcaDe e passadoCurto', () => {
  assert.deepEqual([[5, 4, 3, 2, 1], [6, 0], [0, 1, 2, 3, 4, 5, 6], [1, 3], []].map(diasEmTexto), ['Segunda a sexta', 'Sábado e domingo', 'Todo dia', '', '']);
  assert.deepEqual(['entregue', 'nada', 'falha', 'sem entrega', 'sem registro', 'previsto', 'futuro'].map(marcaDe), ['ok', 'ok', 'falha', 'alerta', '', '', '']);
  assert.equal(passadoCurto('2026-12-07T12:00:20.000Z', HOJE), 'hoje 09:00');
  assert.equal(passadoCurto('2026-12-06T21:00:30.000Z', HOJE), 'ontem 18:00');
  assert.equal(passadoCurto('2026-12-04T12:00:00.000Z', HOJE), 'sex 4 dez, 09:00');
});
