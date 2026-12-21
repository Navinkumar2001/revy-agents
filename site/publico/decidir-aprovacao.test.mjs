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

// Deploy no meio: o csrf guardado na página morreu. O POST pega o novo e manda de novo uma vez; o segundo 403 volta como erro.
test('decidirPedido: 403 de csrf renova o csrf e manda de novo, uma vez só', async (t) => {
  const { decidirPedido } = await import('./decidir-aprovacao.mjs');
  const original = globalThis.fetch; t.after(() => { globalThis.fetch = original; });
  const vistos = [], pedidosDeCsrf = [];
  const resposta = (status, corpo) => new Response(JSON.stringify(corpo), { status, headers: { 'content-type': 'application/json' } });
  let valido = 'novo';
  globalThis.fetch = async (url, o) => { vistos.push({ url, csrf: o.headers['X-Painel-CSRF'], corpo: JSON.parse(o.body) }); return o.headers['X-Painel-CSRF'] === valido ? resposta(200, { aprovacao: { estado: 'aceito' } }) : resposta(403, { erro: 'Reabra a página para continuar.', codigo: 'csrf' }); };
  const pegarCsrf = async (o) => { pedidosDeCsrf.push(o?.renovar === true); return o?.renovar ? 'novo' : 'velho'; };
  const a = { id: '0123456789abcdef', caminho: 'telegram' };
  assert.deepEqual(await decidirPedido(a, 'aceitar', pegarCsrf), { ok: true, erro: undefined });
  assert.deepEqual(vistos.map((v) => v.csrf), ['velho', 'novo']);
  assert.deepEqual(pedidosDeCsrf, [false, true]);
  assert.deepEqual(vistos[1].corpo, { id: '0123456789abcdef', decisao: 'aceitar' });
  // csrf novo também recusado: não fica em laço
  vistos.length = 0; valido = 'outro';
  assert.deepEqual(await decidirPedido(a, 'recusar', pegarCsrf), { ok: false, erro: 'Reabra a página para continuar.' });
  assert.equal(vistos.length, 2);
  // outro 403 (não é csrf) não repete
  vistos.length = 0;
  globalThis.fetch = async (url, o) => { vistos.push(o); return resposta(403, { erro: 'Só o dono.' }); };
  assert.deepEqual(await decidirPedido(a, 'aceitar', pegarCsrf), { ok: false, erro: 'Só o dono.' });
  assert.equal(vistos.length, 1);
});
