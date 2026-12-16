import test from 'node:test';
import assert from 'node:assert/strict';
import { prazoDoPedido, rotulosDoPedido } from './pedido-rotulos.mjs';

test('rotulosDoPedido: pedido de review pede Enviar e Descartar; os outros seguem Aceitar e Recusar', () => {
  assert.deepEqual(rotulosDoPedido({ tipo: 'review' }), { sim: 'Enviar', nao: 'Descartar' });
  assert.deepEqual(rotulosDoPedido({ tipo: 'atrasados' }), { sim: 'Aceitar', nao: 'Recusar' });
  assert.deepEqual(rotulosDoPedido({ tipo: null }), { sim: 'Aceitar', nao: 'Recusar' });
  assert.deepEqual(rotulosDoPedido({}), { sim: 'Aceitar', nao: 'Recusar' });
  assert.deepEqual(rotulosDoPedido(), { sim: 'Aceitar', nao: 'Recusar' });
});

test('prazoDoPedido: acima de 48 h em dias, acima de 90 min em horas, o resto em minutos', () => {
  const agora = Date.UTC(2026, 11, 15, 12, 0);
  assert.equal(prazoDoPedido(agora + 6 * 864e5 + 1, agora), 'expira em 6 dias');
  assert.equal(prazoDoPedido(agora + 7 * 864e5, agora), 'expira em 7 dias');
  assert.equal(prazoDoPedido(agora + 2 * 864e5 + 60000, agora), 'expira em 2 dias');
  assert.equal(prazoDoPedido(agora + 48 * 3600e3, agora), 'expira em 48 h');
  assert.equal(prazoDoPedido(agora + 91 * 60e3, agora), 'expira em 2 h');
  assert.equal(prazoDoPedido(agora + 90 * 60e3, agora), 'expira em 90 min');
  assert.equal(prazoDoPedido(agora + 59e3, agora), 'expira em 1 min');
  assert.equal(prazoDoPedido(agora - 1, agora), 'expira em 0 min');
});
