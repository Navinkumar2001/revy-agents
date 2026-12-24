import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { criarServidor } from './server.mjs';
import { ligarComposio } from './composio-ligar.mjs';
import { snapshot } from './estado.mjs';
import { arquivoIntegracoes, arquivoPessoas } from '../../ops/comum/caminhos.mjs';
import { validarIntegracoes } from '../../ops/conexoes/integracoes.mjs';

const URL_OK = 'https://backend.composio.dev/tool_router/v1/abc/mcp';
const CHAVE = 'ck_SEGREDO_da_composio_123';
const ENV_ANTES = '# chaves\nOUTRA=1\n';
const INTEG_ANTES = JSON.stringify({ linear: { url: 'https://mcp.linear.app/mcp', login: 'oauth', tools: ['list_issues'] } });

async function fixture(t, { integracoes = INTEG_ANTES } = {}) {
  const raiz = await mkdtemp(join(tmpdir(), 'ligar-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true });
  await writeFile(join(raiz, '.env'), ENV_ANTES);
  if (integracoes !== null) await writeFile(arquivoIntegracoes(raiz), integracoes);
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ gustavo: { dono: true, numero: '+5551900000009' }, ana: { numero: '+5551900000001' } }));
  return raiz;
}
// Composio de mentira: responde initialize e tools/call; guarda o que recebeu.
function composioFalsa({ recusa = false } = {}) {
  const vistos = [];
  const buscar = async (url, init) => {
    const corpo = JSON.parse(init.body);
    vistos.push({ url, headers: init.headers, metodo: corpo.method, args: corpo.params?.arguments });
    const result = corpo.method === 'tools/call' ? (recusa ? { isError: true, content: [] } : { content: [{ type: 'text', text: '{}' }] }) : {};
    return { ok: !(recusa && corpo.method === 'initialize'), headers: { get: () => null }, text: async () => JSON.stringify({ jsonrpc: '2.0', id: corpo.id, result }) };
  };
  return { buscar, vistos };
}
const gateway = () => { const c = { regenerar: 0, reiniciar: 0 }; return { c, regenerar: async () => { c.regenerar++; }, reiniciar: async () => { c.reiniciar++; } }; };

test('chave recusada pela Composio: nada é gravado', async t => {
  const raiz = await fixture(t); const { buscar } = composioFalsa({ recusa: true }); const g = gateway(); const env = {};
  await assert.rejects(ligarComposio({ raiz, env, url: URL_OK, chave: CHAVE, buscar, ...g }), e => e.status === 400 && e.message === 'A Composio recusou o endereço ou a chave. Confira e cole de novo.' && !e.message.includes(CHAVE));
  assert.equal(await readFile(join(raiz, '.env'), 'utf8'), ENV_ANTES);
  assert.equal(await readFile(arquivoIntegracoes(raiz), 'utf8'), INTEG_ANTES);
  assert.deepEqual(env, {}); assert.deepEqual(g.c, { regenerar: 0, reiniciar: 0 });
});

test('isError na resposta também recusa', async t => {
  const raiz = await fixture(t); const { buscar } = composioFalsa({ recusa: true });
  const ok = async (u, i) => { const r = await buscar(u, i); return { ...r, ok: true }; };
  await assert.rejects(ligarComposio({ raiz, env: {}, url: URL_OK, chave: CHAVE, buscar: ok, ...gateway() }), e => e.status === 400);
  assert.equal(await readFile(join(raiz, '.env'), 'utf8'), ENV_ANTES);
});

test('valor com espaço, $, aspas ou & é recusado antes de ir à rede', async t => {
  const raiz = await fixture(t); const { buscar, vistos } = composioFalsa();
  const urls = [`${URL_OK} x`, `${URL_OK}$X`, `${URL_OK}"`, `${URL_OK}'`, `${URL_OK}\``, `${URL_OK};ls`, `${URL_OK}?a=1&b=2`, `${URL_OK}#x`, 'https://backend.composio.dev/~/mcp', `${URL_OK}?a=~b`, `${URL_OK}\nX=1`, 'http://backend.composio.dev/mcp',
    'https://composio.dev.evil.com/mcp', 'https://evilcomposio.dev/mcp', 'https://evil.com/composio.dev', 'https://x.composio.dev@evil.com/mcp', 'https://backend.composio.dev:99999/mcp', 'texto'];
  for (const url of urls) await assert.rejects(ligarComposio({ raiz, env: {}, url, chave: CHAVE, buscar, ...gateway() }), e => e.status === 400 && e.message === 'Confira o endereço: ele começa com https:// e é da Composio.', JSON.stringify(url));
  for (const chave of ['curta', 'com espaco 12345', 'abc$def123', 'abc"def123', "abc'def123", 'abc\ndef1234', 'abc;def1234', '~+abcdefgh', 'abcdefgh~', 'a'.repeat(501), 42, undefined])
    await assert.rejects(ligarComposio({ raiz, env: {}, url: URL_OK, chave, buscar, ...gateway() }), e => e.status === 400 && e.message === 'Confira a chave: copie de novo, sem espaço.');
  assert.deepEqual(vistos, []);
  assert.equal(await readFile(join(raiz, '.env'), 'utf8'), ENV_ANTES);
});

