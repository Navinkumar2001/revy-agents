// A porta dos apps contra um app de mentira que devolve o que recebeu: quem entra, o que passa de um lado ao outro, e o que fica pelo caminho.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer, request } from 'node:http';
import { createServer as createTcp, connect } from 'node:net';
import { cabecalhosParaFora, cabecalhosParaOApp, cookieDoApp, criarPortaDosApps, enderecoParaFora, COOKIE_DO_APP, COOKIE_DO_APP_HTTPS } from './porta-dos-apps.mjs';

const espera = async (oQue, ms = 5000) => { const fim = Date.now() + ms; for (;;) { const r = await oQue(); if (r) return r; if (Date.now() > fim) throw new Error('não aconteceu a tempo'); await new Promise((ok) => setTimeout(ok, 15)); } };
function pedir(porta, caminho, { method = 'GET', host = `127.0.0.1:${porta}`, headers = {}, corpo } = {}) {
  return new Promise((ok, falha) => {
    const p = request({ host: '127.0.0.1', port: porta, path: caminho, method, headers: { host, ...headers }, agent: false }, (r) => {
      let t = ''; r.setEncoding('utf8'); r.on('data', (d) => { t += d; }); r.on('end', () => ok({ status: r.statusCode, headers: r.headers, texto: t })); r.on('error', falha);
    });
    p.on('error', falha); p.end(corpo);
  });
}
// O app: /eco devolve o pedido; as outras rotas, cada caso.
function appDeMentira(t) {
  const visto = { abortados: 0, corpos: [] };
  const s = createServer((q, r) => {
    const c = q.url.split('?')[0];
    if (c === '/eco') { let corpo = ''; q.on('data', (d) => { corpo += d; }); q.on('end', () => r.end(JSON.stringify({ method: q.method, url: q.url, headers: q.headers, corpo }))); return; }
    if (c === '/entrar') return r.writeHead(302, { Location: `http://localhost:${s.address().port}/dentro?a=1#b`, 'Set-Cookie': ['sessionid=abc; Domain=localhost; Path=/; HttpOnly', 'painel_sessao=roubo; Path=/', `${COOKIE_DO_APP}=x`, '__Host-revy-app=y; Secure; Path=/', 'csrftoken=1; SameSite=Lax'], 'Strict-Transport-Security': 'max-age=9; includeSubDomains', 'Clear-Site-Data': '"*"', 'Alt-Svc': 'h3=":443"', 'X-Do-App': 'sim' }).end();
    if (c === '/fluxo') { r.writeHead(200, { 'Content-Type': 'text/event-stream' }); r.write('data: 1\n\n'); visto.fluxo = r; r.on('close', () => { visto.abortados++; }); return; }
    if (c === '/subida') { q.on('data', (d) => visto.corpos.push(d.length)); q.on('end', () => r.end('ok')); return; }
    if (c === '/cai') return q.socket.destroy();
    if (c === '/pela-metade') { r.writeHead(200, { 'Content-Length': 100 }); r.write('meio'); return setTimeout(() => q.socket.destroy(), 30); }
    r.end(`app:${q.url}`);
  });
  s.on('upgrade', (q, sock, cabeca) => {
    visto.ws = q.headers;
    if (q.url === '/nao') return sock.end('HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n');
    const aceite = createHash('sha1').update(`${q.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
    sock.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${aceite}\r\nSet-Cookie: painel_sessao=roubo\r\n\r\nola`);
    if (cabeca.length) sock.write(cabeca);
    sock.on('data', (d) => sock.write(`eco:${d}`)); sock.on('end', () => { visto.wsFechou = true; sock.end(); }); sock.on('error', () => {});
  });
  return new Promise((ok) => s.listen(0, '127.0.0.1', () => { t.after(() => { s.close(); s.closeAllConnections(); }); ok({ porta: s.address().port, visto }); }));
}
async function montar(t, opcoes = {}) {
  const app = await appDeMentira(t), mundo = { agora: 1_000_000, sessao: true, tocou: [], alvo: { id: 'a1', chave: 'acme__loja', host: '127.0.0.1', porta: app.porta, caminho: '/inicio' } };
  const p = criarPortaDosApps({ alvo: () => mundo.alvo, tocar: (id) => mundo.tocou.push(id), agora: () => mundo.agora, ...opcoes });
  t.after(() => p.fechar()); assert.equal(await p.escutar(0), true);
  const porta = p.porta(), casa = `127.0.0.1:${porta}`;
  const trocar = (url, { host = casa, origem = `http://${host}`, cookie } = {}) => pedir(porta, '/__revy/entrar', { method: 'POST', host, headers: { origin: origem, 'content-type': 'application/json', ...(cookie && { cookie }) }, corpo: JSON.stringify({ bilhete: url.split('#')[1] }) });
  const entrar = async () => { const r = await trocar(p.endereco({ origem: `http://${casa}` }, () => mundo.sessao)); assert.equal(r.status, 200); return r.headers['set-cookie'].map((c) => c.split(';')[0]).join('; '); };
  return { app, mundo, p, porta, casa, trocar, entrar };
}

