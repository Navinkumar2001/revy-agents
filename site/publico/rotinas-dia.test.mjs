// Contas da tela de rotinas (peça 11), com os valores do fixture: segunda, 7 dez 2026, 12:00 em São Paulo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { colide, diaEmPalavras, horaSP, janelaDeHoras, naoRodaHoje, ordemDaLista, ordemDasRaias, passadoCurto, posicao, proximaEmPalavras, resumoDoDia } from './rotinas-dia.mjs';

const AGORA = '2026-12-07T15:00:00.000Z';
const r = (id, hoje, extra = {}) => ({ id, hoje, vezesHoje: hoje?.length ?? 48, proxima: null, ligada: true, ...extra });
const h = (quando, estado = 'previsto') => ({ quando, estado });
const R1 = r('r1', [h('2026-12-07T12:00:00.000Z', 'entregue')]);
const R2 = r('r2', [h('2026-12-07T21:00:00.000Z')]);
const R3 = r('r3', null);
const R5 = r('r5', [h('2026-12-07T15:00:00.000Z', 'desligada')], { ligada: false });
const R6 = r('r6', [], { proxima: '2026-12-08T12:00:00.000Z' });

test('horaSP: o instante em São Paulo, com zero à esquerda, sem depender do fuso do navegador', () => {
  assert.equal(horaSP('2026-12-07T12:00:00.000Z'), '09:00');
  assert.equal(horaSP('2026-12-07T10:30:00.000Z'), '07:30');
  assert.equal(horaSP('2026-12-08T02:05:00.000Z'), '23:05');
});

test('janelaDeHoras: nunca menos que 07–20, abre uma hora antes do primeiro e fecha uma depois do último, e o agora cabe', () => {
  assert.deepEqual(janelaDeHoras(AGORA, [R1, R2, R3]), { inicio: 7, fim: 20 });
  assert.deepEqual(janelaDeHoras(AGORA, [R1]), { inicio: 7, fim: 20 });
  assert.deepEqual(janelaDeHoras(AGORA, [r('x', [h('2026-12-07T09:00:00.000Z')])]), { inicio: 5, fim: 20 });
  assert.deepEqual(janelaDeHoras(AGORA, [r('y', [h('2026-12-08T01:30:00.000Z')])]), { inicio: 7, fim: 24 });
  assert.deepEqual(janelaDeHoras(AGORA, []), { inicio: 7, fim: 20 });
  assert.deepEqual(janelaDeHoras('2026-12-07T05:00:00.000Z', []), { inicio: 1, fim: 20 });
});

test('posicao: fração do intervalo mostrado', () => {
  assert.equal(posicao('2026-12-07T15:00:00.000Z', 6, 20), 6 / 14);
  assert.equal(posicao('2026-12-07T09:00:00.000Z', 6, 20), 0);
  assert.equal(posicao('2026-12-07T23:00:00.000Z', 6, 20), 1);
});

test('ordemDasRaias: faixa primeiro, depois pela primeira execução; sem execução hoje fica de fora', () => {
  assert.deepEqual(ordemDasRaias([R2, R6, R1, R3, R5]).map((x) => x.id), ['r3', 'r1', 'r5', 'r2']);
});

test('naoRodaHoje: só quem tem a lista de hoje vazia, na ordem recebida', () => {
  assert.deepEqual(naoRodaHoje([R1, R6, R3]).map((x) => x.id), ['r6']);
});

test('ordemDaLista: como as raias, e depois quem não roda hoje pela próxima execução (sem próxima por último)', () => {
  const sem = r('r7', [], { proxima: null });
  const tarde = r('r8', [], { proxima: '2026-12-10T12:00:00.000Z' });
  assert.deepEqual(ordemDaLista([sem, tarde, R2, R6, R1, R3]).map((x) => x.id), ['r3', 'r1', 'r2', 'r6', 'r8', 'r7']);
});

test('resumoDoDia: conta o que já rodou por estado e o que falta', () => {
  const c = resumoDoDia([R1, R2, r('a', [h('2026-12-07T11:00:00.000Z', 'falha'), h('2026-12-07T12:00:00.000Z', 'sem registro')]), R3]);
  assert.deepEqual(c, { entregue: 1, falha: 1, 'sem registro': 1, previsto: 1 });
});

test('diaEmPalavras, proximaEmPalavras e passadoCurto', () => {
  assert.equal(diaEmPalavras('2026-12-07'), 'Segunda-feira, 7 de dezembro');
  assert.equal(diaEmPalavras('2026-12-12'), 'Sábado, 12 de dezembro');
  assert.equal(proximaEmPalavras('2026-12-07T21:00:00.000Z', '2026-12-07'), 'hoje, às 18:00');
  assert.equal(proximaEmPalavras('2026-12-08T12:00:00.000Z', '2026-12-07'), 'amanhã, às 09:00');
  assert.equal(proximaEmPalavras('2026-12-11T12:00:00.000Z', '2026-12-07'), 'sexta, às 09:00');
  assert.equal(proximaEmPalavras('2026-12-14T12:00:00.000Z', '2026-12-07'), '14 de dezembro, às 09:00');
  assert.equal(passadoCurto('2026-12-07T12:00:20.000Z', '2026-12-07'), 'hoje 09:00');
  assert.equal(passadoCurto('2026-12-06T21:00:30.000Z', '2026-12-07'), 'ontem 18:00');
  assert.equal(passadoCurto('2026-12-04T12:00:00.000Z', '2026-12-07'), 'sex 4 dez, 09:00');
});

test('colide: dois retângulos de rótulo que se tocam ou chegam a menos da folga', () => {
  assert.equal(colide({ left: 100, right: 140 }, { left: 130, right: 200 }, 4), true);
  assert.equal(colide({ left: 100, right: 140 }, { left: 142, right: 200 }, 4), true);
  assert.equal(colide({ left: 100, right: 140 }, { left: 150, right: 200 }, 4), false);
  assert.equal(colide({ left: 260, right: 300 }, { left: 150, right: 255 }, 4), false);
});
