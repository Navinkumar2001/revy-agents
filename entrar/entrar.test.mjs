// O endereço do meio: para onde ele aceita devolver, a página que confirma o painel e o que ele se recusa a entregar.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { criarEntrar, lerVolta, nonceDe } from './entrar.mjs';
import { ARQUIVOS, DO_PAINEL } from './montar.mjs';
import { MARCA } from './paginas.mjs';
import { CLIENTE_PADRAO, ENTRADA_PADRAO, nonceDe as nonceDoPainel } from '../site/servidor/google-login.mjs';

const ENTRAR = 'https://entrar.exemplo.com', CLIENTE = 'cliente.apps.googleusercontent.com', FIM = '/entrar/google/retorno';
const LOCAL = `http://localhost:8787${FIM}`, PAINEL = `https://painel.exemplo.com${FIM}`, ESTADO = 'e'.repeat(43), DESAFIO = 'd'.repeat(43);
const atender = criarEntrar({ cliente: CLIENTE });
const ler = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');
const ida = (mais = {}) => new URLSearchParams({ volta: LOCAL, estado: ESTADO, desafio: DESAFIO, idioma: 'pt', ...mais });
const ir = (mais, cabecalhos = {}) => atender(new Request(`${ENTRAR}/google?${ida(mais)}`, { headers: cabecalhos }));
const postar = (caminho, campos, cabecalhos = {}) => atender(new Request(ENTRAR + caminho, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', ...cabecalhos }, body: String(campos) }));
const b64 = (o) => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');
const nonce = (volta, desafio = DESAFIO) => createHash('sha256').update(`${volta}\n${desafio}`).digest('base64url');
const token = (dados) => `${b64({ alg: 'RS256' })}.${b64(dados)}.${b64('assinatura')}`;
const RUINS = [
  '', 'x', '//painel.com' + FIM, `http://painel.exemplo.com${FIM}`, `http://192.168.0.2:8787${FIM}`, `http://0.0.0.0:8787${FIM}`, `http://localhost.exemplo.com${FIM}`, `http://127.0.0.2${FIM}`, `http://[::2]${FIM}`,
  `ftp://painel.com${FIM}`, `javascript:alert(1)//${FIM}`, `data:text/html,x${FIM}`, `HTTPS://painel.com${FIM}`, `https://Painel.com${FIM}`, `https:/painel.com${FIM}`, `https:painel.com${FIM}`, `https:\\\\painel.com${FIM}`,
  `https://eu@painel.com${FIM}`, `https://eu:senha@painel.com${FIM}`, `https://painel.com@outro.com${FIM}`, `https://painel.com\\@outro.com${FIM}`, `https://painel.com\\${FIM}`, `https://@painel.com${FIM}`,
  `https://painel.com.${FIM}`, `http://localhost.:8787${FIM}`, `https://painel.com:443${FIM}`, `http://localhost:80${FIM}`, `https://painel.com:0443${FIM}`, `https://painel.com:${FIM}`, `http://127.1:8787${FIM}`, `http://2130706433:8787${FIM}`, `http://0x7f.0.0.1${FIM}`,
  `https://painel.com${FIM}/`, `https://painel.com/${FIM}`, `https://painel.com${FIM}?a=1`, `https://painel.com${FIM}?`, `https://painel.com${FIM}#a`, `https://painel.com${FIM}#`, 'https://painel.com/entrar%2Fgoogle/retorno', 'https://painel.com/entrar/google/%72etorno', 'https://painel.com/x/../entrar/google/retorno',
  'https://painel.com/entrar/google', 'https://painel.com/', 'https://painel.com', ` https://painel.com${FIM}`, `https://painel.com${FIM} `, `https://pai\tnel.com${FIM}`, `https://pai\nnel.com${FIM}`, `https://painel.com${FIM}\n`, `https://páinel.com${FIM}`, `https://painel%2ecom${FIM}`, `https://painel.com%00${FIM}`,
  `https://${'a'.repeat(63)}.${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(63)}.${'e'.repeat(30)}.com${FIM}`, `https://painel.com:99999${FIM}`,
];

test('a volta: https em qualquer lugar, http só neste computador, e escrita só do jeito do navegador', () => {
  for (const boa of [LOCAL, PAINEL, `http://127.0.0.1:9000${FIM}`, `http://[::1]:8787${FIM}`, `http://localhost${FIM}`, `https://painel.com:8443${FIM}`, `https://xn--pinel-0ta.com${FIM}`]) assert.equal(lerVolta(boa)?.href, boa, boa);
  for (const ruim of [...RUINS, null, undefined, 1, {}, ['https://painel.com']]) assert.equal(lerVolta(ruim), null, String(ruim));
});

test('a ida com qualquer coisa fora do lugar não chega ao Google', async () => {
  for (const mudar of [...RUINS.map((volta) => ({ volta })), { estado: 'curto' }, { estado: `${'e'.repeat(42)}=` }, { estado: 'e'.repeat(44) }, { desafio: '' }, { desafio: `${'d'.repeat(42)} ` }]) {
    const r = await ir(mudar); assert.equal(r.status, 400, JSON.stringify(mudar)); assert.equal(r.headers.get('location'), null); assert.ok(!(await r.text()).includes('accounts.google.com'));
  }
  assert.equal((await criarEntrar({ cliente: '' })(new Request(`${ENTRAR}/google?${ida()}`))).status, 503, 'sem cliente');
  assert.equal((await atender(new Request(`http://entrar.exemplo.com/google?${ida()}`))).status, 400, 'sem https');
});

test('painel deste computador: direto ao Google, com o token preso ao endereço e à entrada', async () => {
  const r = await ir(); assert.equal(r.status, 302);
  const url = new URL(r.headers.get('location')), q = Object.fromEntries(url.searchParams);
  assert.equal(url.origin + url.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.deepEqual(JSON.parse(Buffer.from(q.state, 'base64url')), { volta: LOCAL, estado: ESTADO, desafio: DESAFIO }); delete q.state;
  assert.deepEqual(q, { client_id: CLIENTE, redirect_uri: `${ENTRAR}/google/retorno`, response_type: 'id_token', response_mode: 'form_post', scope: 'openid email', prompt: 'select_account', nonce: nonce(LOCAL) });
  assert.equal(await nonceDe(LOCAL, DESAFIO), nonceDoPainel(LOCAL, DESAFIO), 'a conta é a mesma dos dois lados');
});

test('painel na internet: a primeira vez mostra o endereço e pede um clique; depois vai direto', async () => {
  const r = await ir({ volta: PAINEL }), html = await r.text(); assert.equal(r.status, 200); assert.equal(r.headers.get('set-cookie'), null);
  assert.match(html, /<h1>Entrar em <span class="painel">painel\.exemplo\.com<\/span><\/h1>/); assert.match(html, /<form method="post" action="\/google">/); assert.doesNotMatch(html, /accounts\.google\.com|http-equiv/);
  assert.match(await (await ir({ volta: PAINEL, idioma: 'en' })).text(), /Sign in to <span class="painel">painel\.exemplo\.com/);
  const sim = await postar('/google', ida({ volta: PAINEL }), { origin: ENTRAR }), indo = await sim.text(); assert.equal(sim.status, 200);
  const alvo = /http-equiv="refresh" content="0;url=([^"]+)"/.exec(indo)[1].replace(/&#38;/g, '&'); assert.equal(new URL(alvo).searchParams.get('nonce'), nonce(PAINEL));
  assert.match(sim.headers.get('set-cookie'), /^__Host-paineis=[\w-]{16}; HttpOnly; Secure; SameSite=None; Path=\/; Max-Age=\d+$/); assert.doesNotMatch(sim.headers.get('set-cookie'), /Domain/);
  const cookie = sim.headers.get('set-cookie').split(';')[0];
  assert.equal((await ir({ volta: PAINEL }, { cookie })).status, 302);
  // Só aquele: outro nome, outra porta ou um cookie inventado perguntam de novo.
  for (const [volta, c] of [[`https://outro.com${FIM}`, cookie], [`https://painel.exemplo.com:8443${FIM}`, cookie], [PAINEL, '__Host-paineis=inventado'], [PAINEL, `outro${cookie}`]]) assert.equal((await ir({ volta }, { cookie: c })).status, 200, volta);
});

test('o sim só vale vindo da nossa página, e o cookie não cresce sem fim', async () => {
  for (const cabecalhos of [{}, { origin: 'https://ruim.com' }, { origin: 'null' }, { origin: 'null', 'sec-fetch-site': 'cross-site' }, { origin: 'null', 'sec-fetch-site': 'same-site' }, { origin: 'https://ruim.com', 'sec-fetch-site': 'same-origin' }]) {
    const r = await postar('/google', ida({ volta: PAINEL }), cabecalhos); assert.equal(r.status, 403, JSON.stringify(cabecalhos)); assert.equal(r.headers.get('set-cookie'), null);
  }
  assert.equal((await ir({ volta: PAINEL, confirmar: 'sim' })).status, 200, 'por GET não há sim');
  const nossa = { origin: 'null', 'sec-fetch-site': 'same-origin' };
  assert.equal((await postar('/google', ida({ volta: 'https://eu@painel.com' + FIM }), nossa)).status, 400);
  assert.equal((await postar('/google', `${ida({ volta: PAINEL })}&x=${'a'.repeat(20_000)}`, nossa)).status, 400);
  let cookie = '';
  for (let i = 0; i < 25; i++) cookie = (await postar('/google', ida({ volta: `https://p${i}.com${FIM}` }), { ...nossa, cookie })).headers.get('set-cookie').split(';')[0];
  assert.equal(cookie.split('.').length, 20); assert.equal((await ir({ volta: `https://p24.com${FIM}` }, { cookie })).status, 302); assert.equal((await ir({ volta: `https://p0.com${FIM}` }, { cookie })).status, 200);
});

// O navegador que já disse sim ao painel: a volta só vale nele.
const marcaPara = async (volta) => (await postar('/google', ida({ volta }), { origin: ENTRAR })).headers.get('set-cookie').split(';')[0];
const VISTO = await marcaPara(PAINEL), devolver = (campos, cabecalhos = {}) => postar('/google/retorno', campos, { origin: 'https://accounts.google.com', cookie: VISTO, ...cabecalhos });
const estadoDe = (mais = {}) => b64({ volta: PAINEL, estado: ESTADO, desafio: DESAFIO, ...mais });
test('a volta entrega o token ao painel dele, depois do #', async () => {
  const id_token = token({ nonce: nonce(PAINEL), email: 'ana@exemplo.com' }), r = await devolver(new URLSearchParams({ id_token, state: estadoDe() }));
  assert.equal(r.status, 303); const url = new URL(r.headers.get('location')); assert.equal(url.origin + url.pathname + url.search, PAINEL);
  assert.deepEqual(Object.fromEntries(new URLSearchParams(url.hash.slice(1))), { id_token, estado: ESTADO });
  for (const [error, erro] of [['access_denied', 'cancelou'], ['server_error', 'falhou'], ['<script>', 'falhou']]) assert.equal((await devolver(new URLSearchParams({ error, state: estadoDe() }))).headers.get('location'), `${PAINEL}#erro=${erro}&estado=${ESTADO}`);
  // No próprio computador não há o que confirmar.
  const local = await devolver(new URLSearchParams({ id_token: token({ nonce: nonce(LOCAL) }), state: estadoDe({ volta: LOCAL }) }), { cookie: '' }); assert.equal(local.status, 303); assert.ok(local.headers.get('location').startsWith(`${LOCAL}#`));
});

// O link do Google qualquer um sabe montar: quem chega à volta sem ter confirmado o painel aqui não entrega o email a ninguém.
test('a volta para um painel que este navegador não confirmou não entrega nada', async () => {
  const id_token = token({ nonce: nonce(PAINEL), email: 'ana@exemplo.com' }), outro = await marcaPara(`https://outro.com${FIM}`);
  for (const cookie of ['', '__Host-paineis=inventado', outro, `outro${VISTO}`]) for (const campos of [{ id_token }, { error: 'access_denied' }]) {
    const r = await devolver(new URLSearchParams({ ...campos, state: estadoDe() }), { cookie }); assert.equal(r.status, 400, cookie); assert.equal(r.headers.get('location'), null); assert.doesNotMatch(await r.text(), /painel\.exemplo\.com/);
  }
  assert.equal((await devolver(new URLSearchParams({ id_token, state: estadoDe() }), { cookie: `x=1; ${VISTO}` })).status, 303);
});

test('o token de um painel não chega a outro, nem o de outra entrada, nem com o state mexido', async () => {
  const recusada = async (campos, nome) => { const r = await devolver(new URLSearchParams(campos)); assert.equal(r.status, 400, nome); assert.equal(r.headers.get('location'), null, nome); };
  await recusada({ id_token: token({ nonce: nonce(`https://vitima.com${FIM}`) }), state: estadoDe() }, 'pedido direto ao Google para o painel B, entregue no A');
  await recusada({ id_token: token({ nonce: nonce(PAINEL, 'x'.repeat(43)) }), state: estadoDe() }, 'outro desafio');
  for (const dados of [{}, { nonce: null }, { nonce: [nonce(PAINEL)] }]) await recusada({ id_token: token(dados), state: estadoDe() }, JSON.stringify(dados));
  for (const ruim of ['', 'x', 'a.b.c', `${token({ nonce: nonce(PAINEL) })}.x`, `${token({ nonce: nonce(PAINEL) })}#`, `a.${b64('x'.repeat(9000))}.c`]) await recusada({ id_token: ruim, state: estadoDe() }, ruim.slice(0, 40));
  await recusada({ state: estadoDe() }, 'sem token');
  const bom = token({ nonce: nonce(PAINEL) });
  for (const volta of RUINS) { await recusada({ id_token: token({ nonce: nonce(volta) }), state: estadoDe({ volta }) }, volta); await recusada({ error: 'access_denied', state: estadoDe({ volta }) }, volta); }
  for (const state of ['', 'x', '%%%', b64('não é json'), b64('null'), b64('[]'), b64('"x"'), estadoDe({ estado: 'curto' }), estadoDe({ desafio: 1 }), estadoDe({ mais: 1 }), b64({ volta: PAINEL, estado: ESTADO }), 'A'.repeat(2000)]) await recusada({ id_token: bom, state }, state.slice(0, 40));
  assert.equal((await devolver(JSON.stringify({ id_token: bom, state: estadoDe() }), { 'content-type': 'application/json' })).status, 400);
  assert.equal((await devolver(`${new URLSearchParams({ id_token: bom, state: estadoDe() })}&x=${'a'.repeat(20_000)}`)).status, 400);
});

test('a volta por GET nunca redireciona: o que estivesse depois do # iria junto', async () => {
  const r = await atender(new Request(`${ENTRAR}/google/retorno?${new URLSearchParams({ error: 'access_denied', state: estadoDe() })}`));
  assert.equal(r.status, 405); assert.equal(r.headers.get('location'), null); assert.equal(r.headers.get('allow'), 'POST');
  assert.equal((await atender(new Request(`${ENTRAR}/constructor`))).status, 404); assert.equal((await atender(new Request(`${ENTRAR}/google`, { method: 'DELETE' }))).status, 405);
});

test('toda resposta leva os cabeçalhos duros, e nenhuma página tem script', async () => {
  const respostas = [await ir(), await ir({ volta: PAINEL }), await ir({ volta: 'x' }), await postar('/google', ida({ volta: PAINEL }), { origin: ENTRAR }), await devolver(new URLSearchParams({ error: 'x', state: estadoDe() })), await postar('/google/retorno', new URLSearchParams({ error: 'x', state: estadoDe() })), await atender(new Request(`${ENTRAR}/nada`))];
  for (const r of respostas) {
    assert.match(r.headers.get('content-security-policy'), /default-src 'none'.*form-action 'self'.*frame-ancestors 'none'/); assert.equal(r.headers.get('cache-control'), 'no-store'); assert.equal(r.headers.get('referrer-policy'), 'no-referrer'); assert.equal(r.headers.get('x-frame-options'), 'DENY'); assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.doesNotMatch(await r.text(), /<script|javascript:|\son\w+=/i);
  }
  const estranho = await (await ir({ volta: `https://painel.com${FIM}`, idioma: '"><script>' }, { 'accept-language': 'pt-BR,pt;q=0.9' })).text(); assert.doesNotMatch(estranho, /<script/); assert.match(estranho, /lang="pt-BR"/);
});

test('o que se publica: sem registro, sem rota, com a cara e o cliente do painel', () => {
  const conf = JSON.parse(ler('wrangler.jsonc').replace(/^\s*\/\/.*$/gm, ''));
  assert.equal(conf.name, 'revy-entrar'); assert.equal(conf.observability.enabled, false); assert.equal(conf.workers_dev, false); assert.equal(conf.preview_urls, false); assert.ok(!('routes' in conf) && !('route' in conf));
  assert.equal(conf.vars.CLIENTE, CLIENTE_PADRAO, 'o cliente é o mesmo nos dois lugares'); assert.equal(new URL(ENTRADA_PADRAO).protocol, 'https:');
  for (const f of ['entrar.mjs', 'paginas.mjs', 'worker.mjs']) assert.doesNotMatch(ler(f), /console\.|from ['"](?!\.\/)/, f);
  for (const a of ARQUIVOS) assert.ok(existsSync(join(DO_PAINEL, a)), a);
  const css = ler('../site/publico/entrar.css'); for (const [, a] of css.matchAll(/url\(\/([^)]+)\)/g)) assert.ok(ARQUIVOS.includes(a), `entrar.css usa ${a}`);
  assert.ok(ler('../site/publico/entrar.html').includes(MARCA), 'o logotipo é o da tela de entrar');
});

test('os links que o Google mostra: o site e a política de privacidade, na língua de quem chega', async () => {
  const vai = async (caminho, lingua) => { const r = await atender(new Request(`${ENTRAR}${caminho}`, { headers: { 'accept-language': lingua } })); return `${r.status} ${r.headers.get('location')}`; };
  assert.match(await vai('/', 'pt-BR'), /^302 https:\/\/revyapp\.com\.br\/$/); assert.match(await vai('/', 'en-US'), /^302 https:\/\/revyapp\.com\.br\/en\/$/);
  assert.match(await vai('/privacidade', 'pt-BR'), /PRIVACY\.pt\.md$/); assert.match(await vai('/privacidade', 'en-US'), /PRIVACY\.md$/);
  assert.equal((await atender(new Request(`${ENTRAR}/privacidade`, { method: 'POST' }))).status, 404);
});