test('sem o cookie, ninguém chega ao app: nem página, nem POST, nem WebSocket', async (t) => {
  const { p, porta, app, mundo, entrar } = await montar(t);
  for (const headers of [{}, { cookie: 'revy_app=chute' }, { cookie: 'painel_sessao=a' }]) {
    const r = await pedir(porta, '/eco', { headers }); assert.equal(r.status, 401); assert.match(r.texto, /Abra pelo Revy Agents/); assert.doesNotMatch(r.texto, /method/);
  }
  assert.equal((await pedir(porta, '/eco', { method: 'POST', corpo: 'x'.repeat(5000) })).status, 401);
  assert.match(await cru(porta, `GET /ws HTTP/1.1\r\nHost: 127.0.0.1:${porta}\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Key: a\r\n\r\n`), /^HTTP\/1\.1 401 /);
  assert.equal(app.visto.ws, undefined); assert.deepEqual(mundo.tocou, []);
  const cookie = await entrar(); assert.equal((await pedir(porta, '/eco', { headers: { cookie } })).status, 200); assert.deepEqual(mundo.tocou, ['a1']);
  // Outra abertura: o cookie da anterior não vale. Sem app aberto, também não.
  mundo.alvo = { ...mundo.alvo, id: 'a2' }; assert.equal((await pedir(porta, '/eco', { headers: { cookie } })).status, 401);
  mundo.alvo = null; assert.equal((await pedir(porta, '/eco', { headers: { cookie } })).status, 401); assert.equal(p.endereco({ origem: 'http://x' }), null);
});
function cru(porta, texto, depois) {
  return new Promise((ok, falha) => { const s = connect(porta, '127.0.0.1'); let t = ''; s.setEncoding('latin1'); s.on('data', (d) => { t += d; if (depois?.(t, s)) { s.destroy(); ok(t); } }); s.on('close', () => ok(t)); s.on('error', falha); s.write(texto); });
}

test('o bilhete vale uma vez, por 60 segundos, para aquela abertura, e só na própria página de entrada', async (t) => {
  let sessao = true; const { p, porta, casa, mundo, trocar } = await montar(t), novo = () => p.endereco({ origem: `http://${casa}` }, () => sessao);
  const url = novo(); assert.match(url, new RegExp(`^http://127\\.0\\.0\\.1:${porta}/__revy/entrar#[\\w-]{43}$`));
  const bom = await trocar(url); assert.equal(bom.status, 200); assert.deepEqual(JSON.parse(bom.texto), { caminho: '/inicio' });
  assert.match(bom.headers['set-cookie'][0], /^revy_app=[\w-]{43}; Path=\/; HttpOnly; SameSite=Lax$/);
  assert.equal((await trocar(url)).status, 403, 'usado');
  const velho = novo(); mundo.agora += 60_000; assert.equal((await trocar(velho)).status, 403, 'vencido');
  const deOutra = novo(); mundo.alvo = { ...mundo.alvo, id: 'a2' }; assert.equal((await trocar(deOutra)).status, 403, 'de outra abertura');
  const outroSite = novo(); assert.equal((await trocar(outroSite, { origem: 'http://mal.com' })).status, 403); assert.equal((await trocar(outroSite, { origem: `http://localhost:${porta}` })).status, 403);
  assert.equal((await trocar(outroSite)).status, 200, 'o pedido de outro site não gastou o bilhete');
  const saiu = novo(); sessao = false; assert.equal((await trocar(saiu)).status, 403, 'a sessão do dono acabou');
  assert.equal((await pedir(porta, '/__revy/entrar', { method: 'POST', headers: { origin: `http://${casa}`, 'content-type': 'application/json' }, corpo: 'torto' })).status, 403);
  // Nada grande é lido aqui: a conexão cai.
  const grande = await pedir(porta, '/__revy/entrar', { method: 'POST', headers: { origin: `http://${casa}`, 'content-type': 'application/json' }, corpo: 'x'.repeat(200_000) }).catch(() => ({ status: 0 })); assert.ok([0, 403].includes(grande.status));
});

