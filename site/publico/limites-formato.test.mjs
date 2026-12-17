import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tempoAte, restante, estadoDoRestante, linhaDaJanela, maisApertada, lidoHa } from './limites-formato.mjs';

const agora = Date.UTC(2026, 11, 17, 12, 0);
const min = 60_000, h = 60 * min, d = 24 * h;

test('tempoAte escreve no máximo duas unidades, a maior primeiro', () => {
  assert.equal(tempoAte(agora + 4 * h + 51 * min, agora), '4h 51m');
  assert.equal(tempoAte(agora + 5 * d + 14 * h + 20 * min, agora), '5d 14h');
  assert.equal(tempoAte(agora + 12 * min + 30_000, agora), '12m');
  assert.equal(tempoAte(agora + 3 * h, agora), '3h');
  assert.equal(tempoAte(agora + 2 * d, agora), '2d');
  assert.equal(tempoAte(agora + 30_000, agora), 'menos de 1m');
  assert.equal(tempoAte(agora - h, agora), 'menos de 1m');
  assert.equal(tempoAte(null, agora), '');
});

test('restante arredonda e fica entre 0 e 100', () => {
  assert.equal(restante(0.034), 97);
  assert.equal(restante(0.17), 83);
  assert.equal(restante(0), 100);
  assert.equal(restante(1), 0);
  assert.equal(restante(1.2), 0);
  assert.equal(restante(undefined), null);
});

test('estado segue a régua do Consumo: âmbar com 20% ou menos, rosa quando acabou', () => {
  assert.equal(estadoDoRestante(97), 'ok');
  assert.equal(estadoDoRestante(21), 'ok');
  assert.equal(estadoDoRestante(20), 'atencao');
  assert.equal(estadoDoRestante(0), 'cheio');
  assert.equal(estadoDoRestante(null), 'sem');
});

test('linhaDaJanela monta nome, porcentagem livre e renovação', () => {
  assert.deepEqual(linhaDaJanela({ id: 'sessao', uso: 0.03, renovaEm: agora + 4 * h + 51 * min }, agora),
    { nome: 'Sessão de 5h', pct: 97, estado: 'ok', renova: 'Renova em 4h 51m', rotulo: 'Sessão de 5h: 97% livre. Renova em 4h 51m.' });
  assert.equal(linhaDaJanela({ id: 'semana', uso: 0.17, renovaEm: agora + 5 * d + 14 * h }, agora).renova, 'Renova em 5d 14h');
  assert.equal(linhaDaJanela({ id: 'mes', uso: 0, renovaEm: null }, agora).renova, 'Renovada');
});

test('maisApertada escolhe a janela com menos sobrando', () => {
  const j = maisApertada([{ id: 'sessao', uso: 0.03 }, { id: 'semana', uso: 0.85 }, { id: 'mes', uso: 0.4 }]);
  assert.equal(j.id, 'semana');
  assert.equal(j.pct, 15);
  assert.equal(maisApertada([]), null);
});

test('lidoHa', () => {
  assert.equal(lidoHa(agora - 20_000, agora), 'Lido agora');
  assert.equal(lidoHa(agora - 3 * min, agora), 'Lido há 3 min');
  assert.equal(lidoHa(agora - 5 * h, agora), 'Lido há 5 h');
  assert.equal(lidoHa(agora - 3 * d, agora), 'Lido há 3 dias');
  assert.equal(lidoHa(undefined, agora), '');
});
