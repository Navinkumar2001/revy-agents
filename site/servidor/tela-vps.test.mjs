import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { chromium } from 'playwright';
import { criarTela } from './tela-vps.mjs';
import { encontrarChrome } from '../../ops/arquivos/arquivos.mjs';

const CSP = "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; frame-ancestors 'self'; sandbox";

// sockets de upgrade saem do http.Server; guarda todos para destruir no fim
const socks = new WeakMap();
const ouvir = (srv) => new Promise((r) => {
  const todos = new Set();
  socks.set(srv, todos);
  srv.on('connection', (s) => { todos.add(s); s.on('close', () => todos.delete(s)); });
  srv.listen(0, '127.0.0.1', () => r(srv.address().port));
});
const fechar = (srv) => new Promise((r) => { for (const s of socks.get(srv) ?? []) s.destroy(); srv.close(() => r()); });

// websockify falso: guarda os caminhos que recebeu
async function alvoFalso(t, onUpgrade) {
  const vistos = [];
  const srv = http.createServer((q, s) => {
    vistos.push(q.url);
    s.writeHead(200, { 'Content-Type': 'text/html' });
    s.end('<html>novnc</html>');
  });
  if (onUpgrade) srv.on('upgrade', (q, sock, cab) => { vistos.push(q.url); onUpgrade(q, sock, cab); });
  const porta = await ouvir(srv);
  t.after(() => fechar(srv));
  return { porta, vistos };
}

// servidor "painel": liga o upgrade ao módulo
async function painel(t, tela) {
  const srv = http.createServer();
  srv.on('upgrade', (q, sock, cab) => tela.upgrade(q, sock, cab));
  const porta = await ouvir(srv);
  t.after(() => fechar(srv));
  return porta;
}

function pedir(porta, metodo, caminho) {
  return new Promise((resolve, reject) => {
    const q = http.request({ host: '127.0.0.1', port: porta, method: metodo, path: caminho, agent: false }, (r) => {
      const partes = [];
      r.on('data', (d) => partes.push(d));
      r.on('end', () => resolve({ status: r.statusCode, headers: r.headers, corpo: Buffer.concat(partes).toString() }));
    });
    q.on('error', reject);
    q.end();
  });
}

// chama tela.http dentro de um servidor real
async function viaHttp(t, tela, metodo, caminho) {
  const srv = http.createServer((q, s) => tela.http(q, s, q.url));
  const porta = await ouvir(srv);
  t.after(() => fechar(srv));
  return pedir(porta, metodo, caminho);
}

test('tela: GET /tela/vnc.html repassa status, tipo e corpo, com a CSP da tela', async (t) => {
  const alvo = await alvoFalso(t);
  const tela = criarTela({ porta: alvo.porta });
  const r = await viaHttp(t, tela, 'GET', '/tela/vnc.html');
  assert.equal(r.status, 200);
  assert.equal(r.headers['content-type'], 'text/html');
  assert.equal(r.corpo, '<html>novnc</html>');
  assert.equal(r.headers['content-security-policy'], CSP);
  assert.deepEqual(alvo.vistos, ['/vnc.html']);
});

// Quem ouvir na porta do noVNC (a tela desligada e outro programa no lugar) não ganha uma página do painel, com a sessão do dono.
test('tela: página servida por essa porta não roda script na origem do painel; o módulo do noVNC segue importável', { skip: !encontrarChrome(), timeout: 60000 }, async (t) => {
  const alvo = http.createServer((q, s) => {
    const js = q.url.endsWith('.js');
    s.writeHead(200, { 'Content-Type': js ? 'text/javascript' : 'text/html' });
    s.end(js ? 'document.title = "rodou"; export default 1;' : '<title>parada</title><script type="module" src="/tela/x.js"></script>');
  });
  const tela = criarTela({ porta: await ouvir(alvo) }); t.after(() => fechar(alvo));
  const painel = http.createServer((q, s) => { if (q.url.startsWith('/tela/')) return tela.http(q, s, q.url); s.writeHead(200, { 'Content-Type': 'text/html' }); s.end('<title>painel</title>'); });
  const url = `http://127.0.0.1:${await ouvir(painel)}`; t.after(() => fechar(painel));
  const navegador = await chromium.launch({ executablePath: encontrarChrome(), headless: true }); t.after(() => navegador.close());
  const p = await navegador.newPage();
  await p.goto(`${url}/tela/x.html`, { waitUntil: 'networkidle' });
  assert.equal(await p.title(), 'parada');
  await p.goto(`${url}/vps`);
  assert.equal(await p.evaluate(async () => (await import('/tela/x.js')).default), 1);
});

test('tela: caminho com .. , %2e%2e, // ou \ é 400 e não chega ao alvo', async (t) => {
  const alvo = await alvoFalso(t);
  const tela = criarTela({ porta: alvo.porta });
  for (const c of ['/tela/../etc/passwd', '/tela/%2e%2e/x', '/tela/a//b', '/tela/a%5Cb', '/tela/%zz']) {
    const r = await viaHttp(t, tela, 'GET', c);
    assert.equal(r.status, 400, c);
  }
  assert.deepEqual(alvo.vistos, []);
});

