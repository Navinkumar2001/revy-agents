import test from 'node:test';
import assert from 'node:assert/strict';
import { tituloDoPedido, quemDecide } from './decidir-aprovacao.mjs';

test('pedido de colaborador: a pessoa e quem decide aparecem pelo nome; sem nome, o id com maiúscula', () => {
  assert.equal(tituloDoPedido({ aprovador: 'dono-1', pessoa: 'ana', pessoaNome: 'Ana Lima', titulo: 'Enviar?' }, 'Finanças'), 'Ana Lima pediu pelo Finanças: Enviar?');
  assert.equal(tituloDoPedido({ aprovador: 'dono-1', pessoa: 'ana', titulo: 'Enviar?' }, 'Finanças'), 'Ana pediu pelo Finanças: Enviar?');
  assert.equal(quemDecide({ aprovador: 'dono-1', aprovadorNome: 'Marta' }), 'Marta');
  assert.equal(quemDecide({ aprovador: 'marta' }), 'Marta');
});