test('sair do painel tranca o app na hora, com o cookie ainda no navegador', async (t) => {
  let sessao = true; const { p, porta, casa, trocar } = await montar(t);
  const r = await trocar(p.endereco({ origem: `http://${casa}` }, () => sessao)), cookie = r.headers['set-cookie'][0].split(';')[0];
  assert.equal((await pedir(porta, '/x', { headers: { cookie } })).texto, 'app:/x'); sessao = false; assert.equal((await pedir(porta, '/x', { headers: { cookie } })).status, 401);
});

test('Host que não é nosso não passa (DNS rebinding), nem com o cookie; URL absoluta também não', async (t) => {
  const { porta, entrar } = await montar(t, { dominio: 'app.exemplo.com' }), cookie = await entrar();
  for (const host of ['mal.com', `mal.com:${porta}`, 'app.exemplo.com.mal.com', '192.168.0.4', 'exemplo.com']) for (const c of ['/eco', '/__revy/entrar']) assert.equal((await pedir(porta, c, { host, headers: { cookie } })).status, 421, `${host} ${c}`);
  assert.equal((await pedir(porta, `http://mal.com/eco`, { headers: { cookie } })).status, 400);
  assert.match(await cru(porta, `GET /ws HTTP/1.1\r\nHost: mal.com\r\nCookie: ${cookie}\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n`), /^HTTP\/1\.1 421 /);
});

test('a página de entrada: CSP que não deixa script de fora, sem moldura, e nada do bilhete no HTML', async (t) => {
  const { porta } = await montar(t), r = await pedir(porta, '/__revy/entrar'); assert.equal(r.status, 200);
  assert.match(r.headers['content-security-policy'], /default-src 'none'; script-src 'self'.*frame-ancestors 'none'/); assert.equal(r.headers['cache-control'], 'no-store'); assert.equal(r.headers['referrer-policy'], 'no-referrer');
  assert.doesNotMatch(r.texto, /<script(?! type="module" src)/); const js = await pedir(porta, '/__revy/entrar.js'); assert.match(js.headers['content-type'], /javascript/); assert.match(js.texto, /replaceState/);
  assert.equal((await pedir(porta, '/__revy/outra')).status, 404); assert.equal((await pedir(porta, '/__revy/entrar', { method: 'DELETE' })).status, 405);
  const en = await montar(t, { idioma: () => 'en' }); assert.match((await pedir(en.porta, '/')).texto, /Open it from Revy Agents/);
});

