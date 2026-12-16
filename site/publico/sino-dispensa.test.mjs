import test from 'node:test';
import assert from 'node:assert/strict';
import { itemDoPedido, itemDoAvisoDeProspeccao, itemDosEnvios, itemDaPendenciaDeProspeccao, itemDoAviso, itemDaProposta, itemDaColheita } from './sino-itens.mjs';
import { dispensado, versaoDe } from './sino-dispensa.mjs';

const agora = Date.UTC(2026, 11, 16, 15);
const ctx = { agentes: {}, agora };
const marca = (m) => new Map([[m.chave, versaoDe(m)]]);

test('a proposta antiga de texto (sem rodada) dispensada fica fora; a nova do mesmo alvo, com outro id e data, volta', () => {
  const velha = itemDaPendenciaDeProspeccao({ id: 3, agente: 'vendas', tipo: 'texto', rodada: null, criada: '2026-12-01T10:00:00.000Z', texto: { chave: 'abertura' } }, ctx);
  const d = marca(velha);
  assert.equal(dispensado(velha, d), true);
  assert.equal(dispensado(itemDaPendenciaDeProspeccao({ id: 9, agente: 'vendas', tipo: 'texto', criada: '2026-12-16T10:00:00.000Z', texto: { chave: 'abertura' } }, ctx), d), false);
  // Mesmo id com outra data (não acontece hoje, mas a marca não pode valer para outra coisa).
  assert.equal(dispensado(itemDaPendenciaDeProspeccao({ id: 3, agente: 'vendas', tipo: 'texto', criada: '2026-12-02T10:00:00.000Z', texto: { chave: 'abertura' } }, ctx), d), false);
});

test('review nova da mesma PR é outro pedido (id e criado novos): volta ao sino', () => {
  const pedido = (id, criado) => itemDoPedido({ id, tipo: 'review', agente: 'desenvolvedor', titulo: 'Enviar o review da #12', onde: 'GitHub', criado, expira: criado + 864e5, review: { numero: 12 } }, ctx);
  const d = marca(pedido('a1', agora - 1000));
  assert.equal(dispensado(pedido('a1', agora - 1000), d), true);
  assert.equal(dispensado(pedido('b2', agora), d), false);
});

test('aviso do lead volta com atividade nova; envios voltam com mensagem nova; aviso de rotina e proposta da fila ficam fora', () => {
  const aviso = (atualizado) => itemDoAvisoDeProspeccao({ id: 4, agente: 'vendas', tipo: 'respondeu', texto: 'Loja respondeu', criado: '2026-12-16T10:00:00Z', atualizado }, ctx);
  assert.equal(dispensado(aviso('2026-12-16T11:00:00Z'), marca(aviso('2026-12-16T10:00:00Z'))), false);
  const envio = (id) => ({ id, agente: 'vendas', tipo: 'envio', criada: '2026-12-16T10:00:00Z', envio: { tipo: 'abertura', texto: 'Oi' } });
  const um = itemDosEnvios([envio(1)], ctx), dois = itemDosEnvios([envio(2), envio(1)], ctx);
  assert.equal(dispensado(itemDosEnvios([envio(1)], ctx), marca(um)), true);
  assert.equal(dispensado(dois, marca(um)), false);
  const rotina = itemDoAviso({ id: 'k1', tipo: 'rotina', titulo: 'Resumo', texto: '42 horas', quando: agora });
  assert.equal(dispensado(rotina, marca(rotina)), true);
  const fila = itemDaProposta({ id: 'p1', pessoa: 'revy', criadaEm: '2026-10-20T22:07:00Z' }, { tipo: 'linha', resumo: { titulo: 'x' } });
  assert.equal(dispensado(fila, marca(fila)), true);
  assert.equal(dispensado(itemDaColheita('2 propostas'), marca(itemDaColheita('1 proposta'))), false);
});

test('versão é sempre texto de uma linha, nunca vazio', () => {
  assert.equal(versaoDe({ tipo: 'fila', criado: 0 }), '0');
  assert.equal(versaoDe({ pendencia: { criada: undefined } }), '0');
  assert.equal(versaoDe({ pedido: { criado: 'a\nb' } }), 'ab');
  assert.ok(versaoDe({ tipo: 'outro', titulo: 'x'.repeat(500) }).length < 20);
});
