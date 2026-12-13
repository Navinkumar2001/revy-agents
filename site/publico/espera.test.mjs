// acaoComEtapas: o que a região de status mostra enquanto criar, salvar ou apagar roda, lendo a rota de andamento.
import test from 'node:test';
import assert from 'node:assert/strict';
import { acaoComEtapas } from './espera.mjs';

const regiao = () => ({ innerHTML: '', replaceChildren() { this.innerHTML = ''; } });
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
// A rota de andamento devolve `etapa.atual`; guarda os pedidos lidos.
function andamento(t) {
  const etapa = { atual: null, lidos: [] };
  const antes = globalThis.fetch;
  globalThis.fetch = async (url) => { etapa.lidos.push(url); return { json: async () => ({ etapa: etapa.atual }) }; };
  t.after(() => { globalThis.fetch = antes; });
  return etapa;
}

test('mostra o anel e a primeira etapa na hora, troca pelo texto do servidor e esvazia no fim', async (t) => {
  const etapa = andamento(t), r = regiao();
  let soltar, pedido;
  const feito = acaoComEtapas(r, (p) => { pedido = p; return new Promise((ok) => { soltar = ok; }); }, { primeira: 'Guardando o agente…' });
  assert.match(r.innerHTML, /class="anel"/);
  assert.match(r.innerHTML, /Guardando o agente…/);
  assert.match(pedido, /^[A-Za-z0-9-]{8,64}$/);
  etapa.atual = { chave: 'validar', texto: 'Validando com o gateway…' };
  await pausa(650);
  assert.match(r.innerHTML, /Validando com o gateway…/);
  assert.match(r.innerHTML, /O gateway confere a config inteira antes de ligar o agente\./);
  assert.ok(etapa.lidos.every((u) => u === `/api/agentes/andamento?pedido=${pedido}`));
  soltar({ id: 'vendas' });
  assert.deepEqual(await feito, { id: 'vendas' });
  assert.equal(r.innerHTML, '');
  const lidas = etapa.lidos.length; await pausa(650);
  assert.equal(etapa.lidos.length, lidas, 'parou de ler depois do fim');
});

test('erro do envio: a região esvazia e o erro chega a quem chamou', async (t) => {
  andamento(t); const r = regiao();
  await assert.rejects(acaoComEtapas(r, async () => { throw new Error('O gateway recusou o agente novo; nada foi salvo.'); }, { primeira: 'Guardando o agente…' }), /recusou/);
  assert.equal(r.innerHTML, '');
});

test('leitura do andamento falhando não para a ação: o último texto fica', async (t) => {
  const antes = globalThis.fetch; globalThis.fetch = async () => { throw new Error('rede'); }; t.after(() => { globalThis.fetch = antes; });
  const r = regiao(); let soltar;
  const feito = acaoComEtapas(r, () => new Promise((ok) => { soltar = ok; }), { primeira: 'Apagando o agente…' });
  await pausa(650);
  assert.match(r.innerHTML, /Apagando o agente…/);
  soltar('ok'); assert.equal(await feito, 'ok');
});

test('sem anel: só o texto (o Novo agente põe o anel em volta do retrato)', async (t) => {
  andamento(t); const r = regiao(); let soltar;
  const feito = acaoComEtapas(r, () => new Promise((ok) => { soltar = ok; }), { primeira: 'Guardando o agente…', anel: false });
  assert.doesNotMatch(r.innerHTML, /class="anel"/);
  assert.match(r.innerHTML, /Guardando o agente…/);
  soltar(); await feito;
});

test('manter: certo, o anel fica até a página trocar; errado, sai como sempre', async (t) => {
  andamento(t); const r = regiao();
  await acaoComEtapas(r, async () => 'ok', { primeira: 'Apagando o agente…', manter: true });
  assert.match(r.innerHTML, /class="anel"/);
  await assert.rejects(acaoComEtapas(r, async () => { throw new Error('não'); }, { primeira: 'Apagando o agente…', manter: true }));
  assert.equal(r.innerHTML, '');
});
