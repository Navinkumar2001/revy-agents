import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, statSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { descobrir, iniciarLogin, trocarCodigo, renovar, gravarConexao, lerConexao, temConexao, arquivoConexao } from './mcp-login.mjs';

const resp = (corpo, { status = 200, cab = {} } = {}) => ({ ok: status < 300, status, headers: new Headers(cab), json: async () => corpo, text: async () => JSON.stringify(corpo) });
function servidorFalso({ registro = true, semOauth } = {}) {
  const chamadas = [];
  const buscar = async (url, o = {}) => {
    chamadas.push([url, o]);
    if (url === 'https://mcp.app.test/mcp') return semOauth ? resp({}, { status: semOauth }) : resp({}, { status: 401, cab: { 'www-authenticate': 'Bearer resource_metadata="https://mcp.app.test/.well-known/oauth-protected-resource"' } });
    if (url === 'https://mcp.app.test/.well-known/oauth-protected-resource') return resp({ resource: 'https://mcp.app.test/mcp', authorization_servers: ['https://auth.app.test'] });
    if (url === 'https://auth.app.test/.well-known/oauth-authorization-server') return resp({}, { status: 404 });
    if (url === 'https://auth.app.test/.well-known/openid-configuration') return resp({ authorization_endpoint: 'https://auth.app.test/authorize', token_endpoint: 'https://auth.app.test/token', ...(registro ? { registration_endpoint: 'https://auth.app.test/register' } : {}) });
    if (url === 'https://auth.app.test/register') return resp({ client_id: 'cli-1' }, { status: 201 });
    if (url === 'https://auth.app.test/token') { const c = new URLSearchParams(o.body); return resp(c.get('grant_type') === 'refresh_token' ? { access_token: 'A2', expires_in: 3600 } : { access_token: 'A1', refresh_token: 'R1', expires_in: 3600 }); }
    return resp({}, { status: 404 });
  };
  return { buscar, chamadas };
}

test('descoberta, registro dinâmico e PKCE S256 com state e resource', async () => {
  const { buscar, chamadas } = servidorFalso();
  const l = await iniciarLogin({ url: 'https://mcp.app.test/mcp', redirect: 'http://127.0.0.1:8787/api/fontes/retorno', buscar });
  const u = new URL(l.url), q = u.searchParams;
  assert.equal(u.origin + u.pathname, 'https://auth.app.test/authorize');
  assert.equal(q.get('code_challenge_method'), 'S256');
  assert.equal(q.get('code_challenge'), createHash('sha256').update(l.pendente.verifier).digest('base64url'));
  assert.equal(q.get('state'), l.pendente.state); assert.equal(q.get('resource'), 'https://mcp.app.test/mcp'); assert.equal(q.get('client_id'), 'cli-1');
  assert.equal(q.get('redirect_uri'), 'http://127.0.0.1:8787/api/fontes/retorno');
  const reg = JSON.parse(chamadas.find(c => c[0].endsWith('/register'))[1].body);
  assert.deepEqual(reg.redirect_uris, ['http://127.0.0.1:8787/api/fontes/retorno']);
});

test('sem 401 não há OAuth; sem registro dinâmico pede token', async () => {
  assert.deepEqual(await descobrir({ url: 'https://mcp.app.test/mcp', buscar: servidorFalso({ semOauth: 200 }).buscar }), { oauth: false, aberto: true });
  assert.equal((await descobrir({ url: 'https://mcp.app.test/mcp', buscar: servidorFalso({ semOauth: 403 }).buscar })).aberto, false);
  await assert.rejects(descobrir({ url: 'https://mcp.app.test/mcp', buscar: servidorFalso({ registro: false }).buscar }), /token/);
  await assert.rejects(descobrir({ url: 'http://mcp.app.test/mcp' }), /https/);
});

test('troca do código e renovação com refresh_token; tokens ficam em arquivo 0600', async () => {
  const { buscar, chamadas } = servidorFalso();
  const l = await iniciarLogin({ url: 'https://mcp.app.test/mcp', redirect: 'http://127.0.0.1:1/r', buscar });
  const c = await trocarCodigo({ pendente: l.pendente, code: 'COD', buscar, agora: () => 1000 });
  const corpo = new URLSearchParams(chamadas.findLast(x => x[0].endsWith('/token'))[1].body);
  assert.equal(corpo.get('code_verifier'), l.pendente.verifier); assert.equal(corpo.get('grant_type'), 'authorization_code'); assert.equal(corpo.get('resource'), 'https://mcp.app.test/mcp');
  assert.deepEqual([c.access, c.refresh, c.expira], ['A1', 'R1', 3_601_000]);
  const raiz = mkdtempSync(join(tmpdir(), 'conexao-'));
  gravarConexao(raiz, 'app', c);
  const info = statSync(arquivoConexao(raiz, 'app'));
  assert.ok(info.isFile());
  if (process.platform !== 'win32') assert.equal(info.mode & 0o777, 0o600);
  assert.ok(temConexao(raiz, 'app')); assert.ok(!temConexao(raiz, '../x'));
  const n = await renovar({ conexao: lerConexao(raiz, 'app'), buscar, agora: () => 2000 });
  assert.deepEqual([n.access, n.refresh, n.expira], ['A2', 'R1', 3_602_000]);
  await assert.rejects(renovar({ conexao: { ...c, refresh: undefined }, buscar }), /Entre de novo/);
  assert.ok(!readFileSync(arquivoConexao(raiz, 'app'), 'utf8').includes('code_verifier'));
});

