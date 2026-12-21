import test from 'node:test';
import assert from 'node:assert/strict';
import { trocaDoTurno } from './troca-do-turno.mjs';

const pergunta = { role: 'user', texto: 'roda os testes' }, fala = { role: 'assistant', texto: 'Pronto.', modelo: 'claude-code', uso: { contexto: 1 } };

test('sem partes: pergunta, as do meio e a resposta, como antes', () => {
  const r = { noMeio: [{ id: 'm1', texto: 'e o lint?', quando: 5, anexos: ['a1-b.png'] }] };
  assert.deepEqual(trocaDoTurno(pergunta, r, fala), [pergunta, { role: 'user', texto: 'e o lint?', quando: 5, anexos: [{ nome: 'a1-b.png' }] }, fala]);
});

test('com partes: o bloco de antes, a mensagem embaixo dele, a resposta a ela e a resposta final por último', () => {
  const r = { noMeio: [{ id: 'm1', texto: 'oq ta fazendo?', quando: 5 }], partes: [{ fala: '' }, { meio: 'm1' }, { fala: 'Rodando os testes, faltam 2.' }, { fala: 'Pronto.' }] };
  assert.deepEqual(trocaDoTurno(pergunta, r, fala), [
    pergunta,
    { role: 'assistant', texto: '', modelo: 'claude-code' },
    { role: 'user', texto: 'oq ta fazendo?', quando: 5 },
    { role: 'assistant', texto: 'Rodando os testes, faltam 2.', modelo: 'claude-code' },
    fala,
  ]);
});

test('com partes: a do meio que elas não citam fica depois da pergunta; id desconhecido não vira mensagem', () => {
  const r = { noMeio: [{ id: 'antes', texto: 'da retomada' }, { id: 'm1', texto: 'e agora?' }], partes: [{ fala: '' }, { meio: 'm1' }, { meio: 'x' }, { fala: 'Pronto.' }] };
  assert.deepEqual(trocaDoTurno(pergunta, r, fala).map((m) => [m.role, m.texto]), [['user', 'roda os testes'], ['user', 'da retomada'], ['assistant', ''], ['user', 'e agora?'], ['assistant', 'Pronto.']]);
});

test('trocaDoTurno: a resposta do turno curto à mensagem do meio vem logo depois da final, marcada', () => {
  const pergunta = { role: 'user', texto: 'leia os 7' }, fala = { role: 'assistant', texto: 'resumo', modelo: 'opus' };
  const r = { noMeio: [{ id: 'm1', texto: 'quantos já leu?', quando: 5 }], partes: [{ fala: '' }, { meio: 'm1' }, { fala: 'resumo' }], respostaAoMeio: { texto: 'Li 6 de 7.', ids: ['m1'] } };
  assert.deepEqual(trocaDoTurno(pergunta, r, fala).map((m) => [m.role, m.texto, m.respostaAoMeio ?? false]), [
    ['user', 'leia os 7', false], ['assistant', '', false], ['user', 'quantos já leu?', false], ['assistant', 'resumo', false], ['assistant', 'Li 6 de 7.', true],
  ]);
  // Sem partes (turno sem corte), também no fim.
  assert.deepEqual(trocaDoTurno(pergunta, { noMeio: r.noMeio, respostaAoMeio: r.respostaAoMeio }, fala).map((m) => m.texto), ['leia os 7', 'quantos já leu?', 'resumo', 'Li 6 de 7.']);
});