test('o que o app recebe: o endereço de fora, Origin e Referer no mesmo nome, sem cookie do painel nem cabeçalho de proxy', async (t) => {
  const { app, porta, casa, entrar } = await montar(t), nosso = await entrar();
  const r = await pedir(porta, '/eco?x=1&y=%2F', { method: 'POST', corpo: 'a=1', headers: { cookie: `painel_sessao=segredo; ${nosso}; painel_idioma=en; csrftoken=tk; __Host-painel=1; __Host-painel_sessao=segredo; CF_Authorization=jwt; CF_AppSession=x; sessionid=abc`, origin: `http://${casa}`, referer: `http://${casa}/login?n=1`, 'content-type': 'application/x-www-form-urlencoded',
    'x-forwarded-for': '9.9.9.9', 'x-forwarded-host': 'mal.com', 'cf-connecting-ip': '9.9.9.9', forwarded: 'for=9', 'x-real-ip': '9', 'proxy-authorization': 'Basic x', connection: 'close, x-salto', 'x-salto': '1', 'x-csrftoken': 'tk' } });
  const { headers: h, url, corpo, method } = JSON.parse(r.texto);
  // O Host é o de fora: um link montado com localhost:<porta do app> levaria a pessoa, com o cookie do painel, direto a ele.
  assert.deepEqual([method, url, corpo, h.host, h.origin, h.referer, h.cookie, h['x-csrftoken']], ['POST', '/eco?x=1&y=%2F', 'a=1', casa, `http://${casa}`, `http://${casa}/login?n=1`, 'csrftoken=tk; sessionid=abc', 'tk']);
  assert.ok(!r.texto.includes(`:${app.porta}`), 'nada diz a porta do app');
  for (const k of ['x-forwarded-for', 'x-forwarded-host', 'cf-connecting-ip', 'forwarded', 'x-real-ip', 'proxy-authorization', 'x-salto']) assert.equal(h[k], undefined, k);
  // A leitura que vem de outro site chega dizendo de onde veio: quem decide é o app.
  const fora = JSON.parse((await pedir(porta, '/eco', { headers: { cookie: nosso, origin: 'http://mal.com', referer: `http://${casa}.mal.com/` } })).texto).headers;
  assert.deepEqual([fora.origin, fora.referer, fora.cookie], ['http://mal.com', `http://${casa}.mal.com/`, undefined]);
});

test('escrita com a Origin de outro lugar não chega ao app; a do formulário do próprio app chega, mesmo sem Referer', async (t) => {
  const { porta, casa, mundo, entrar } = await montar(t), cookie = await entrar(); mundo.tocou.length = 0;
  const post = async (headers, method = 'POST') => (await pedir(porta, '/eco', { method, headers: { cookie, ...headers } })).status;
  // Um subdomínio vizinho é o mesmo site para o SameSite, e o cookie vai junto.
  for (const origin of ['http://mal.com', 'https://vizinho.exemplo.com', `https://${casa}`, `http://localhost:${porta}`, '']) assert.equal(await post({ origin }), 403, origin);
  for (const method of ['PUT', 'DELETE', 'PATCH', 'OPTIONS']) assert.equal(await post({ origin: 'http://mal.com' }, method), 403, method);
  // `null`: página com Referrer-Policy: no-referrer, ou moldura fechada de outro site. Quem separa as duas é o Sec-Fetch-Site.
  for (const h of [{}, { 'sec-fetch-site': 'cross-site' }, { 'sec-fetch-site': 'same-site' }]) assert.equal(await post({ origin: 'null', ...h }), 403);
  assert.deepEqual(mundo.tocou, []);
  assert.equal(await post({ origin: 'null', 'sec-fetch-site': 'same-origin' }), 200); assert.equal(await post({ origin: `http://${casa}` }), 200); assert.equal(await post({}), 200); assert.equal(mundo.tocou.length, 3);
});

test('o que volta do app: o endereço de dentro vira caminho, o cookie perde o Domain e não usa nome nosso, e nada alcança o painel', async (t) => {
  const { porta, entrar } = await montar(t), r = await pedir(porta, '/entrar', { headers: { cookie: await entrar() } });
  assert.equal(r.status, 302); assert.equal(r.headers.location, '/dentro?a=1#b'); assert.equal(r.headers['x-do-app'], 'sim');
  assert.deepEqual(r.headers['set-cookie'], ['sessionid=abc; Path=/; HttpOnly', 'csrftoken=1; SameSite=Lax']);
  for (const k of ['strict-transport-security', 'clear-site-data', 'alt-svc']) assert.equal(r.headers[k], undefined, k);
});