test('tela: alvo fora do ar vira 502 com a frase', async (t) => {
  const srv = http.createServer();
  const porta = await ouvir(srv);
  await fechar(srv);
  const tela = criarTela({ porta });
  const r = await viaHttp(t, tela, 'GET', '/tela/vnc.html');
  assert.equal(r.status, 502);
  assert.match(r.corpo, /A tela da VPS não respondeu\./);
});

test('tela: POST é 405', async (t) => {
  const alvo = await alvoFalso(t);
  const tela = criarTela({ porta: alvo.porta });
  const r = await viaHttp(t, tela, 'POST', '/tela/vnc.html');
  assert.equal(r.status, 405);
  assert.deepEqual(alvo.vistos, []);
});

// cliente cru: manda o upgrade e devolve o socket
function clienteUpgrade(t, porta, caminho, extra = '') {
  return new Promise((resolve) => {
    const c = net.connect(porta, '127.0.0.1', () => {
      c.write(`GET ${caminho} HTTP/1.1\r\nHost: painel\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n${extra}\r\n`);
      resolve(c);
    });
    t.after(() => c.destroy());
  });
}

test('tela: upgrade de /tela/websockify chega ao alvo como GET /websockify e os bytes passam nos dois sentidos; fechar um lado fecha o outro', async (t) => {
  let hospedeiro;
  let alvoSock;
  const alvo = await alvoFalso(t, (q, sock) => {
    hospedeiro = q.headers.host;
    alvoSock = sock;
    sock.write('HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n');
    sock.on('data', (d) => sock.write(Buffer.concat([Buffer.from('eco:'), d])));
  });
  const tela = criarTela({ porta: alvo.porta });
  const porta = await painel(t, tela);
  const c = await clienteUpgrade(t, porta, '/tela/websockify');
  let recebido = '';
  c.on('data', (d) => { recebido += d.toString(); });
  const ate = async (re) => { for (let i = 0; i < 100 && !re.test(recebido); i++) await new Promise((r) => setTimeout(r, 20)); };
  await ate(/101 Switching/);
  assert.match(recebido, /101 Switching/);
  c.write('ola');
  await ate(/eco:ola/);
  assert.match(recebido, /eco:ola/);
  assert.deepEqual(alvo.vistos, ['/websockify']);
  assert.equal(hospedeiro, `127.0.0.1:${alvo.porta}`);
  // fechar o cliente fecha o lado do alvo
  const fechou = new Promise((r) => alvoSock.on('end', r));
  c.destroy();
  await fechou;
});

test('tela: upgrade de outro caminho fecha o socket sem conectar', async (t) => {
  let conexoes = 0;
  const tela = criarTela({ conectar: () => { conexoes++; throw new Error('não devia conectar'); } });
  const porta = await painel(t, tela);
  const c = await clienteUpgrade(t, porta, '/tela/outro');
  await new Promise((r) => c.on('close', r));
  assert.equal(conexoes, 0);
});

test('tela: disponivel() true com o alvo de pé, false sem ele', async (t) => {
  const alvo = await alvoFalso(t);
  assert.equal(await criarTela({ porta: alvo.porta }).disponivel(), true);
  const srv = http.createServer();
  const porta = await ouvir(srv);
  await fechar(srv);
  assert.equal(await criarTela({ porta }).disponivel(), false);
});

test('tela: upgrade não repassa cookie, authorization nem origin ao alvo', async (t) => {
  let cab;
  const alvo = await alvoFalso(t, (q, sock) => { cab = q.headers; sock.write('HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n'); });
  const porta = await painel(t, criarTela({ porta: alvo.porta }));
  const c = await clienteUpgrade(t, porta, '/tela/websockify', 'Cookie: sessao=segredo\r\nAuthorization: Bearer x\r\nOrigin: http://painel\r\nSec-WebSocket-Key: abc\r\n');
  let r = ''; c.on('data', (d) => { r += d; });
  for (let i = 0; i < 100 && !/101/.test(r); i++) await new Promise((x) => setTimeout(x, 20));
  assert.ok(cab);
  assert.equal(cab.cookie, undefined); assert.equal(cab.authorization, undefined); assert.equal(cab.origin, undefined);
  assert.equal(cab['sec-websocket-key'], 'abc');
});

test('tela: redirect do alvo não é seguido e vira 502', async (t) => {
  let opcoes;
  const buscar = async (u, o) => { opcoes = o; return { status: 302, headers: new Headers({ location: 'http://x' }), arrayBuffer: async () => new ArrayBuffer(0) }; };
  const tela = criarTela({ buscar });
  const r = await viaHttp(t, tela, 'GET', '/tela/vnc.html');
  assert.equal(r.status, 502);
  assert.equal(opcoes.redirect, 'manual');
});
