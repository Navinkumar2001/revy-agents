import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

// sw-cache.js é script clássico (o sw.js o carrega por importScripts): roda num contexto com um `self` de mentira.
const ORIGEM = 'https://painel.teste';
function carregar() {
  const self = {};
  runInNewContext(readFileSync(new URL('./sw-cache.js', import.meta.url), 'utf8'), { self, URL, Response, setTimeout });
  return self.painelCache;
}
const pc = carregar();

// Cache Storage de mentira: nome -> (url -> Response).
function cachesFalsos() {
  const todos = new Map();
  const chave = (r) => (typeof r === 'string' ? r : r.url);
  const abrir = (nome) => {
    if (!todos.has(nome)) todos.set(nome, new Map());
    const m = todos.get(nome);
    return {
      match: async (r) => m.get(chave(r))?.clone(),
      put: async (r, resp) => { m.set(chave(r), resp); },
      delete: async (r) => m.delete(chave(r)),
      keys: async () => [...m.keys()].map((url) => ({ url })),
    };
  };
  return {
    todos,
    open: async (nome) => abrir(nome),
    keys: async () => [...todos.keys()],
    delete: async (nome) => todos.delete(nome),
    has: async (nome) => todos.has(nome),
    urls: (nome) => [...(todos.get(nome)?.keys() ?? [])],
  };
}
const pedido = (caminho, { mode = 'cors', method = 'GET', cache = 'default' } = {}) => ({ url: ORIGEM + caminho, mode, method, cache });
const resposta = (corpo, { status = 200, tipo = 'basic', cacheControl = 'no-store', redirected = false } = {}) => {
  const r = new Response(corpo, { status, headers: { 'cache-control': cacheControl } });
  Object.defineProperty(r, 'type', { value: tipo });
  Object.defineProperty(r, 'redirected', { value: redirected });
  return r;
};
const redirecionamento = () => { const r = new Response(null, { status: 200 }); Object.defineProperties(r, { type: { value: 'opaqueredirect' }, status: { value: 0 } }); return r; };
// Roda `responder` e espera também o que ele deixou para depois (o waitUntil).
async function responder(p, caches, fetch) {
  const depois = [];
  const r = await pc.responder(p, { caches, fetch, origem: ORIGEM, depois: (x) => depois.push(x) });
  await Promise.all(depois);
  return r;
}

test('a lista de páginas do service worker é a do servidor', async () => {
  const { PAGINAS } = await import('../servidor/server.mjs');
  assert.deepEqual([...pc.PAGINAS].sort(), Object.keys(PAGINAS).sort());
});

test('só página do painel, arquivo com ?v= e entrar/sair passam pelo service worker; API, POST e outro site não', () => {
  const t = (c, o) => pc.tipo(pedido(c, o), ORIGEM);
  assert.equal(t('/', { mode: 'navigate' }), 'pagina');
  assert.equal(t('/agente?id=revy', { mode: 'navigate' }), 'pagina');
  assert.equal(t('/card/1/prints', { mode: 'navigate' }), null);
  assert.equal(t('/canal-whatsapp', { mode: 'navigate' }), null);
  assert.equal(t('/entrar', { mode: 'navigate' }), 'saida');
  assert.equal(t('/sair', { mode: 'navigate', method: 'POST' }), 'saida');
  assert.equal(t('/entrar', { mode: 'navigate', method: 'POST' }), 'saida');
  assert.equal(t('/'), null, 'fetch da página (não navegação) passa direto');
  assert.equal(t('/equipe.js?v=0123456789ab'), 'arquivo');
  assert.equal(t('/personagens/revy.png'), null, 'imagem sem ?v= fica com o cache do navegador');
  assert.equal(t('/api/agentes'), null);
  assert.equal(t('/api/canal-whatsapp/qr?v=1'), null);
  assert.equal(t('/api/perfil/foto?pessoa=a&v=0123456789ab'), null);
  assert.equal(t('/sw-cache.js?v=0123456789ab'), 'arquivo');
  assert.equal(t('/equipe.js?v=0123456789ab', { method: 'POST' }), null);
  assert.equal(pc.tipo({ url: 'https://outro.site/x.js?v=0123456789ab', mode: 'cors', method: 'GET' }, ORIGEM), null);
});