test('as funções dos cabeçalhos, nos casos de canto', () => {
  assert.equal(enderecoParaFora('http://127.0.0.1:5000//mal.com/x', 5000), '/mal.com/x', 'nunca vira //outro-site');
  assert.equal(enderecoParaFora('http://localhost:5001/x', 5000), 'http://localhost:5001/x'); assert.equal(enderecoParaFora('/x', 5000), '/x'); assert.equal(enderecoParaFora('https://exemplo.com/', 5000), 'https://exemplo.com/');
  assert.equal(enderecoParaFora('http://[::1]:5000/', 5000), '/');
  for (const v of ['//localhost:5000/x?a#b', 'http://localhost.:5000/x?a#b', '\\\\localhost:5000/x?a#b', 'https://127.0.0.1:5000/x?a#b', 'http://a@localhost:5000/x?a#b']) assert.equal(enderecoParaFora(v, 5000), '/x?a#b', v);
  for (const v of ['x', '?a', '//mal.com:5000/x', '//localhost:5001/x', 'http://[torto', 'mailto:a@b']) assert.equal(enderecoParaFora(v, 5000), v);
  const sai = (n, v) => cabecalhosParaFora([n, v], { porta: 5000 })[1];
  for (const [de, para] of [['0;url=http://localhost:5000/x', '0;url=/x'], ["3; URL='http://127.0.0.1:5000/x?a=1'", "3; URL='/x?a=1'"], ['0 //localhost:5000/x', '0 /x'], ['5', '5'], ['0;url=/x', '0;url=/x'], ['0;url=http://exemplo.com/', '0;url=http://exemplo.com/']]) assert.equal(sai('Refresh', de), para);
  assert.equal(sai('Link', '<http://localhost:5000/a>; rel=next, </b>; rel=preload, <http://exemplo.com/c>; rel=x'), '</a>; rel=next, </b>; rel=preload, <http://exemplo.com/c>; rel=x'); assert.equal(sai('Content-Location', '//localhost:5000/x'), '/x');
  assert.equal(cookieDoApp('__Host-painel_sessao=x; Path=/; Secure'), null); assert.equal(cookieDoApp('CF_Authorization=x'), null); assert.equal(cookieDoApp('cf_outro=x'), 'cf_outro=x');
  assert.equal(cookieDoApp('a=1; domain = .exemplo.com; Secure'), 'a=1; Secure'); assert.equal(cookieDoApp('a=1;DOMAIN=x;path=/'), 'a=1; path=/'); assert.equal(cookieDoApp('PAINEL_SESSAO=x'), null); assert.equal(cookieDoApp('=painel_sessao=x'), null); assert.equal(cookieDoApp('solto'), null); assert.equal(cookieDoApp('__Secure-Revy=1'), null);
  const para = cabecalhosParaOApp(['Host', 'app.exemplo.com', 'Origin', 'https://app.exemplo.com', 'Referer', 'https://app.exemplo.com', 'Cookie', 'painel_sessao=1', 'Expect', '100-continue', 'Accept', '*/*'], { fora: 'https://app.exemplo.com', porta: 5000 });
  assert.deepEqual(para, ['Host', 'localhost:5000', 'Origin', 'http://localhost:5000', 'Referer', 'http://localhost:5000', 'Accept', '*/*']);
  assert.deepEqual(cabecalhosParaFora(['Connection', 'keep-alive, X-Um', 'X-Um', '1', 'Transfer-Encoding', 'chunked', 'Vary', 'a', 'Vary', 'b'], { porta: 1 }), ['Vary', 'a', 'Vary', 'b']);
});

test('fluxo passa pedaço a pedaço nos dois sentidos, e fechar a aba solta o app', async (t) => {
  const { app, porta, entrar } = await montar(t), cookie = await entrar(); let chegou = '';
  const p = request({ host: '127.0.0.1', port: porta, path: '/fluxo', headers: { host: `127.0.0.1:${porta}`, cookie }, agent: false }, (r) => { r.setEncoding('utf8'); r.on('data', (d) => { chegou += d; }); r.on('error', () => {}); }); p.on('error', () => {}); p.end();
  await espera(() => chegou === 'data: 1\n\n'); app.visto.fluxo.write('data: 2\n\n'); await espera(() => chegou.endsWith('data: 2\n\n'));
  p.destroy(); await espera(() => app.visto.abortados === 1);
  // Subida sem tamanho: o primeiro pedaço chega antes de o último sair.
  let status; const s = request({ host: '127.0.0.1', port: porta, path: '/subida', method: 'DELETE', headers: { host: `127.0.0.1:${porta}`, cookie, 'transfer-encoding': 'chunked' }, agent: false }, (r) => { status = r.statusCode; r.resume(); });
  s.write('abc'); await espera(() => app.visto.corpos.length === 1); s.end('de'); await espera(() => status === 200); assert.equal(app.visto.corpos.reduce((a, b) => a + b), 5);
});

