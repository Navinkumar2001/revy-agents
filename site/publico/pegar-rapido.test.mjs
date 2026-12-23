import test from 'node:test';
import assert from 'node:assert/strict';

// pegar-rapido.mjs roda no navegador: aqui ganha location, document.cookie, Cache Storage e fetch de mentira.
// Cada teste importa uma cópia nova do módulo (ele lembra o cache aberto e o último csrf).
let copia = 0;
const novoModulo = () => import(`./pegar-rapido.mjs?copia=${++copia}`);
function cachesFalsos() {
  const todos = new Map();
  const abrir = (nome) => {
    if (!todos.has(nome)) todos.set(nome, new Map());
    const m = todos.get(nome);
    return { match: async (k) => m.get(k)?.clone(), put: async (k, r) => { m.set(k, r); }, delete: async (k) => m.delete(k) };
  };
  return { todos, open: async (n) => abrir(n), keys: async () => [...todos.keys()], delete: async (n) => todos.delete(n) };
}
// Servidor de mentira: `respostas[url]` = { status, corpo }; `atraso` segura a resposta até `soltar()`.
function rede(respostas) {
  const pedidos = [];
  let soltar = () => {}, segurar = null;
  const f = async (url, opcoes = {}) => {
    pedidos.push([url, opcoes.method ?? 'GET']);
    if (segurar) await segurar;
    const { status = 200, corpo } = typeof respostas[url] === 'function' ? respostas[url]() : respostas[url];
    return new Response(JSON.stringify(corpo), { status, headers: { 'content-type': 'application/json' } });
  };
  return { f, pedidos, prender: () => { segurar = new Promise((r) => { soltar = r; }); }, soltar: () => soltar() };
}
function ambiente({ vista = 'abc', caches = cachesFalsos(), respostas }) {
  const r = rede(respostas);
  globalThis.location = { href: 'https://painel.teste/', origin: 'https://painel.teste' };
  globalThis.document = { cookie: vista ? `tema=x; painel_vista=${vista}` : 'tema=x' };
  globalThis.caches = caches;
  globalThis.fetch = r.f;
  return { caches, r };
}
const esperar = () => new Promise((r) => setTimeout(r, 10));

test('sem guardado vem da rede; com guardado abre na hora e o novo chega por aoAtualizar só se mudou', async () => {
  let n = 1;
  const { r } = ambiente({ respostas: { '/api/agentes': () => ({ corpo: { agentes: [n], csrf: 'C' } }) } });
  const { pegarRapido } = await novoModulo();
  const novos = [];
  const primeira = await pegarRapido('/api/agentes', (x) => novos.push(x));
  assert.equal(primeira.guardada, undefined);
  assert.deepEqual(await primeira.json(), { agentes: [1], csrf: 'C' }, 'a da rede vai inteira para a página');
  await esperar();
  const segunda = await pegarRapido('/api/agentes', async (x) => novos.push(await x.json()));
  assert.equal(segunda.guardada, true);
  assert.deepEqual(await segunda.json(), { agentes: [1] }, 'a guardada vem sem csrf');
  await esperar();
  assert.deepEqual(novos, [], 'rede igual ao guardado: nada a redesenhar');
  n = 2; r.prender();
  const terceira = await pegarRapido('/api/agentes', async (x) => novos.push(await x.json()));
  assert.deepEqual(await terceira.json(), { agentes: [1] }, 'abre o guardado antes de a rede responder');
  r.soltar(); await esperar();
  assert.deepEqual(novos, [{ agentes: [2], csrf: 'C' }]);
});

test('o csrf nunca vai para o cache; csrfDaRede devolve o da rede, mesmo quando a página abriu do guardado', async () => {
  let csrf = 'velho';
  const { caches, r } = ambiente({ respostas: { '/api/perfil': () => ({ corpo: { nome: 'Ana', csrf } }), '/api/agente': () => ({ corpo: { csrf: 'do-agente' } }) } });
  const m1 = await novoModulo();
  await m1.pegarRapido('/api/perfil'); await esperar();
  const guardado = await (await caches.open('painel-v1-dados-abc')).match('/api/perfil');
  assert.deepEqual(await guardado.json(), { nome: 'Ana' });
  csrf = 'novo'; // o painel reiniciou
  const m2 = await novoModulo();
  r.prender();
  const aberta = await m2.pegarRapido('/api/perfil');
  assert.equal((await aberta.json()).csrf, undefined);
  const pedido = m2.csrfDaRede();
  r.soltar();
  assert.equal(await pedido, 'novo', 'espera a leitura em andamento e usa o csrf dela');
  const m3 = await novoModulo();
  assert.equal(await m3.csrfDaRede(), 'do-agente', 'sem leitura nenhuma, lê /api/agente');
});

test('rota fora da lista vai sempre à rede e nunca é guardada', async () => {
  const { caches, r } = ambiente({ respostas: { '/api/canal-whatsapp/andamento': { corpo: { estado: 'ligando' } }, '/api/agentes/telegram/parear/qr?t=1': { corpo: {} } } });
  const { pegarRapido, LEITURAS } = await novoModulo();
  for (const nunca of ['/api/canal-whatsapp', '/api/canal-whatsapp/andamento', '/api/agente/andamento', '/api/tela/estado', '/api/whatsapp/estado', '/api/conversas', '/api/perfil/foto', '/api/agentes/andamento']) assert.equal(LEITURAS.has(nunca), false, nunca);
  for (let i = 0; i < 2; i++) assert.equal((await pegarRapido('/api/canal-whatsapp/andamento')).guardada, undefined);
  await esperar();
  assert.equal(r.pedidos.length, 2);
  assert.equal(caches.todos.size, 0, 'nem abriu o cache');
});

