import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { relativo } from '../../ops/comum/caminhos.mjs';

const buscar = async () => ({ json: async () => ({ ready: true, failing: [] }) });

async function montar(t, { manter = false, extras = {} } = {}) {
  const raiz = await mkdtemp(join(tmpdir(), 'tela-srv-'));
  t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  await mkdir(join(raiz, 'config'), { recursive: true });
  await mkdir(join(raiz, 'estado'), { recursive: true });
  const gravar = (p, v) => writeFile(join(raiz, p), JSON.stringify(v));
  await gravar(relativo.pessoas, { ana: { dono: true } });
  const { definirSenha } = await import('../../ops/pessoas/senha.mjs');
  definirSenha(raiz, 'ana', 'senha-da-ana-123');
  const chamadas = { http: [], upgrade: [] };
  const telaVps = {
    async http(pedido, resposta, caminho) { chamadas.http.push(caminho); resposta.writeHead(200, { 'Content-Type': 'text/html', 'Content-Security-Policy': "default-src 'self'" }); resposta.end('TELA-FALSA'); },
    upgrade(pedido, socket) { chamadas.upgrade.push(pedido.url); if (manter) { socket.write('HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n'); return; } socket.end('HTTP/1.1 200 OK\r\n\r\n'); },
    async disponivel() { return true; },
  };
  const { criarServidor } = await import('./server.mjs');
  const s = criarServidor({ raiz, agora: () => Date.now(), buscar, telaVps, ...extras });
  await new Promise(r => s.listen(0, '127.0.0.1', r));
  t.after(() => new Promise(r => s.close(r)));
  const porta = s.address().port, url = `http://127.0.0.1:${porta}`;
  const entrada = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'ana', senha: 'senha-da-ana-123' }) });
  const cookie = entrada.headers.get('set-cookie').split(';')[0];
  return { raiz, gravar, url, porta, cookie, chamadas, s };
}

function upgrade(porta, headers = {}) {
  return new Promise(resolver => {
    const r = http.request({ host: '127.0.0.1', port: porta, path: '/tela/websockify', headers: { Connection: 'Upgrade', Upgrade: 'websocket', ...headers } });
    r.on('response', res => { res.resume(); resolver(res.statusCode); });
    r.on('upgrade', (res, socket) => { socket.destroy(); resolver(res.statusCode); });
    r.on('error', () => resolver('erro'));
    r.end();
  });
}

test('/tela/vnc.html sem sessão redireciona para /entrar; de colaborador é 403; do dono chega à tela falsa', async t => {
  const { gravar, url, cookie, chamadas } = await montar(t);
  const sem = await fetch(url + '/tela/vnc.html', { redirect: 'manual' });
  assert.equal(sem.status, 302); assert.equal(sem.headers.get('location'), '/entrar');
  const dono = await fetch(url + '/tela/vnc.html', { headers: { cookie } });
  assert.equal(dono.status, 200); assert.equal(await dono.text(), 'TELA-FALSA');
  assert.equal(dono.headers.get('content-security-policy'), "default-src 'self'");
  assert.deepEqual(chamadas.http, ['/tela/vnc.html']);
  await gravar(relativo.pessoas, { ana: {} });
  assert.equal((await fetch(url + '/tela/vnc.html', { headers: { cookie } })).status, 403);
  assert.equal(chamadas.http.length, 1);
});

test('upgrade /tela/websockify: sem cookie → 401, colaborador → 403, Origin de outro site → 403, dono com Origin do painel → tela.upgrade', async t => {
  const { gravar, porta, cookie, chamadas } = await montar(t);
  assert.equal(await upgrade(porta), 401);
  assert.equal(await upgrade(porta, { cookie, Origin: 'https://evil.invalid' }), 403);
  assert.equal(chamadas.upgrade.length, 0);
  assert.equal(await upgrade(porta, { cookie, Origin: `http://127.0.0.1:${porta}` }), 200);
  assert.deepEqual(chamadas.upgrade, ['/tela/websockify']);
  await gravar(relativo.pessoas, { ana: {} });
  assert.equal(await upgrade(porta, { cookie }), 403);
  assert.equal(chamadas.upgrade.length, 1);
});

test('/api/tela/estado do dono devolve o disponivel da tela falsa', async t => {
  const { raiz, gravar, url, cookie } = await montar(t);
  assert.equal((await fetch(url + '/api/tela/estado')).status, 401);
  const r = await fetch(url + '/api/tela/estado', { headers: { cookie } });
  assert.equal(r.status, 200); assert.equal(r.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await r.json(), { disponivel: true, senha: null }, 'tela que subiu sem senha');
  await writeFile(join(raiz, 'estado', 'conexoes', 'tela-senha'), 'Ab3_x-9Z\n');
  assert.equal((await (await fetch(url + '/api/tela/estado', { headers: { cookie } })).json()).senha, 'Ab3_x-9Z');
  await gravar(relativo.pessoas, { ana: {} });
  assert.equal((await fetch(url + '/api/tela/estado', { headers: { cookie } })).status, 403);
});

