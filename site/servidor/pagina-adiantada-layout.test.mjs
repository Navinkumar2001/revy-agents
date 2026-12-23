// Cada página do painel, na primeira abertura, num Chrome de verdade: todo link adiantado (módulo e leitura) é usado, nenhum
// módulo importado ficou fora da lista, a leitura não sai duas vezes, e a CSP não barra nada. Dono e colaborador.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { encontrarChrome } from '../../ops/arquivos/arquivos.mjs';
import { criarServidor, PAGINAS } from './server.mjs';
import { arquivoAgentes, arquivoPessoas } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';
import { registroEmMemoria } from '../../ops/aprovacao/aprovacao.mjs';

const CHROME = encontrarChrome();
delete process.env.BRAIN_DB_URL;
const sem = { skip: !CHROME, timeout: 180_000 };
const CONVERSA = '00000000-0000-4000-8000-000000000001';
const ENDERECOS = { '/quadro': ['', '?agente=dev', '?agente=chat'], '/conversa': ['', '?agente=fin', '?agente=dev', '?agente=revy', `?abrir=${CONVERSA}`, '?de=mapa'], '/agente': ['?id=fin', '?id=dev', '?id=revy'], '/prospeccao': ['', '?agente=fin'] };
// Várias páginas abrem juntas: o Chrome é um só, guardado como promessa.
let chrome;
const navegador = () => (chrome ??= chromium.launch({ executablePath: CHROME, headless: true }));
test.after(async () => { await (await chrome)?.close(); });

async function subir(t, { idioma = 'pt', dono = true, modulos = { desenvolvedor: true, rotinas: true, prospeccao: true } } = {}) {
  const raiz = await mkdtemp(join(tmpdir(), 'adiantada-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  await mkdir(join(raiz, 'config')); await mkdir(join(raiz, 'estado')); await writeFile(join(raiz, '.env'), '');
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ idioma, modulos }));
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true, idioma } })); definirSenha(raiz, 'ana', 'senha-da-ana-123');
  const ag = (nome, x) => ({ nome, personagem: 'trabalho', faz: 'x', instrucoes: '', modelo: 'claude', contas: [], criadoEm: '2026-12-03T00:00:00Z', ...x });
  await writeFile(arquivoAgentes(raiz), JSON.stringify({ agentes: { dev: ag('Dev', { esteira: { freios: {} } }), chat: ag('Dev com chat', { esteira: { freios: {}, chat: true } }), fin: ag('Fin') } }));
  const s = criarServidor({ raiz, senha: 'x', sincronizar: () => ({ status: 'ok' }), pausaSync: 0, aprovacoes: registroEmMemoria(), banco: { consultar: async () => ({ rows: [] }) }, esteira: {}, buscar: async () => ({ json: async () => ({}) }) });
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok)); t.after(() => new Promise((ok) => { s.closeAllConnections(); s.close(ok); }));
  const url = `http://localhost:${s.address().port}`;
  const e = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'ana', senha: 'senha-da-ana-123' }) });
  // Entra como dono e só então rebaixa: a sessão segue valendo.
  if (!dono) await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { idioma } }));
  const cookies = e.headers.getSetCookie().map((c) => { const [k, ...v] = c.split(';')[0].split('='); return { name: k, value: v.join('='), url }; });
  return { url, cookies };
}

async function abrir({ url, cookies }, endereco) {
  const ctx = await (await navegador()).newContext(); await ctx.addCookies(cookies);
  const p = await ctx.newPage(), avisos = [], pedidos = [];
  p.on('console', (m) => { if (/preload|Content Security Policy/i.test(m.text())) avisos.push(m.text()); });
  p.on('request', (r) => { const u = new URL(r.url()); if (r.method() === 'GET') pedidos.push({ e: u.pathname + (u.pathname.startsWith('/api/') ? u.search : ''), tipo: r.resourceType() }); });
  const r = await p.goto(url + endereco), html = await r.text();
  await p.waitForTimeout(6500); // o aviso do Chrome de preload sem uso sai alguns segundos depois do load
  await ctx.close();
  const links = (re) => [...html.matchAll(re)].map((m) => m[1]);
  return { status: r.status(), html, avisos, pedidos, modulos: links(/<link rel="modulepreload" href="([^"?]+)\?v=/g), leituras: links(/<link rel="preload" as="fetch" href="([^"]+)"/g) };
}
const enderecos = Object.keys(PAGINAS).flatMap((c) => (ENDERECOS[c] ?? ['']).map((q) => c + q));