test('página: a primeira vem da rede e fica guardada; a segunda abre do guardado e a nova entra por trás', async () => {
  const caches = cachesFalsos();
  let versao = 1;
  const fetch = async () => resposta(`<p>versão ${versao}</p>`);
  const p = pedido('/', { mode: 'navigate' });
  assert.equal(await (await responder(p, caches, fetch)).text(), '<p>versão 1</p>');
  assert.deepEqual(caches.urls(pc.PAGINAS_CACHE), [ORIGEM + '/']);
  versao = 2;
  assert.equal(await (await responder(p, caches, fetch)).text(), '<p>versão 1</p>', 'abre o guardado');
  assert.equal(await (await responder(p, caches, fetch)).text(), '<p>versão 2</p>', 'o novo chegou por trás');
  // Sem rede, o guardado abre.
  assert.equal(await (await responder(p, caches, async () => { throw new TypeError('sem rede'); })).text(), '<p>versão 2</p>');
});

test('página: recarregar traz a de agora, não a guardada; sem rede, abre a guardada', async () => {
  const caches = cachesFalsos();
  let versao = 1;
  const fetch = async () => resposta(`<p>versão ${versao}</p>`);
  await responder(pedido('/conversa', { mode: 'navigate' }), caches, fetch);
  versao = 2;
  for (const cache of ['no-cache', 'reload']) assert.equal(await (await responder(pedido('/conversa', { mode: 'navigate', cache }), caches, fetch)).text(), '<p>versão 2</p>');
  assert.equal(await (await responder(pedido('/conversa', { mode: 'navigate', cache: 'no-cache' }), caches, async () => { throw new TypeError('sem rede'); })).text(), '<p>versão 2</p>');
});

test('página: 302 (sessão acabou), 401 e 403 nunca ficam guardados e apagam páginas e dados; os arquivos ficam', async () => {
  const casos = [[redirecionamento, true], [() => resposta('x', { status: 401 }), true], [() => resposta('x', { status: 403 }), true], [() => resposta('x', { status: 500 }), false], [() => resposta('x', { redirected: true }), false]];
  for (const [ruim, apaga] of casos) {
    const caches = cachesFalsos();
    await (await caches.open(`${pc.DADOS}abc`)).put('/api/agentes', new Response('{}'));
    await (await caches.open(pc.ARQUIVOS)).put(ORIGEM + '/a.js?v=0123456789ab', new Response('a'));
    await (await caches.open(pc.PAGINAS_CACHE)).put(ORIGEM + '/memoria', new Response('velha'));
    await responder(pedido('/conexoes', { mode: 'navigate' }), caches, async () => ruim());
    assert.equal(caches.urls(pc.PAGINAS_CACHE).includes(ORIGEM + '/conexoes'), false, 'não guardou');
    if (!apaga) { assert.equal(await caches.has(`${pc.DADOS}abc`), true, 'erro do servidor ou 200 redirecionado: só não guarda'); continue; }
    assert.equal(await caches.has(`${pc.DADOS}abc`), false, 'dados apagados');
    assert.equal(caches.urls(pc.PAGINAS_CACHE).length, 0, 'páginas apagadas');
    assert.equal(caches.urls(pc.ARQUIVOS).length, 1, 'arquivos ficam');
  }
});

test('arquivo com ?v=: guardado para sempre se o servidor mandou guardar; versão velha não entra; até três versões por arquivo', async () => {
  const caches = cachesFalsos();
  let chamadas = 0;
  const atual = async () => { chamadas++; return resposta('novo', { cacheControl: 'private, max-age=31536000, immutable' }); };
  const a1 = pedido('/a.js?v=111111111111'), a2 = pedido('/a.js?v=222222222222');
  assert.equal(await (await responder(a1, caches, atual)).text(), 'novo');
  assert.equal(await (await responder(a1, caches, atual)).text(), 'novo');
  assert.equal(chamadas, 1, 'a segunda vem do guardado');
  await responder(a2, caches, atual);
  await responder(pedido('/a.js?v=333333333330'), caches, atual);
  assert.equal(caches.urls(pc.ARQUIVOS).length, 3, 'a página guardada de antes do deploy ainda abre o módulo dela');
  await responder(pedido('/a.js?v=444444444440'), caches, atual);
  assert.deepEqual(caches.urls(pc.ARQUIVOS), ['/a.js?v=222222222222', '/a.js?v=333333333330', '/a.js?v=444444444440'].map((e) => ORIGEM + e), 'a mais velha saiu');
  // Versão que não é a atual sai no-store do servidor: não fica.
  await responder(pedido('/b.js?v=333333333333'), caches, async () => resposta('b'));
  assert.equal(caches.urls(pc.ARQUIVOS).includes(ORIGEM + '/b.js?v=333333333333'), false);
  await responder(pedido('/c.js?v=444444444444'), caches, async () => resposta('c', { status: 404, cacheControl: 'immutable' }));
  assert.equal(caches.urls(pc.ARQUIVOS).includes(ORIGEM + '/c.js?v=444444444444'), false);
});

