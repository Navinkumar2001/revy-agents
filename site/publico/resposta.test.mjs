import test from 'node:test';
import assert from 'node:assert/strict';
import { caiuNoCaminho, semJson } from './resposta.mjs';

test('semJson: erro do túnel durante reinício pede para esperar; o resto continua apontando o servidor', () => {
  for (const s of [502, 503, 504]) assert.match(semJson(s), /reiniciando/);
  for (const s of [500, 404, 200]) assert.match(semJson(s), /O painel não respondeu/);
});

test('caiuNoCaminho: página de erro do túnel (inclui o 524 do corte de 100 s); erro do painel não', () => {
  for (const s of [502, 503, 504, 520, 522, 524]) assert.equal(caiuNoCaminho(s), true);
  for (const s of [500, 404, 401, 200]) assert.equal(caiuNoCaminho(s), false);
});