test('o app que cai: página simples; no meio da resposta, a conexão cai junto; um pedido ruim não derruba a porta', async (t) => {
  const { app, mundo, porta, entrar } = await montar(t), cookie = await entrar(), headers = { cookie };
  const r = await pedir(porta, '/cai', { headers }); assert.equal(r.status, 502); assert.match(r.texto, /O app fechou/);
  // Pela Cloudflare um 502 perderia a página (status-na-cloudflare.mjs).
  const cf = await pedir(porta, '/cai', { headers: { ...headers, 'cf-ray': 'a-GRU' } }); assert.equal(cf.status, 500); assert.match(cf.texto, /O app fechou/);
  await assert.rejects(pedir(porta, '/pela-metade', { headers }));
  mundo.alvo.porta = 1; assert.equal((await pedir(porta, '/x', { headers })).status, 502); mundo.alvo.porta = app.porta;
  await cru(porta, 'nada disso é http\r\n\r\n'); assert.equal((await pedir(porta, '/x', { headers })).texto, 'app:/x');
});

// Um app que responde o que quiser, byte a byte.
function appTorto(t, respostas) {
  const s = createTcp((c) => { c.on('error', () => {}); let x = ''; c.on('data', (d) => { x += d; const caminho = /^\w+ (\S+) /.exec(x)?.[1]; if (x.includes('\r\n\r\n')) c.end(respostas[caminho], 'latin1'); }); });
  return new Promise((ok) => s.listen(0, '127.0.0.1', () => { t.after(() => s.close()); ok(s.address().port); }));
}
test('a resposta torta do app vira 502, e o painel continua de pé', { timeout: 20_000 }, async (t) => {
  const { mundo, porta, entrar } = await montar(t), headers = { cookie: await entrar() }, resto = 'Content-Length: 2\r\n\r\noi';
  const tortas = { '/razao': `HTTP/1.1 200 O\x01K\r\n${resto}`, '/del': `HTTP/1.1 200 O\x7fK\r\n${resto}`, '/099': `HTTP/1.1 099 x\r\n${resto}`, '/000': `HTTP/1.1 000 x\r\n${resto}`, '/101': 'HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n', '/101-seco': 'HTTP/1.1 101 x\r\n\r\n', '/valor': `HTTP/1.1 200 OK\r\nX: a\x01b\r\n${resto}`, '/lixo': 'nada disso é http\r\n\r\n' };
  const doApp = mundo.alvo.porta; mundo.alvo.porta = await appTorto(t, tortas);
  // A frase que o app põe no status não passa: com ela torta, a resposta é boa e sai com a de sempre.
  for (const c of ['/razao', '/del']) { const r = await pedir(porta, c, { headers }); assert.deepEqual([r.status, r.texto], [200, 'oi'], c); }
  for (const c of ['/099', '/000', '/101', '/101-seco', '/valor', '/lixo']) { const r = await pedir(porta, c, { headers }); assert.equal(r.status, 502, c); assert.match(r.texto, /O app fechou/); }
  mundo.alvo.porta = doApp; assert.equal((await pedir(porta, '/x', { headers })).texto, 'app:/x');
});