test('entrar e sair apagam páginas e dados antes de o pedido seguir', async () => {
  for (const [caminho, method] of [['/entrar', 'GET'], ['/sair', 'POST'], ['/entrar', 'POST']]) {
    const caches = cachesFalsos();
    await (await caches.open(`${pc.DADOS}abc`)).put('/api/perfil', new Response('{}'));
    await (await caches.open(pc.PAGINAS_CACHE)).put(ORIGEM + '/', new Response('pagina'));
    let vazioNaHora = null;
    await responder(pedido(caminho, { mode: 'navigate', method }), caches, async () => {
      vazioNaHora = !(await caches.has(`${pc.DADOS}abc`)) && !(await caches.has(pc.PAGINAS_CACHE));
      return resposta('');
    });
    assert.equal(vazioNaHora, true, `${method} ${caminho}`);
  }
});

test('API e POST seguem para a rede sem o service worker responder', async () => {
  const caches = cachesFalsos();
  assert.equal(pc.responder(pedido('/api/agentes'), { caches, fetch: async () => { throw new Error('não devia'); }, origem: ORIGEM }), null);
  assert.equal(pc.responder(pedido('/api/x', { method: 'POST' }), { caches, fetch: async () => { throw new Error('não devia'); }, origem: ORIGEM }), null);
});

test('activate apaga os caches de outra versão e deixa os desta', async () => {
  const caches = cachesFalsos();
  for (const n of ['painel-v0-paginas', 'painel-v0-dados-x', `${pc.VERSAO}-arquivos`, `${pc.DADOS}y`, 'outro-site']) await caches.open(n);
  await pc.ativar(caches);
  assert.deepEqual((await caches.keys()).sort(), [`${pc.VERSAO}-arquivos`, `${pc.DADOS}y`, 'outro-site'].sort());
});

// 21 dez 2026: a Conversa guardada de antes de alguns deploys citava um conversa.js que já tinha saído do guardado; o
// servidor mandava o de agora, que importa o trilho.js de agora, e a página rodava dois trilho.js (a lista sumia da barra).
test('página guardada cujo script com ?v= já saiu do guardado: abre a da rede; sem rede, a guardada', async () => {
  const caches = cachesFalsos();
  const html = (v) => `<script src="/tema.js?v=aaaaaaaaaaaa"></script><script type="module" src="/conversa.js?v=${v}"></script><link rel="stylesheet" href="/x.css?v=cccccccccccc">`;
  await (await caches.open(pc.PAGINAS_CACHE)).put(ORIGEM + '/conversa?agente=revy', resposta(html('111111111111')));
  const arquivos = await caches.open(pc.ARQUIVOS);
  await arquivos.put(ORIGEM + '/tema.js?v=aaaaaaaaaaaa', new Response('t'));
  await arquivos.put(ORIGEM + '/conversa.js?v=111111111111', new Response('c'));
  const p = pedido('/conversa?agente=revy', { mode: 'navigate' });
  const rede = async () => resposta(html('222222222222'));
  assert.match(await (await responder(p, caches, rede)).text(), /conversa\.js\?v=111111111111/, 'com os scripts guardados (o CSS não conta), abre a guardada');
  // Um deploy tirou o conversa.js daquela versão do guardado (ficam três por arquivo).
  await (await caches.open(pc.PAGINAS_CACHE)).put(ORIGEM + '/conversa?agente=revy', resposta(html('111111111111')));
  await arquivos.delete(ORIGEM + '/conversa.js?v=111111111111');
  assert.match(await (await responder(p, caches, rede)).text(), /conversa\.js\?v=222222222222/, 'abre a da rede');
  await (await caches.open(pc.PAGINAS_CACHE)).put(ORIGEM + '/conversa?agente=revy', resposta(html('111111111111')));
  assert.match(await (await responder(p, caches, async () => { throw new TypeError('sem rede'); })).text(), /conversa\.js\?v=111111111111/, 'sem rede, a guardada');
});

