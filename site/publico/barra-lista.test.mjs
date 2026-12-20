import test from 'node:test';
import assert from 'node:assert/strict';
import { agentesDaBarra, conversasPorDia, esperandoPorAgente, trabalhandoPorAgente } from './barra-lista.mjs';

const agora = new Date(2026, 11, 13, 21, 0); // domingo, 13 dez 2026, hora local
const ag = (id, grupo = '', extra = {}) => ({ id, nome: id, grupo, ...extra });

test('agentesDaBarra: a mesma ordem da Equipe (Revy, soltos, grupos), sem os títulos dos grupos', () => {
  const lista = [ag('dev', 'Trabalho'), ag('revy', '', { revy: true }), ag('solto'), ag('casa', 'Pessoal'), ag('zap', 'trabalho ')];
  assert.deepEqual(agentesDaBarra({ agentes: lista }).map((x) => x.agente.id), ['revy', 'solto', 'casa', 'dev', 'zap']);
});

test('agentesDaBarra: só o agente da conversa aberta fica aberto; fora da conversa, nenhum', () => {
  const lista = [ag('revy', '', { revy: true }), ag('dev')];
  assert.deepEqual(agentesDaBarra({ agentes: lista, aberto: 'dev' }).map((x) => x.aberto), [false, true]);
  assert.deepEqual(agentesDaBarra({ agentes: lista }).map((x) => x.aberto), [false, false]);
});

test('agentesDaBarra: esperar o sim ganha de trabalhando, como o crachá da Equipe', () => {
  const lista = [ag('revy', '', { revy: true }), ag('dev'), ag('zap')];
  const r = agentesDaBarra({ agentes: lista, esperando: { dev: 2, revy: 0 }, trabalhando: new Set(['dev', 'zap']) });
  assert.deepEqual(r.map((x) => x.sinal), [null, { tipo: 'espera', n: 2 }, { tipo: 'trabalhando' }]);
});

test('agentesDaBarra: colaborador recebe só a Revy e a barra mostra só ela', () => {
  const r = agentesDaBarra({ agentes: [{ id: 'revy', nome: 'Revy', personagem: 'revy' }], aberto: 'revy' });
  assert.deepEqual(r.map((x) => [x.agente.id, x.aberto]), [['revy', true]]);
  assert.deepEqual(agentesDaBarra({ agentes: null }), []);
});

const conv = (id, quando) => ({ id, titulo: id, quando });

test('conversasPorDia: Hoje, Ontem e Antes, na ordem da lista, com a hora curta de cada uma', () => {
  const r = conversasPorDia([
    conv('a', new Date(2026, 11, 13, 9, 47).toISOString()),
    conv('b', new Date(2026, 11, 13, 0, 5).toISOString()),
    conv('c', new Date(2026, 11, 12, 23, 59).toISOString()), // virada do dia: ontem
    conv('d', new Date(2026, 11, 10, 8, 0).toISOString()), // quinta
    conv('e', new Date(2026, 11, 6, 8, 0).toISOString()), // 7 dias: a data
  ], agora);
  assert.deepEqual(r.map((g) => [g.dia, g.itens.map((i) => [i.conversa.id, i.hora])]), [
    ['Hoje', [['a', '09:47'], ['b', '00:05']]],
    ['Ontem', [['c', '23:59']]],
    ['Antes', [['d', 'qui'], ['e', '06/12']]],
  ]);
});

test('conversasPorDia: data ilegível vai para Antes sem hora; lista vazia não tem grupo', () => {
  const r = conversasPorDia([conv('a', 'lixo'), conv('b', undefined)], agora);
  assert.deepEqual(r.map((g) => [g.dia, g.itens.map((i) => [i.conversa.id, i.hora])]), [['Antes', [['a', ''], ['b', '']]]]);
  assert.deepEqual(conversasPorDia([], agora), []);
});

test('esperandoPorAgente: pedidos vivos por agente (sem agente é a Revy) e os cards esperando contam no agente da esteira', () => {
  const agentes = [ag('revy', '', { revy: true }), ag('dev', '', { esteira: {} }), ag('zap')];
  const pendentes = [{ agente: 'zap', expira: 2000 }, { expira: 2000 }, { agente: 'zap', expira: 2000 }, { agente: 'zap', expira: 500 }];
  const cards = [{ tipo: 'aprovar' }, { tipo: 'pergunta' }, { tipo: 'outra-coisa' }, { tipo: 'pr-pronta' }, null]; // PR pronta sem comentário: só o sino mostra
  assert.deepEqual(esperandoPorAgente({ agentes, pendentes, cards, agora: 1000 }), { zap: 2, revy: 1, dev: 2 });
  assert.deepEqual(esperandoPorAgente({ agentes: [ag('revy')], pendentes: null, cards: [{ tipo: 'aprovar' }], agora: 1000 }), {});
});

test('trabalhandoPorAgente: os turnos em curso, pelo agente de cada um (sem agente é a Revy)', () => {
  assert.deepEqual([...trabalhandoPorAgente([{ conversa: 'a' }, { conversa: 'b', agente: 'dev' }, null])].sort(), ['dev', 'revy']);
  assert.deepEqual([...trabalhandoPorAgente(undefined)], []);
});