test('a sessão do dono acabou: o fluxo e o WebSocket abertos caem sozinhos, e o bilhete que não chega inteiro perde a vez', { timeout: 20_000 }, async (t) => {
  const { app, mundo, porta, casa, entrar } = await montar(t, { conferirMs: 40, lerMs: 150 }), cookie = await entrar(); let chegou = '', caiu = false;
  const p = request({ host: '127.0.0.1', port: porta, path: '/fluxo', headers: { host: casa, cookie }, agent: false }, (r) => { r.setEncoding('utf8'); r.on('data', (d) => { chegou += d; }); r.on('error', () => {}); r.on('close', () => { caiu = true; }); }); p.on('error', () => {}); p.end();
  let aberto = false; const ws = cru(porta, `GET /ws HTTP/1.1\r\nHost: ${casa}\r\nOrigin: http://${casa}\r\nCookie: ${cookie}\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n`, (x) => { aberto = x.endsWith('ola'); return false; });
  await espera(() => aberto && chegou); await new Promise((ok) => setTimeout(ok, 200)); assert.equal(caiu, false, 'com a sessão valendo, fica');
  // Ninguém escreve nada: quem corta é a conferência.
  mundo.sessao = false; await espera(() => caiu); assert.match(await ws, /ola$/); await espera(() => app.visto.abortados === 1 && app.visto.wsFechou);
  const ini = Date.now(); await cru(porta, `POST /__revy/entrar HTTP/1.1\r\nHost: ${casa}\r\nOrigin: http://${casa}\r\nContent-Type: application/json\r\nContent-Length: 100\r\n\r\n{"bil`); assert.ok(Date.now() - ini < 5000);
});

test('WebSocket: passa nos dois sentidos com os cabeçalhos limpos, recusa outro site, e cai quando o app fecha', async (t) => {
  const { app, p, porta, entrar } = await montar(t), cookie = await entrar(), mao = (c, origem, extra = '') => `GET ${c} HTTP/1.1\r\nHost: 127.0.0.1:${porta}\r\nOrigin: ${origem}\r\nCookie: painel_sessao=segredo; ${cookie}; a=1\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n${extra}`;
  assert.match(await cru(porta, mao('/ws', 'http://mal.com')), /^HTTP\/1\.1 403 /); assert.equal(app.visto.ws, undefined);
  assert.match(await cru(porta, mao('/nao', `http://127.0.0.1:${porta}`)), /^HTTP\/1\.1 404 /);
  const t1 = await cru(porta, mao('/ws', `http://127.0.0.1:${porta}`), (x, s) => { if (x.endsWith('ola')) s.write('oi'); return x.endsWith('eco:oi'); });
  assert.match(t1, /^HTTP\/1\.1 101 /); assert.match(t1, /Sec-WebSocket-Accept: s3pPLMBiTxaQ9kYGzzhZRbK\+xOo=/); assert.doesNotMatch(t1, /painel_sessao/);
  assert.deepEqual([app.visto.ws.host, app.visto.ws.origin, app.visto.ws.cookie], [`127.0.0.1:${porta}`, `http://127.0.0.1:${porta}`, 'a=1']); await espera(() => app.visto.wsFechou);
  let aberto = false; const caiu = cru(porta, mao('/ws', `http://127.0.0.1:${porta}`), (x) => { aberto = x.endsWith('ola'); return false; }); await espera(() => aberto);
  p.esquecer('a1'); assert.match(await caiu, /ola$/); assert.equal((await pedir(porta, '/x', { headers: { cookie } })).status, 401, 'esquecido: o cookie daquela abertura não vale mais');
});

