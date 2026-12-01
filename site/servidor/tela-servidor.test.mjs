import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { relativo } from '../../ops/comum/caminhos.mjs';

const buscar = async () => ({ json: async () => ({ ready: true, failing: [] }) });

async function montar(t) {
  const raiz = await mkdtemp(join(tmpdir(), 'tela-srv-'));
  t.after(() => rm(raiz, { recursive: true, force: true }));
  await mkdir(join(raiz, 'config'), { recursive: true });
  await mkdir(join(raiz, 'estado'), { recursive: true });
  const gravar = (p, v) => writeFile(join(raiz, p), JSON.stringify(v));
  await gravar(relativo.pessoas, { ana: { dono: true } });
  const { definirSenha } = await import('../../ops/pessoas/senha.mjs');
  definirSenha(raiz, 'ana', 'senha-da-ana-123');
  const chamadas = { http: [], upgrade: [] };
  const telaVps = {
    async http(pedido, resposta, caminho) { chamadas.http.push(caminho); resposta.writeHead(200, { 'Content-Type': 'text/html', 'Content-Security-Policy': "default-src 'self'" }); resposta.end('TELA-FALSA'); },
    upgrade(pedido, socket) { chamadas.upgrade.push(pedido.url); socket.end('HTTP/1.1 200 OK\r\n\r\n'); },
    async disponivel() { return true; },
  };
  const { criarServidor } = await import('./server.mjs');
  const s = criarServidor({ raiz, agora: () => Date.now(), buscar, telaVps });
  await new Promise(r => s.listen(0, '127.0.0.1', r));
  t.after(() => new Promise(r => s.close(r)));
  const porta = s.address().port, url = `http://127.0.0.1:${porta}`;
  const entrada = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'ana', senha: 'senha-da-ana-123' }) });
  const cookie = entrada.headers.get('set-cookie').split(';')[0];
  return { raiz, gravar, url, porta, cookie, chamadas };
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
  const { gravar, url, cookie } = await montar(t);
  assert.equal((await fetch(url + '/api/tela/estado')).status, 401);
  const r = await fetch(url + '/api/tela/estado', { headers: { cookie } });
  assert.equal(r.status, 200); assert.equal(r.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await r.json(), { disponivel: true });
  await gravar(relativo.pessoas, { ana: {} });
  assert.equal((await fetch(url + '/api/tela/estado', { headers: { cookie } })).status, 403);
});
