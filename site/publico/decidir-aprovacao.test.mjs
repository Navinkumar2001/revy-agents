import test from 'node:test';
import assert from 'node:assert/strict';
import { tituloDoPedido, quemDecide } from './decidir-aprovacao.mjs';

test('pedido de colaborador: a pessoa e quem decide aparecem pelo nome; sem nome, o id com maiúscula', () => {
  assert.equal(tituloDoPedido({ aprovador: 'dono-1', pessoa: 'ana', pessoaNome: 'Ana Lima', titulo: 'Enviar?' }, 'Finanças'), 'Ana Lima pediu pelo Finanças: Enviar?');
  assert.equal(tituloDoPedido({ aprovador: 'dono-1', pessoa: 'ana', titulo: 'Enviar?' }, 'Finanças'), 'Ana pediu pelo Finanças: Enviar?');
  assert.equal(quemDecide({ aprovador: 'dono-1', aprovadorNome: 'Marta' }), 'Marta');
  assert.equal(quemDecide({ aprovador: 'marta' }), 'Marta');
});

test('linhasDoPedido: o cartão do WhatsApp leva o destinatário e a mensagem inteira; o resto segue cortado', async () => {
  const { linhasDoPedido } = await import('./decidir-aprovacao.mjs');
  const longa = 'a'.repeat(1500);
  assert.deepEqual(linhasDoPedido({ detalhes: [['Para', 'Ana (+55 11 98888-1234)'], ['Mensagem', longa]] }), [['Para', 'Ana (+55 11 98888-1234)'], ['Mensagem', longa]]);
  assert.equal(linhasDoPedido({ detalhes: [['Assunto', longa]] })[0][1].length, 200);
  assert.deepEqual(linhasDoPedido({ detalhes: [['x', 1], 'y'] }), []);
  assert.deepEqual(linhasDoPedido({}), []);
});
