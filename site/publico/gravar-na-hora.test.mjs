import test from 'node:test';
import assert from 'node:assert/strict';
import { criarGravador } from './gravar-na-hora.mjs';

// Um servidor de mentira que responde quando o teste manda, na ordem que o teste quiser.
function mesa() {
  const pedidos = [], avisos = [], servidor = {};
  const g = criarGravador({
    enviar: (chave, valor) => new Promise((ok, ruim) => pedidos.push({ chave, valor, ok: () => { servidor[chave] = valor; ok(); }, recusar: (m) => ruim(new Error(m)) })),
    aoGravar: (c) => avisos.push(`gravou ${c}`), aoFalhar: (e, c) => avisos.push(`falhou ${c}: ${e.message}`),
  });
  return { g, pedidos, avisos, servidor, ate: async (n) => { for (let i = 0; i < 20 && pedidos.length < n; i++) await null; assert.equal(pedidos.length, n); }, respiro: () => new Promise((r) => setImmediate(r)) };
}

test('três cliques seguidos na mesma chave: um pedido por vez, e o servidor termina com o último', async () => {
  const { g, pedidos, avisos, servidor, ate, respiro } = mesa();
  g.receber('conta:a', false);
  g.mudar('conta:a', true); g.mudar('conta:a', false); g.mudar('conta:a', true);
  assert.equal(g.valor('conta:a'), true, 'a tela muda no clique');
  await ate(1); pedidos[0].ok(); await respiro();
  assert.deepEqual(pedidos.map((p) => p.valor), [true], 'o valor já é o pedido: não repete');
  g.mudar('conta:a', false); g.mudar('conta:a', true); g.mudar('conta:a', false);
  await ate(2); pedidos[1].ok(); await respiro();
  assert.equal(servidor['conta:a'], false); assert.equal(g.valor('conta:a'), false);
  assert.deepEqual(avisos, ['gravou conta:a', 'gravou conta:a']);
});

test('desligar enquanto o ligar está no caminho manda o desligar depois dele, nunca junto', async () => {
  const { g, pedidos, servidor, ate, respiro } = mesa();
  g.receber('aprende', false); g.mudar('aprende', true); await ate(1);
  g.mudar('aprende', false); await respiro();
  assert.equal(pedidos.length, 1); assert.equal(g.pendente(), true, 'o desligar ainda não saiu');
  pedidos[0].ok(); await ate(2); assert.equal(g.pendente(), false); pedidos[1].ok(); await respiro();
  assert.equal(servidor.aprende, false); assert.equal(g.gravando(), false);
});

test('a recusa volta ao que está no servidor; chaves diferentes não se esperam nem se desfazem', async () => {
  const { g, pedidos, avisos, ate, respiro } = mesa();
  g.receber('conta:a', false); g.receber('personagem', 'ideias');
  g.mudar('conta:a', true); g.mudar('personagem', 'agenda'); await ate(2);
  pedidos[1].ok(); await respiro(); pedidos[0].recusar('Não deu.'); await respiro();
  assert.equal(g.valor('conta:a'), false); assert.equal(g.valor('personagem'), 'agenda');
  assert.deepEqual(avisos, ['gravou personagem', 'falhou conta:a: Não deu.']);
});

test('se a pessoa já pediu outra coisa quando a primeira falhou, vale a nova', async () => {
  const { g, pedidos, avisos, ate, respiro } = mesa();
  g.receber('personagem', 'ideias'); g.mudar('personagem', 'agenda'); await ate(1);
  g.mudar('personagem', 'vendas'); pedidos[0].recusar('Não deu.'); await ate(2);
  assert.equal(pedidos[1].valor, 'vendas'); pedidos[1].ok(); await respiro();
  assert.equal(g.valor('personagem'), 'vendas'); assert.deepEqual(avisos, ['gravou personagem']);
});

test('leitura atrasada no meio de uma gravação não desfaz o que a pessoa pediu', async () => {
  const { g, pedidos, ate, respiro } = mesa();
  g.receber('aprende', false); g.mudar('aprende', true); await ate(1);
  g.receber('aprende', false); assert.equal(g.valor('aprende'), true);
  pedidos[0].ok(); await respiro(); assert.equal(g.valor('aprende'), true);
});