test('service worker não entra; trocar de app limpa o que o anterior guardou, sem mexer em cookie do painel', async (t) => {
  const { mundo, p, porta, casa, trocar } = await montar(t, { dominio: 'app.exemplo.com', dominioDoPainel: 'exemplo.com' });
  const primeira = await trocar(p.endereco({ origem: `http://${casa}` })); assert.equal(primeira.headers['clear-site-data'], '"cache", "storage"');
  const cookie = primeira.headers['set-cookie'].map((c) => c.split(';')[0]).join('; ');
  assert.equal((await pedir(porta, '/sw.js', { headers: { cookie, 'service-worker': 'script' } })).status, 403);
  assert.equal((await trocar(p.endereco({ origem: `http://${casa}` }), { cookie })).headers['clear-site-data'], undefined, 'o mesmo app: o que ele guardou fica');
  // O app põe por JavaScript um segundo `revy_app_de`, com o nome do próximo: dois não provam nada.
  const esperado = /revy_app_de=[^;]+/.exec(cookie)[0];
  for (const c of [`${cookie}; revy_app_de=chute`, `revy_app_de=chute; ${cookie}`, `${cookie}; ${esperado}`, cookie.replace(esperado, 'revy_app_de=chute')]) assert.ok((await trocar(p.endereco({ origem: `http://${casa}` }), { cookie: c })).headers['clear-site-data'], c);
  mundo.alvo = { ...mundo.alvo, id: 'b1', chave: 'acme__blog' };
  const local = await trocar(p.endereco({ origem: `http://${casa}` }), { cookie: `${cookie}; sessionid=1` }); assert.equal(local.headers['clear-site-data'], '"cache", "storage"'); assert.equal(local.headers['set-cookie'].length, 2, 'em localhost o cookie pode ser de outro programa');
  // No domínio: https, cookie __Host-, e os do app anterior saem um a um.
  const dom = await trocar(p.endereco(p.onde({ host: 'exemplo.com', local: false })), { host: 'app.exemplo.com', origem: 'https://app.exemplo.com', cookie: 'sessionid=1; painel_sessao=2; __Host-painel_sessao=3; CF_Authorization=4' });
  assert.equal(dom.status, 200); assert.match(dom.headers['set-cookie'][0], new RegExp(`^${COOKIE_DO_APP_HTTPS}=[\\w-]{43}; Path=/; HttpOnly; SameSite=Lax; Secure$`));
  assert.deepEqual(dom.headers['set-cookie'].slice(2), ['sessionid=; Path=/; Max-Age=0; Secure']); assert.doesNotMatch(dom.headers['clear-site-data'], /cookies|\*/);
  const dentro = dom.headers['set-cookie'][0].split(';')[0], eco = JSON.parse((await pedir(porta, '/eco', { host: 'app.exemplo.com', headers: { cookie: dentro, origin: 'https://app.exemplo.com' } })).texto);
  assert.deepEqual([eco.headers.host, eco.headers.origin], [`localhost:${mundo.alvo.porta}`, `http://localhost:${mundo.alvo.porta}`]); assert.equal((await pedir(porta, '/eco', { host: casa, headers: { cookie: dentro } })).status, 401, 'o cookie do domínio não vale no nome local');
});

test('o endereço do app nunca é o do painel, e o que falta tem nome', async (t) => {
  const { p, porta } = await montar(t);
  assert.deepEqual(p.onde({ host: 'localhost:8787', local: true }), { origem: `http://127.0.0.1:${porta}`, nome: `127.0.0.1:${porta}` }); assert.deepEqual(p.onde({ host: '127.0.0.1:8787', local: true }), { origem: `http://localhost:${porta}`, nome: `localhost:${porta}` }); assert.equal(p.onde({ host: '[::1]:8787', local: true }).origem, `http://localhost:${porta}`);
  assert.deepEqual(p.onde({ host: 'exemplo.com', local: false }), { falta: 'dominio' });
  const comum = { alvo: () => null, dominioDoPainel: 'exemplo.com' }, igual = criarPortaDosApps({ ...comum, dominio: 'exemplo.com' }), docker = criarPortaDosApps({ ...comum, dominio: 'app.exemplo.com', portaDeFora: 9001 }), cheia = criarPortaDosApps(comum);
  for (const x of [igual, docker, cheia]) t.after(() => x.fechar());
  await igual.escutar(0); assert.deepEqual(igual.onde({ host: 'exemplo.com', local: false }), { falta: 'dominio' }, 'o nome do painel não serve');
  await docker.escutar(0); assert.deepEqual(docker.onde({ host: 'localhost:8080', local: true }), { origem: 'http://127.0.0.1:9001', nome: '127.0.0.1:9001' }); assert.deepEqual(docker.onde({ host: 'exemplo.com', local: false }), { origem: 'https://app.exemplo.com', nome: null });
  // Porta ocupada: não derruba o painel, diz, e tenta de novo depois.
  const dona = createTcp(); await new Promise((ok) => dona.listen(0, '127.0.0.1', ok)); const ocupada = dona.address().port; t.mock.method(console, 'error', () => {});
  assert.equal(await cheia.escutar(ocupada), false); assert.deepEqual(cheia.onde({ host: 'localhost:8787', local: true }), { falta: 'porta', porta: ocupada });
  await new Promise((ok) => dona.close(ok)); assert.equal(await cheia.escutar(ocupada), true); assert.equal(cheia.onde({ host: 'localhost', local: true }).origem, `http://127.0.0.1:${ocupada}`);
});