test('/sair derruba o stream da tela aberto com aquela sessão', async t => {
  const { porta, url, cookie } = await montar(t, { manter: true });
  const socket = await new Promise((resolver, rejeitar) => {
    const r = http.request({ host: '127.0.0.1', port: porta, path: '/tela/websockify', headers: { Connection: 'Upgrade', Upgrade: 'websocket', cookie, Origin: url } });
    r.on('upgrade', (res, s) => resolver(s));
    r.on('error', rejeitar);
    r.end();
  });
  t.after(() => socket.destroy());
  const fechou = new Promise(r => socket.on('close', r));
  const sair = await fetch(url + '/sair', { method: 'POST', redirect: 'manual', headers: { cookie, Origin: url } });
  assert.equal(sair.status, 303);
  await Promise.race([fechou, new Promise((_, rej) => setTimeout(() => rej(new Error('socket não fechou')), 2000))]);
});

test('o item Tela do trilho já vem visível para o dono e some para o colaborador, sem esperar fetch', async t => {
  const { gravar, url, cookie } = await montar(t);
  for (const caminho of ['/', '/conversa', '/vps']) {
    const html = await (await fetch(url + caminho, { headers: { cookie } })).text();
    assert.ok(/<a href="\/vps" data-s="tela"[^>]*>/.test(html), caminho);
    assert.ok(!/data-s="tela"[^>]*hidden/.test(html), caminho);
  }
  await gravar(relativo.pessoas, { ana: {} });
  const html = await (await fetch(url + '/conversa', { headers: { cookie } })).text();
  assert.ok(!html.includes('data-s="tela"'));
});

test('páginas pedem pré-carregamento dos links do painel, nunca da Tela, do login, das APIs nem do noVNC', async t => {
  const { url, cookie } = await montar(t);
  const pagina = await fetch(url + '/conversa', { headers: { cookie } });
  assert.equal(pagina.headers.get('speculation-rules'), '"/especulacao.json"');
  const r = await fetch(url + '/especulacao.json', { headers: { cookie } });
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /^application\/speculationrules\+json/);
  const regras = await r.json(), texto = JSON.stringify(regras);
  // O navegador busca as regras sozinho, às vezes já sem sessão: a lista não tem dado, e o 302 para o login virava aviso no console.
  const semSessao = await fetch(url + '/especulacao.json', { redirect: 'manual' });
  assert.equal(semSessao.status, 200); assert.equal(await semSessao.text(), texto);
  assert.ok(regras.prerender?.length, 'tem prerender');
  for (const fora of ['/vps', '/entrar', '/api/*', '/tela/*']) assert.ok(texto.includes(`"${fora}`), fora);
});

test('só a página /vps deixa o noVNC carregar imagens data: (JPEG do Tight); as outras páginas seguem sem data:', async t => {
  const { url, cookie } = await montar(t);
  const csp = async caminho => (await fetch(url + caminho, { headers: { cookie } })).headers.get('content-security-policy');
  assert.match(await csp('/vps'), /img-src 'self' blob: data:/);
  assert.equal((await csp('/vps')).replace("img-src 'self' blob: data:", "img-src 'self' blob:"), await csp('/conversa'), 'só o img-src muda na /vps');
  assert.ok(!(await csp('/conversa')).includes('data:'));
});

// Abre o stream da tela com o cookie e devolve o socket e uma promessa que resolve quando ele fecha.
async function abrirTela(t, { porta, url, cookie }) {
  const socket = await new Promise((resolver, rejeitar) => {
    const r = http.request({ host: '127.0.0.1', port: porta, path: '/tela/websockify', headers: { Connection: 'Upgrade', Upgrade: 'websocket', cookie, Origin: url } });
    r.on('upgrade', (res, s) => resolver(s));
    r.on('error', rejeitar);
    r.end();
  });
  t.after(() => socket.destroy());
  return { fechou: new Promise(r => socket.on('close', r)) };
}
const em = (promessa, ms, msg) => Promise.race([promessa, new Promise((_, rej) => setTimeout(() => rej(new Error(msg)), ms))]);

test('a varredura fecha a tela de uma sessão vencida', async t => {
  let relogio = Date.now();
  const m = await montar(t, { manter: true, extras: { agora: () => relogio, periodoVarredura: 20 } });
  const { fechou } = await abrirTela(t, m);
  await new Promise(r => setTimeout(r, 80));
  const aberta = await Promise.race([fechou.then(() => false), new Promise(r => setTimeout(() => r(true), 50))]);
  assert.equal(aberta, true, 'a tela não deve fechar com a sessão válida');
  relogio += 400 * 24 * 3600 * 1000;
  await em(fechou, 2000, 'a varredura não fechou a tela da sessão vencida');
});

test('a varredura fecha a tela de quem perdeu o dono', async t => {
  const m = await montar(t, { manter: true, extras: { periodoVarredura: 20 } });
  const { fechou } = await abrirTela(t, m);
  await m.gravar(relativo.pessoas, { ana: {} });
  await em(fechou, 2000, 'a varredura não fechou a tela');
});