async function conferir(srv, lista, { idioma = 'pt' } = {}) {
  for (let i = 0; i < lista.length; i += 8) await Promise.all(lista.slice(i, i + 8).map(async (endereco) => {
    const x = await abrir(srv, endereco);
    if (x.status !== 200) { assert.equal(x.status, 403, endereco); assert.ok(!x.html.includes('rel="preload"'), endereco); return; }
    assert.deepEqual(x.avisos, [], endereco);
    const conta = (e) => x.pedidos.filter((q) => q.e === e).length;
    for (const m of x.modulos) assert.equal(conta(m), 1, `${endereco}: ${m} pedido ${conta(m)} vezes`);
    // O que o navegador pediu como script e não estava no HTML: só o que é import() de propósito.
    const fora = x.pedidos.filter((q) => q.tipo === 'script' && !x.html.includes(`"${q.e}?v=`)).map((q) => q.e);
    assert.deepEqual(fora.filter((e) => !['/push.js', '/claude-contas.js', '/voz-perfil.js', '/voz-tela.js'].includes(e) && !e.startsWith('/tela/')), [], `${endereco}: módulo fora da lista`);
    assert.ok(x.leituras.length >= 3, endereco);
    assert.equal(x.modulos.some((m) => m.startsWith('/idiomas/')), idioma === 'en', endereco);
    assert.ok([...x.html.matchAll(/<script\b[^>]*>/g)].every(([s]) => /\bsrc="/.test(s)), `${endereco}: script inline`);
    const extra = [...x.html.matchAll(/<link rel="(?:modulepreload|preload" as="(?:fetch|style))"[^>]*>\n/g)].reduce((n, [s]) => n + s.length, 0);
    assert.ok(extra < 8 * 1024, `${endereco}: ${extra} bytes de links`);
  }));
}

test('dono, em português: toda página usa o que adiantou, sem módulo de fora', sem, async (t) => { await conferir(await subir(t), enderecos); });
test('dono, em inglês: os textos do idioma vêm na mesma leva', sem, async (t) => { await conferir(await subir(t, { idioma: 'en' }), ['/', '/quadro?agente=dev', '/conversa?agente=dev', '/rotinas', '/agente?id=fin', '/mapa'], { idioma: 'en' }); });
test('colaborador: as páginas dele usam o que adiantaram, e as que são só do dono seguem 403 sem adiantar nada', sem, async (t) => { await conferir(await subir(t, { dono: false }), enderecos); });
test('módulos desligados: as páginas que sobram usam o que adiantaram', sem, async (t) => {
  const srv = await subir(t, { modulos: {} });
  assert.equal((await fetch(srv.url + '/quadro', { headers: { cookie: srv.cookies.map((c) => `${c.name}=${c.value}`).join('; ') } })).status, 404);
  await conferir(srv, ['/', '/conversa', '/conversa?agente=fin', '/agente?id=fin', '/mapa', '/pessoas']);
});
test('a leitura principal de cada tela sai uma vez só na abertura', sem, async (t) => {
  const srv = await subir(t);
  for (const [endereco, leitura] of [['/quadro?agente=dev', '/api/esteira/cards?agente=dev'], ['/', '/api/agentes'], ['/', '/api/aprovacoes/pendentes'], ['/', '/api/esteira/esperando'], ['/rotinas', '/api/rotinas'], ['/conversa?agente=fin', '/api/conversas?agente=fin'], ['/conversa?agente=fin', '/api/agente'], ['/perfil', '/api/perfil'], ['/agente?id=fin', '/api/agentes?id=fin']]) {
    const ctx = await (await navegador()).newContext(); await ctx.addCookies(srv.cookies);
    const p = await ctx.newPage(); let n = 0;
    p.on('request', (r) => { const u = new URL(r.url()); if (u.pathname + u.search === leitura) n++; });
    await p.goto(srv.url + endereco); await p.waitForTimeout(1500); await ctx.close();
    assert.equal(n, 1, `${endereco}: ${leitura}`);
  }
});