test('o que o servidor do app indica nunca leva o painel para dentro da máquina ou da rede', async () => {
  const URL_APP = 'https://mcp.app.test/mcp', dentro = u => !/\.app\.test$/.test(new URL(u).hostname);
  const app = ({ metadados = 'https://mcp.app.test/pr', auth = 'https://auth.app.test', registro = 'https://auth.app.test/reg', token = 'https://auth.app.test/token', desvia }) => {
    const pedidos = [];
    const buscar = async (url, o = {}) => {
      pedidos.push(url);
      if (url === desvia) return resp({}, { status: 307, cab: { location: 'http://127.0.0.1:8787/api' } });
      if (url === URL_APP) return resp({}, { status: 401, cab: { 'www-authenticate': `Bearer resource_metadata="${metadados}"` } });
      if (url.endsWith('/pr')) return resp({ resource: URL_APP, authorization_servers: [auth] });
      if (url.includes('/.well-known/oauth-authorization-server')) return resp({ authorization_endpoint: 'https://auth.app.test/a', token_endpoint: token, registration_endpoint: registro });
      if (url === registro) return resp({ client_id: 'c' }, { status: 201 });
      return o.method === 'POST' ? resp({ access_token: 'A' }) : resp({}, { status: 404 });
    };
    return { buscar, pedidos };
  };
  const entrar = async (a, extra = {}) => {
    const l = await iniciarLogin({ url: URL_APP, redirect: 'http://127.0.0.1:1/r', buscar: a.buscar, ...extra });
    return l.oauth ? trocarCodigo({ pendente: l.pendente, code: 'C', buscar: a.buscar }) : l;
  };
  assert.equal((await entrar(app({}))).access, 'A');
  for (const caso of [{ metadados: 'https://192.168.0.1/pr' }, { auth: 'https://localhost:9000' }, { registro: 'https://10.0.0.5/reg' }, { token: 'https://169.254.169.254/token' },
    { desvia: 'https://mcp.app.test/pr' }, { desvia: 'https://auth.app.test/token' }, { desvia: URL_APP }]) {
    const a = app(caso);
    await entrar(a).catch(() => {});
    assert.deepEqual(a.pedidos.filter(dentro), [], JSON.stringify(caso));
  }
  const guardada = app({});
  await assert.rejects(renovar({ conexao: { url: URL_APP, refresh: 'R', token: 'https://10.0.0.5/token' }, buscar: guardada.buscar }), /Entre de novo/);
  assert.deepEqual(guardada.pedidos, []);
});

test('MCP que o dono ligou na rede dele entra; o mesmo endereço vindo do catálogo, não', async () => {
  const CASA = 'https://192.168.0.20:8443', pedidos = [];
  const buscar = async (url) => {
    pedidos.push(url);
    if (url === CASA + '/mcp') return resp({}, { status: 401 });
    if (url.endsWith('/oauth-protected-resource')) return resp({ authorization_servers: ['https://192.168.0.20:9443'] });
    if (url.endsWith('/oauth-authorization-server')) return resp({ authorization_endpoint: 'https://192.168.0.20:9443/a', token_endpoint: 'https://192.168.0.20:9443/t', registration_endpoint: 'https://192.168.0.20:9443/r' });
    return resp(url.endsWith('/r') ? { client_id: 'c' } : { access_token: 'A' });
  };
  const l = await iniciarLogin({ url: CASA + '/mcp', redirect: 'http://127.0.0.1:1/r', buscar });
  assert.equal((await trocarCodigo({ pendente: l.pendente, code: 'C', buscar })).access, 'A');
  pedidos.length = 0;
  await assert.rejects(iniciarLogin({ url: CASA + '/mcp', doCatalogo: true, redirect: 'http://127.0.0.1:1/r', buscar }), /falar com esse endereço/);
  assert.deepEqual(pedidos, []);
});
