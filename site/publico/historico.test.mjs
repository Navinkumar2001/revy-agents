import test from 'node:test';
import assert from 'node:assert/strict';
import { arquivar } from './historico.mjs';

const conv = (id, quando, ...textos) => ({ id, quando, titulo: id, mensagens: textos.map((texto, i) => ({ role: i % 2 ? 'assistant' : 'user', texto })) });
const max = { maxItens: 20, maxMsgs: 100 };

test('arquivar: só abrir e sair de uma conversa não muda hora nem ordem', () => {
  const itens = [conv('a', '15:00', 'oi', 'olá'), conv('b', '01:52', 'emails?', 'aqui')];
  const r = arquivar(itens, { ...conv('b', '15:29', 'emails?', 'aqui'), mensagens: [{ role: 'user', texto: 'emails?', quando: 1 }, { role: 'assistant', texto: 'aqui', passos: [] }] }, max);
  assert.equal(r.mudou, false);
  assert.equal(r.itens, itens);
});

test('arquivar: mensagem nova sobe a conversa para o topo com a hora nova', () => {
  const r = arquivar([conv('a', '15:00', 'oi'), conv('b', '01:52', 'emails?', 'aqui')], conv('b', '15:40', 'emails?', 'aqui', 'e ontem?'), max);
  assert.equal(r.mudou, true);
  assert.deepEqual(r.itens.map(e => [e.id, e.quando]), [['b', '15:40'], ['a', '15:00']]);
});

test('arquivar: conversa nova entra no topo; projeto conta como mudança, modelo escolhido ao abrir não', () => {
  assert.deepEqual(arquivar([conv('a', '1', 'oi')], conv('n', '2', 'novo'), max).itens.map(e => e.id), ['n', 'a']);
  assert.equal(arquivar([conv('a', '1', 'oi')], { ...conv('a', '2', 'oi'), projeto: 'alpha' }, max).mudou, true);
  assert.equal(arquivar([conv('a', '1', 'oi')], { ...conv('a', '2', 'oi'), modelo: 'padrao' }, max).mudou, false);
});

test('arquivar: respeita o tamanho da lista', () => {
  assert.equal(arquivar([conv('a', '1', 'x'), conv('b', '1', 'y')], conv('c', '2', 'z'), { maxItens: 2, maxMsgs: 100 }).itens.length, 2);
});
