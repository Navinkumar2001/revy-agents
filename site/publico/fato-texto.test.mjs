import test from 'node:test';
import assert from 'node:assert/strict';
import { dataDoTexto } from './fato-texto.mjs';

const hoje = new Date(2026, 9, 29);

test('dataDoTexto: dia futuro fica no ano; dia que já passou vai para o próximo', () => {
  assert.equal(dataDoTexto('laudo até 15/12', hoje), '2026-12-15');
  assert.equal(dataDoTexto('laudo até 29/10', hoje), '2026-10-29');
  assert.equal(dataDoTexto('laudo até 5/10', hoje), '2027-10-05');
  assert.equal(dataDoTexto('laudo até 28/10', hoje), '2027-10-28');
  assert.equal(dataDoTexto('laudo até 3/1', hoje), '2027-01-03');
});

test('dataDoTexto: sem data ou data impossível devolve vazio', () => {
  assert.equal(dataDoTexto('laudo', hoje), '');
  assert.equal(dataDoTexto('até 31/2', hoje), '');
  assert.equal(dataDoTexto('até 40/13', hoje), '');
});