// Os módulos importados vêm no HTML como <link rel="modulepreload">: um deles fora do guardado também mistura versões.
test('página guardada com um módulo adiantado que já saiu do guardado: abre a da rede', async () => {
  const caches = cachesFalsos();
  const html = (v) => `<link rel="preload" as="fetch" href="/api/agentes" crossorigin="anonymous"><link rel="modulepreload" href="/idioma.mjs?v=${v}"><script type="module" src="/quadro.js?v=aaaaaaaaaaaa"></script>`;
  const guardar = async () => (await caches.open(pc.PAGINAS_CACHE)).put(ORIGEM + '/quadro', resposta(html('111111111111')));
  const arquivos = await caches.open(pc.ARQUIVOS), p = pedido('/quadro', { mode: 'navigate' }), rede = async () => resposta(html('222222222222'));
  await arquivos.put(ORIGEM + '/quadro.js?v=aaaaaaaaaaaa', new Response('q'));
  await arquivos.put(ORIGEM + '/idioma.mjs?v=111111111111', new Response('i'));
  await guardar();
  assert.match(await (await responder(p, caches, rede)).text(), /idioma\.mjs\?v=111111111111/);
  await guardar(); await arquivos.delete(ORIGEM + '/idioma.mjs?v=111111111111');
  assert.match(await (await responder(p, caches, rede)).text(), /idioma\.mjs\?v=222222222222/);
});

// A barra diz a versão do painel (data-versao). Guardada de antes de um deploy, a página abria e recarregava em seguida.
const comVersao = (v) => `<span data-versao="${v}"></span><script type="module" src="/tela.js?v=${v}"></script>`;
const V1 = '111111111111', V2 = '222222222222';
const avisar = (caches, dados, { fetch, agora } = {}) => pc.receber(dados, { caches, fetch, origem: ORIGEM, agora });
async function navegar(caches, fetch, { agora = () => 0, esperar = () => {} } = {}) {
  const depois = [];
  const r = await pc.responder(pedido('/mapa', { mode: 'navigate' }), { caches, fetch, origem: ORIGEM, agora, esperar, depois: (x) => depois.push(x) });
  const texto = await r.text();
  await Promise.all(depois);
  return texto;
}
async function comGuardada() {
  const caches = cachesFalsos();
  await (await caches.open(pc.PAGINAS_CACHE)).put(ORIGEM + '/mapa', resposta(comVersao(V1)));
  await (await caches.open(pc.ARQUIVOS)).put(`${ORIGEM}/tela.js?v=${V1}`, new Response('t'));
  return caches;
}

test('página com versão: abre do guardado só enquanto o servidor confirmou essa versão há pouco', async () => {
  const rede = async () => resposta(comVersao(V2));
  let caches = await comGuardada();
  await avisar(caches, { tipo: 'painel-versao', versao: V1 }, { agora: () => 0 });
  // A rede demora, como de longe: quem responde é o guardado.
  const demorada = () => new Promise((ok) => setTimeout(() => ok(resposta(comVersao(V2))), 20));
  assert.equal(await navegar(caches, demorada, { agora: () => pc.VALE_MS - 1 }), comVersao(V1), 'confirmada: abre na hora');

  caches = await comGuardada();
  await avisar(caches, { tipo: 'painel-versao', versao: V2 }, { agora: () => 0 });
  assert.equal(await navegar(caches, rede), comVersao(V2), 'deploy: vale a rede');

  caches = await comGuardada();
  assert.equal(await navegar(caches, rede), comVersao(V2), 'nunca confirmada: vale a rede');

  caches = await comGuardada();
  await avisar(caches, { tipo: 'painel-versao', versao: V1 }, { agora: () => 0 });
  assert.equal(await navegar(caches, rede, { agora: () => pc.VALE_MS }), comVersao(V2), 'confirmação vencida: vale a rede');
});

test('página com versão velha: sem rede, com erro do servidor ou com a rede parada, abre a guardada', async () => {
  for (const ruim of [async () => { throw new TypeError('sem rede'); }, async () => resposta('502', { status: 502 })]) {
    assert.equal(await navegar(await comGuardada(), ruim), comVersao(V1));
  }
  let soltar;
  const parada = () => new Promise((ok) => { soltar = ok; });
  const caches = await comGuardada(), depois = [];
  const r = await pc.responder(pedido('/mapa', { mode: 'navigate' }), { caches, fetch: parada, origem: ORIGEM, depois: (x) => depois.push(x), esperar: (f) => f() });
  assert.equal(await r.text(), comVersao(V1));
  soltar(resposta(comVersao(V2))); await Promise.all(depois);
});