test('aceita composio.dev e subdomínios', async t => {
  for (const url of ['https://composio.dev/mcp', 'https://mcp.composio.dev/v3/mcp/abc?user_id=u-1']) {
    const raiz = await fixture(t); const { buscar } = composioFalsa();
    await ligarComposio({ raiz, env: {}, url, chave: CHAVE, buscar, ...gateway() });
    assert.ok((await readFile(join(raiz, '.env'), 'utf8')).includes(`COMPOSIO_MCP_URL=${url}\n`), url);
  }
});

test('ok: grava as duas variáveis, preserva as outras linhas, cria a entrada composio, regenera e reinicia', async t => {
  const raiz = await fixture(t); const { buscar, vistos } = composioFalsa(); const g = gateway(); const env = {};
  const r = await ligarComposio({ raiz, env, url: URL_OK, chave: CHAVE, buscar, ...g });
  assert.deepEqual(r, { mexidos: ['config/integracoes.json'] });
  assert.equal(await readFile(join(raiz, '.env'), 'utf8'), `${ENV_ANTES}COMPOSIO_MCP_URL=${URL_OK}\nCOMPOSIO_MCP_TOKEN=${CHAVE}\n`);
  assert.equal(env.COMPOSIO_MCP_URL, URL_OK); assert.equal(env.COMPOSIO_MCP_TOKEN, CHAVE);
  const integ = JSON.parse(await readFile(arquivoIntegracoes(raiz), 'utf8'));
  assert.deepEqual(integ.composio, { ativa: true, url: '${COMPOSIO_MCP_URL}', headers: { 'x-consumer-api-key': '${COMPOSIO_MCP_TOKEN}' }, modo: 'leitura' });
  assert.ok(integ.linear); assert.doesNotThrow(() => validarIntegracoes(integ));
  assert.deepEqual(g.c, { regenerar: 1, reiniciar: 1 });
  assert.equal(vistos[0].url, URL_OK); assert.equal(vistos.at(-1).headers['x-consumer-api-key'], CHAVE);
  assert.deepEqual(vistos.at(-1).args, { toolkits: [{ name: 'gmail', action: 'list' }] });
});

test('entrada composio que já existe fica como está e não vai ao commit', async t => {
  const existente = JSON.stringify({ composio: { ativa: true, url: '${COMPOSIO_MCP_URL}', headers: { 'x-consumer-api-key': '${COMPOSIO_MCP_TOKEN}' }, modo: 'leitura', toolkits: { gmail: ['GMAIL_FETCH_EMAILS'] } } });
  const raiz = await fixture(t, { integracoes: existente }); const { buscar } = composioFalsa();
  const r = await ligarComposio({ raiz, env: {}, url: URL_OK, chave: CHAVE, buscar, ...gateway() });
  assert.deepEqual(r, { mexidos: [] });
  assert.equal(await readFile(arquivoIntegracoes(raiz), 'utf8'), existente);
});

test('sem integracoes.json: cria o arquivo; regenerar falha e ele some de novo', async t => {
  const raiz = await fixture(t, { integracoes: null }); const { buscar } = composioFalsa();
  await assert.rejects(ligarComposio({ raiz, env: {}, url: URL_OK, chave: CHAVE, buscar, regenerar: async () => { throw new Error('config quebrou'); }, reiniciar: async () => {} }), /config quebrou/);
  await assert.rejects(readFile(arquivoIntegracoes(raiz)), { code: 'ENOENT' });
  assert.equal(await readFile(join(raiz, '.env'), 'utf8'), ENV_ANTES);
});

test('regenerar falha: .env e integracoes.json voltam byte a byte', async t => {
  const raiz = await fixture(t); const { buscar } = composioFalsa(); let reiniciou = 0; const env = { OUTRA: 'x' };
  await assert.rejects(ligarComposio({ raiz, env, url: URL_OK, chave: CHAVE, buscar, regenerar: async () => { throw new Error('config quebrou'); }, reiniciar: async () => { reiniciou++; } }), /config quebrou/);
  assert.equal(await readFile(join(raiz, '.env'), 'utf8'), ENV_ANTES);
  assert.equal(await readFile(arquivoIntegracoes(raiz), 'utf8'), INTEG_ANTES);
  assert.deepEqual(env, { OUTRA: 'x' }); assert.equal(reiniciou, 0);
});