test('sem a marca da sessão nada é guardado e o guardado de antes sai; marca nova apaga o da outra sessão e as páginas', async () => {
  const caches = cachesFalsos();
  ambiente({ caches, vista: 'ana', respostas: { '/api/perfil': { corpo: { nome: 'Ana' } } } });
  await (await novoModulo()).pegarRapido('/api/perfil'); await esperar();
  await caches.open('painel-v1-paginas');
  await caches.open('painel-v1-arquivos');
  ambiente({ caches, vista: 'bia', respostas: { '/api/perfil': { corpo: { nome: 'Bia' } } } });
  const r = await (await novoModulo()).pegarRapido('/api/perfil');
  assert.equal(r.guardada, undefined, 'a outra pessoa não abre o guardado da Ana');
  assert.deepEqual(await r.json(), { nome: 'Bia' });
  await esperar();
  assert.deepEqual((await caches.keys()).sort(), ['painel-v1-arquivos', 'painel-v1-dados-bia']);
  ambiente({ caches, vista: null, respostas: { '/api/perfil': { corpo: { nome: 'Bia' } } } });
  assert.equal((await (await novoModulo()).pegarRapido('/api/perfil')).guardada, undefined);
  await esperar();
  assert.deepEqual(await caches.keys(), ['painel-v1-arquivos'], 'sem sessão, nada de dado guardado');
});

test('403 e 404 também ficam guardados com o status; 5xx avisa a página e não mexe no guardado; 401 apaga tudo', async () => {
  let status = 200;
  const { caches } = ambiente({ respostas: { '/api/estado': () => ({ status, corpo: { ok: status } }), '/api/perfil': { corpo: { nome: 'Ana' } } } });
  const { pegarRapido } = await novoModulo();
  await pegarRapido('/api/estado'); await pegarRapido('/api/perfil'); await esperar();
  status = 500;
  const vistos = [];
  assert.equal((await pegarRapido('/api/estado', (r) => vistos.push(r.status))).guardada, true);
  await esperar();
  assert.deepEqual(vistos, [500], 'a página fica sabendo do erro');
  const dados = await caches.open('painel-v1-dados-abc');
  assert.equal((await dados.match('/api/estado')).status, 200, 'o 5xx não apaga o guardado');
  status = 404; // módulo desligado: a próxima visita já abre sabendo
  await pegarRapido('/api/estado', () => {}); await esperar();
  const desligado = await pegarRapido('/api/estado', (r) => vistos.push(r.status));
  assert.equal(desligado.guardada, true); assert.equal(desligado.status, 404);
  await esperar();
  assert.deepEqual(vistos, [500], 'o 404 da rede igual ao guardado não redesenha');
  assert.ok(await dados.match('/api/perfil'), 'a outra rota fica');
  await caches.open('painel-v1-paginas');
  status = 401;
  await pegarRapido('/api/perfil', () => {}); // ainda guardada: abre e a rede (200) confere
  const { pegarRapido: outro } = await novoModulo();
  globalThis.fetch = async () => new Response('{"erro":"Sessão encerrada."}', { status: 401 });
  await outro('/api/perfil', () => {}); await esperar();
  assert.deepEqual(await caches.keys(), [], 'sessão acabou: nada fica');
});

test('semCsrf: tira o csrf do topo e recusa o que não é JSON', async () => {
  const { semCsrf } = await novoModulo();
  assert.equal(semCsrf('{"a":1,"csrf":"x","b":{"csrf":"fica"}}'), '{"a":1,"b":{"csrf":"fica"}}');
  assert.equal(semCsrf('<html>'), null);
  assert.equal(semCsrf('[1,2]'), '[1,2]');
});

test('na abertura, duas telas que leem a mesma rota dividem um pedido; depois do primeiro toque cada uma pede a sua', async () => {
  const { r } = ambiente({ respostas: { '/api/perfil': { corpo: { nome: 'Ana', csrf: 'C' } } } });
  const ouvintes = {};
  globalThis.addEventListener = (e, f) => { ouvintes[e] = f; };
  try {
    const { pegarRapido, csrfDaRede } = await novoModulo();
    const [a, b] = await Promise.all([pegarRapido('/api/perfil'), pegarRapido('/api/perfil')]);
    assert.deepEqual([await a.json(), await b.json()], [{ nome: 'Ana', csrf: 'C' }, { nome: 'Ana', csrf: 'C' }]);
    assert.equal(r.pedidos.length, 1);
    assert.equal(await csrfDaRede(), 'C');
    await esperar();
    for (const [, , c] of [...globalThis.caches.todos].flatMap(([n, m]) => [...m].map(([k, v]) => [n, k, v]))) assert.ok(!(await c.clone().text()).includes('csrf'));
    ouvintes.pointerdown();
    await pegarRapido('/api/perfil'); await esperar();
    assert.equal(r.pedidos.length, 2, 'depois do toque, a leitura é nova');
  } finally { delete globalThis.addEventListener; }
});
