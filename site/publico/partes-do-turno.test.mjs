import test from 'node:test';
import assert from 'node:assert/strict';
import { partesDoTurno, itensDosPassos } from './partes-do-turno.mjs';

const P = { tipo: 'passo' }, T = (texto) => ({ tipo: 'texto', texto }), L = (id, parcial = '') => ({ tipo: 'lida', id, parcial });

test('sem mensagem lida no meio: uma parte só, com tudo e a resposta final', () => {
  assert.deepEqual(partesDoTurno([P, T('Vou rodar.'), P], 'Feito.'), [{ tipo: 'fala', de: 0, ate: 3, texto: 'Feito.' }]);
  assert.deepEqual(partesDoTurno([], 'Oi.'), [{ tipo: 'fala', de: 0, ate: 0, texto: 'Oi.' }]);
});

test('lida no meio do trabalho: o bloco de antes fecha, a mensagem fica embaixo dele, a resposta dela e o resto vêm depois', () => {
  const itens = [P, P, L('m1'), T('Estou nos testes, faltam 2.'), P, P, T('Rodando o lint.'), P];
  assert.deepEqual(partesDoTurno(itens, 'Pronto.'), [
    { tipo: 'fala', de: 0, ate: 2, texto: '' },
    { tipo: 'meio', id: 'm1' },
    { tipo: 'fala', de: 3, ate: 4, texto: 'Estou nos testes, faltam 2.' },
    { tipo: 'fala', de: 4, ate: 8, texto: 'Pronto.' },
  ]);
});

test('a resposta à mensagem é a última fala: ela é a resposta final, sem parte vazia depois', () => {
  assert.deepEqual(partesDoTurno([P, L('m1')], 'Sim, terminei.'), [
    { tipo: 'fala', de: 0, ate: 1, texto: '' },
    { tipo: 'meio', id: 'm1' },
    { tipo: 'fala', de: 2, ate: 2, texto: 'Sim, terminei.' },
  ]);
});

test('lida com o turno fechando: o que ele já tinha escrito fica no bloco de antes, visível', () => {
  assert.deepEqual(partesDoTurno([L('m1', 'Oi.')], 'Banana.'), [
    { tipo: 'fala', de: 0, ate: 0, texto: 'Oi.' },
    { tipo: 'meio', id: 'm1' },
    { tipo: 'fala', de: 1, ate: 1, texto: 'Banana.' },
  ]);
});

test('lida antes de qualquer passo e duas seguidas: sem bloco vazio entre elas', () => {
  assert.deepEqual(partesDoTurno([L('m1'), L('m2'), P], 'Ok.'), [
    { tipo: 'meio', id: 'm1' }, { tipo: 'meio', id: 'm2' }, { tipo: 'fala', de: 2, ate: 3, texto: 'Ok.' },
  ]);
});

test('itensDosPassos: os cortes entram na posição em que a lista estava quando a mensagem foi lida', () => {
  const passos = [{ id: 'a', rotulo: 'Lendo' }, { id: 'texto-1', texto: 'Li.' }, { id: 'b', rotulo: 'Rodando' }];
  const itens = itensDosPassos(passos, [{ id: 'm1', n: 1, parcial: '' }, { id: 'm2', n: 9, parcial: 'x' }]);
  assert.deepEqual(itens.map((i) => i.tipo), ['passo', 'lida', 'texto', 'passo', 'lida']);
  assert.equal(itens[0].passo, passos[0]);
  assert.equal(itens[4].parcial, 'x');
});