test('a resposta, o erro e o snapshot nunca trazem a chave', async t => {
  const raiz = await fixture(t); const { buscar } = composioFalsa(); const env = {};
  const antes = await snapshot({ raiz, agora: Date.now(), buscar: async () => ({ json: async () => ({}) }), ambiente: env });
  assert.equal(antes.composioLigada, false);
  const r = await ligarComposio({ raiz, env, url: URL_OK, chave: CHAVE, buscar, ...gateway() });
  assert.ok(!JSON.stringify(r).includes(CHAVE));
  const s = await snapshot({ raiz, agora: Date.now(), buscar: async () => ({ json: async () => ({}) }), ambiente: env });
  assert.equal(s.composioLigada, true);
  assert.ok(!JSON.stringify(s).includes(CHAVE)); assert.ok(!JSON.stringify(s).includes('backend.composio.dev'));
  const sem = await snapshot({ raiz, agora: Date.now(), buscar: async () => ({ json: async () => ({}) }), ambiente: { COMPOSIO_MCP_URL: URL_OK } });
  assert.equal(sem.composioLigada, false);
});

async function subir(t, raiz, extra = {}) {
  const sync = []; const g = gateway(); const { buscar, vistos } = composioFalsa(extra.falsa);
  const s = criarServidor({ raiz, senha: 'x', env: {}, sincronizar: a => { sync.push(a); return { status: 'ok' }; }, pausaSync: 0, regenerarConfig: g.regenerar, reiniciar: async () => { g.c.reiniciar++; }, buscarMcp: buscar });
  await new Promise(r => s.listen(0, '127.0.0.1', r)); t.after(() => new Promise(r => s.close(r)));
  const url = `http://127.0.0.1:${s.address().port}`;
  const entrar = async usuario => { const e = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario, senha: 'x' }) }); return { cookie: e.headers.get('set-cookie').split(';')[0] }; };
  const pegar = async usuario => { const auth = await entrar(usuario); const csrf = (await (await fetch(url + '/api/pessoas', { headers: auth })).json()).csrf; return { auth, csrf, post: (corpo, h = { 'x-painel-csrf': csrf }) => fetch(url + '/api/composio/ligar', { method: 'POST', headers: { ...auth, 'content-type': 'application/json', ...h }, body: JSON.stringify(corpo) }) }; };
  return { url, sync, g, vistos, pegar };
}

test('só o dono e com CSRF; a resposta não leva a chave; só integracoes.json vai ao commit', async t => {
  const raiz = await fixture(t); const { url, sync, g, vistos, pegar } = await subir(t, raiz);
  const dono = await pegar('dono');
  assert.equal((await fetch(url + '/api/composio/ligar', { method: 'POST' })).status, 401);
  assert.equal((await dono.post({ url: URL_OK, chave: CHAVE }, {})).status, 403);
  assert.equal((await dono.post({ url: URL_OK, chave: CHAVE }, { 'x-painel-csrf': 'errado' })).status, 403);
  assert.deepEqual(vistos, []); assert.equal(await readFile(join(raiz, '.env'), 'utf8'), ENV_ANTES);
  const ruim = await dono.post({ url: 'https://evil.com/mcp', chave: CHAVE });
  assert.equal(ruim.status, 400); assert.ok(!(await ruim.text()).includes(CHAVE));
  const r = await dono.post({ url: URL_OK, chave: CHAVE }); const texto = await r.text();
  assert.equal(r.status, 200); assert.ok(!texto.includes(CHAVE)); assert.equal(JSON.parse(texto).commit, 'ok');
  assert.deepEqual(sync.map(s => s.apenas), [['config/integracoes.json']]);
  assert.deepEqual(g.c, { regenerar: 1, reiniciar: 1 });
});

test('reiniciar falha depois de regenerar: nada volta e o integracoes.json ainda vai ao commit', async t => {
  const raiz = await fixture(t); const { buscar } = composioFalsa(); const env = {};
  const r = await ligarComposio({ raiz, env, url: URL_OK, chave: CHAVE, buscar, regenerar: async () => {}, reiniciar: async () => { throw new Error('gateway caiu'); } });
  assert.deepEqual(r, { mexidos: ['config/integracoes.json'], erroAoReiniciar: true });
  assert.ok((await readFile(join(raiz, '.env'), 'utf8')).includes('COMPOSIO_MCP_TOKEN='));
});

test('entrada composio desativada é ativada ao ligar; o snapshot exige ativa', async t => {
  const velha = { composio: { ativa: false, url: '${COMPOSIO_MCP_URL}', headers: { 'x-consumer-api-key': '${COMPOSIO_MCP_TOKEN}' }, modo: 'leitura' } };
  const raiz = await fixture(t, { integracoes: JSON.stringify(velha) }); const { buscar } = composioFalsa(); const env = { COMPOSIO_MCP_URL: URL_OK, COMPOSIO_MCP_TOKEN: CHAVE };
  const b = async () => ({ json: async () => ({}) });
  assert.equal((await snapshot({ raiz, agora: Date.now(), buscar: b, ambiente: env })).composioLigada, false);
  const r = await ligarComposio({ raiz, env, url: URL_OK, chave: CHAVE, buscar, ...gateway() });
  assert.deepEqual(r, { mexidos: ['config/integracoes.json'] });
  assert.equal(JSON.parse(await readFile(arquivoIntegracoes(raiz), 'utf8')).composio.ativa, true);
  assert.equal((await snapshot({ raiz, agora: Date.now(), buscar: b, ambiente: env })).composioLigada, true);
});