test('aviso de versão nova com as telas da barra: busca por trás os arquivos e depois a página, e tira a velha que ninguém pediu', async () => {
  const caches = await comGuardada();
  await (await caches.open(pc.PAGINAS_CACHE)).put(ORIGEM + '/memoria', resposta(comVersao(V1)));
  const pedidos = [];
  const fetch = async (url) => {
    pedidos.push(url.slice(ORIGEM.length));
    if (url.includes('.js')) return resposta('t', { cacheControl: 'private, max-age=31536000, immutable' });
    return resposta(comVersao(V2));
  };
  await avisar(caches, { tipo: 'painel-versao', versao: V2, paginas: ['/mapa', '/rotinas', 'https://outro.site/mapa', '/sair'] }, { fetch });
  assert.deepEqual(pedidos, ['/mapa', `/tela.js?v=${V2}`, '/rotinas']);
  assert.deepEqual(caches.urls(pc.PAGINAS_CACHE).sort(), [ORIGEM + '/mapa', ORIGEM + '/rotinas']);
  // Aberta de novo sem rede nenhuma: já é a nova.
  assert.equal(await navegar(caches, async () => { throw new TypeError('sem rede'); }), comVersao(V2));
  pedidos.length = 0;
  await avisar(caches, { tipo: 'painel-versao', versao: V2, paginas: ['/mapa', '/rotinas'] }, { fetch });
  assert.deepEqual(pedidos, [], 'o que já é de agora não é pedido de novo');
});

test('buscar por trás com a sessão encerrada não guarda nada; aviso torto é ignorado', async () => {
  const caches = cachesFalsos();
  await avisar(caches, { tipo: 'painel-versao', versao: V2, paginas: ['/mapa'] }, { fetch: async () => resposta('entrar', { redirected: true }) });
  assert.deepEqual(caches.urls(pc.PAGINAS_CACHE), []);
  for (const torto of [null, { tipo: 'outro' }, { tipo: 'painel-versao', versao: '../x' }]) await avisar(cachesFalsos(), torto);
});

// O sw.js inteiro, com o navegador de mentira. Devolve os ouvintes dele.
function subirSw(doNavegador) {
  const ouvintes = {};
  const self = { location: { origin: ORIGEM }, addEventListener: (nome, f) => { ouvintes[nome] = f; }, ...doNavegador };
  const contexto = { self, URL, Response, setTimeout, caches: cachesFalsos(), fetch: async () => resposta('ok') };
  contexto.importScripts = () => { self.painelCache = pc; };
  runInNewContext(readFileSync(new URL('./sw.js', import.meta.url), 'utf8'), contexto);
  return ouvintes;
}

test('sair tira a inscrição do push deste navegador; navegar e entrar não mexem nela', async () => {
  const esperas = []; let tirou = 0;
  const ouvintes = subirSw({ registration: { pushManager: { getSubscription: async () => ({ unsubscribe: async () => { tirou++; return true; } }) } } });
  const ir = async (caminho, method) => { ouvintes.fetch({ request: pedido(caminho, { mode: 'navigate', method }), waitUntil: (x) => esperas.push(x), respondWith: (x) => esperas.push(x) }); await Promise.all(esperas); };
  await ir('/mapa', 'GET'); await ir('/entrar', 'GET'); await ir('/entrar', 'POST');
  assert.equal(tirou, 0);
  await ir('/sair', 'POST');
  assert.equal(tirou, 1);
});

test('o toque no aviso abre só tela do painel, nunca outro site', async () => {
  const abertos = [];
  let mostrado;
  const ouvintes = subirSw({
    registration: { showNotification: async (_t, o) => { mostrado = o; } },
    clients: { matchAll: async () => [], openWindow: async (u) => { abertos.push(u); } },
  });
  const tocar = async (data) => { let espera; ouvintes.notificationclick({ notification: { close() {}, data }, waitUntil: (x) => { espera = x; } }); await espera; return abertos.pop(); };
  for (const [url, vai] of [['/conversa?id=1', '/conversa?id=1'], ['/mapa?fila=a%20b#x', '/mapa?fila=a%20b#x'], ['//fora.com/x', '/conversa'], ['/\\fora.com', '/conversa'], ['/\t/fora.com', '/conversa'],
    ['https://fora.com', '/conversa'], ['javascript:alert(1)', '/conversa'], ['mapa', '/conversa'], [undefined, '/conversa'], [{}, '/conversa']]) {
    let espera;
    ouvintes.push({ data: { json: () => ({ titulo: 't', url }) }, waitUntil: (x) => { espera = x; } });
    await espera;
    assert.equal(await tocar(mostrado.data), vai, String(url));
    assert.equal(await tocar({ url }), vai, String(url));
  }
});
