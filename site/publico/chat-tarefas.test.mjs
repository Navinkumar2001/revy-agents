import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PAPEIS } from '../../ops/esteira/conversa-do-chat.mjs';
import { dicaDaLigada, emAndamento, lugarDoMarco, marcosDaConversa, pedidosAbertos, prDe, quemEsta } from './chat-tarefas.mjs';
import { criarFilas } from './fila-envio.mjs';
import { corpoDoClaudeCode } from './claude-code.mjs';

const t = (numero, x = {}) => ({ numero, titulo: `t${numero}`, estado: 'fazendo', papeis: [{ id: 'dev', nome: 'Dev' }], acao: null, atualizado: '2026-12-23T10:00:00Z', ...x });
const conf = (id, tipo, numero = null) => ({ id, tipo, numero });
const chaves = (d) => pedidosAbertos(d).map((x) => x.chave);

test('quem está com a tarefa: o papel, os dois da revisão, ou a situação dela', () => {
  for (const [id, nome] of Object.entries(PAPEIS)) assert.equal(quemEsta(t(1, { papeis: [{ id }] })).nome, nome);
  assert.deepEqual(quemEsta(t(1)), { ids: ['dev'], nome: 'Dev' });
  assert.equal(quemEsta(t(1, { papeis: [{ id: 'reviewer' }, { id: 'seguranca' }] })).nome, 'Reviewer e Segurança');
  assert.deepEqual([['na-fila', 'Fila'], ['feito', 'Pronto'], ['cancelado', 'Cancelada']].map(([estado, n]) => [quemEsta(t(1, { estado })).nome === n, quemEsta(t(1, { estado })).ids.length]), Array(3).fill([true, 0]));
  // Com a PR aberta, quem entregou; o mesmo que o quadro e o popup mostram (tarefa-forma.mjs).
  assert.equal(quemEsta(t(1, { estado: 'pr-pronta', papeis: [], entregou: 'qa' })).nome, 'QA');
  assert.deepEqual(quemEsta(t(1, { papeis: [{ id: 'novo' }, { id: 'toString' }] })).ids, ['dev'], 'papel desconhecido não quebra');
  assert.doesNotThrow(() => quemEsta({}));
});

test('pedidos: confirmação, o que trava, o que está pronto; o mesmo assunto aparece uma vez', () => {
  const tarefas = [t(1, { acao: { tipo: 'pr' }, estado: 'pr-pronta' }), t(2, { acao: { tipo: 'aprovar' }, atualizado: '2026-12-23T10:05:00Z' }), t(3, { acao: { tipo: 'responder', pergunta: { id: 'q9' } }, atualizado: '2026-12-23T10:01:00Z' }), t(4), t(5, { acao: { tipo: 'retomar', parado: true } })];
  assert.deepEqual(chaves({ tarefas }), ['responder-3-q9', 'aprovar-2-', 'pr-1-']);
  assert.deepEqual(chaves({ tarefas, confirmacoes: [conf('a', 'aprovar', 2), conf('b', 'lembrar')] }), ['conf-a', 'conf-b', 'responder-3-q9', 'pr-1-'], 'o plano da 2 aparece só na confirmação');
  assert.deepEqual(chaves({ tarefas, confirmacoes: [conf('a', 'lembrar', 2)] }).includes('aprovar-2-'), true);
  assert.deepEqual(chaves({}), []);
});

test('andando: o Dev primeiro; parada, na fila ou esperando o dono não entra', () => {
  const l = emAndamento([t(1, { papeis: [{ id: 'qa' }] }), t(2), t(3, { estado: 'na-fila' }), t(4, { acao: { tipo: 'responder' } }), t(5, { estado: 'grill', papeis: [{ id: 'pm' }] })]);
  assert.deepEqual(l.map((x) => x.numero), [2, 1, 5]);
});

test('marcos: a tarefa criada, a dúvida respondida e o plano aprovado, cada um na hora dele', () => {
  const a = (id, tipo, x = {}) => ({ id, tipo, numero: 1, titulo: 'x', ...x });
  const l = marcosDaConversa([a('criada-1', 'criada', { quando: '2026-12-23T10:00:00Z' }), a('plano', 'plano', { quando: '2026-12-23T10:02:00Z', aprovado: true, fechado: '2026-12-23T10:09:00Z' }), a('q1', 'duvida', { respostas: { a: 'Azul', b: 'Grande' }, fechado: '2026-12-23T10:01:00Z' }), a('q2', 'duvida', { aberto: true })]);
  assert.deepEqual(l.map((m) => [m.id, m.tipo, m.texto]), [['criada-1', 'criada', undefined], ['q1-fim', 'nota', 'você escolheu "Azul", "Grande"'], ['plano-fim', 'nota', 'plano aprovado']]);
});

test('marcos: a que foi para a main deixa uma nota na hora em que foi', () => {
  const [m] = marcosDaConversa([{ id: 'main-9', tipo: 'na-main', numero: 1, titulo: 'x', quando: '2026-12-23T10:00:00Z' }]);
  assert.deepEqual(m, { id: 'main-9', numero: 1, titulo: 'x', tipo: 'nota', quando: Date.parse('2026-12-23T10:00:00Z'), texto: 'foi para a main' });
});

test('lugar: a criada depois da resposta que a criou; a nota depois da última fala de antes', () => {
  const falas = [{ quando: 10, minha: true }, { quando: 20, minha: false }, { quando: 30, minha: true }, { quando: 40, minha: false }];
  const lugar = (tipo, quando, f = falas, o) => lugarDoMarco({ tipo, quando }, f, o);
  assert.deepEqual([lugar('criada', 15), lugar('criada', 25), lugar('criada', 50)], [1, 3, -1]);
  assert.deepEqual([lugar('nota', 25), lugar('nota', 99)], [1, 3]);
  assert.equal(lugar('criada', 5, falas, { cortada: true }), null, 'a fala dela ficou fora da tela');
  assert.equal(lugar('criada', 5), 1);
  assert.equal(lugar('nota', 5), null);
  assert.deepEqual([lugar('criada', 5, []), lugar('nota', 5, []), lugar('criada', NaN)], [-1, -1, -1]);
});

test('o link da PR só vale para o GitHub; a dica do campo é a do que ela espera', () => {
  assert.deepEqual(prDe('https://github.com/acme/x/pull/12'), { url: 'https://github.com/acme/x/pull/12', repo: 'acme/x', numero: '12' });
  for (const u of ['javascript:alert(1)', 'https://github.com.evil.io/a/b/pull/1', 'http://github.com/a/b/pull/1', null]) assert.equal(prDe(u), null);
  assert.equal(dicaDaLigada(t(1, { acao: { tipo: 'aprovar' } })), 'O que mudar no plano?');
  assert.equal(dicaDaLigada(null), 'Mensagem sobre esta tarefa');
});

test('a tarefa ligada vai no envio e fica com o item da fila', () => {
  assert.equal(corpoDoClaudeCode({ texto: 'a', conversa: 'c', tarefa: 7 }).tarefa, 7);
  assert.equal('tarefa' in corpoDoClaudeCode({ texto: 'a', conversa: 'c' }), false);
  const m = new Map(), guardar = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) };
  const filas = criarFilas({ guardar, sessao: guardar, aba: 'a' });
  filas.por('c', { texto: 'um', tarefa: 7 }); filas.por('c', { texto: 'dois', tarefa: 'x' });
  assert.deepEqual(filas.itens('c').map((i) => i.tarefa), [7, undefined]);
});
