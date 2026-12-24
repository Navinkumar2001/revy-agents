import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { criarServidor } from './server.mjs';
import { ligarChaveDeModelo } from './chave-modelo.mjs';
import { arquivoModelo, arquivoPessoas } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';

const CHAVE = 'sk-SEGREDO-do-deepseek-1234567890';
const ENV_ANTES = '# chaves\nOUTRA=1\n';
const MODELO_ANTES = JSON.stringify({ primary: 'opencode-go/deepseek-v4.1-flash', fallbacks: ['deepseek/deepseek-flash'] }, null, 2) + '\n';

async function fixture(t, { modelo = null } = {}) {
  const raiz = await mkdtemp(join(tmpdir(), 'chave-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true });
  await writeFile(join(raiz, '.env'), ENV_ANTES);
  if (modelo !== null) await writeFile(arquivoModelo(raiz), modelo);
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ gustavo: { dono: true }, ana: { dono: true } }));
  return raiz;
}
// Provedor de mentira: o chat de 1 token do OpenCode Go e o saldo do DeepSeek. Guarda o que recebeu.
function provedorFalso({ status = 200, disponivel = true, falha = false } = {}) {
  const vistos = [];
  const buscar = async (url, init = {}) => {
    vistos.push({ url, auth: init.headers?.Authorization });
    if (falha) throw new Error('rede fora');
    if (url.includes('/user/balance')) return { status, json: async () => ({ is_available: disponivel, balance_infos: [{ currency: 'USD', total_balance: '3.00' }] }) };
    return { status };
  };
  return { buscar, vistos };
}
const gateway = () => { const c = { regenerar: 0, reiniciar: 0 }; return { c, regenerar: async () => { c.regenerar++; }, reiniciar: async () => { c.reiniciar++; } }; };
// Tudo o que vai ao console durante `fn`: a chave não pode aparecer em lugar nenhum.
async function comConsole(fn) {
  const saida = [], antes = { log: console.log, error: console.error, warn: console.warn };
  for (const k of Object.keys(antes)) console[k] = (...a) => { saida.push(a.map(String).join(' ')); };
  try { return { r: await fn(), saida }; } catch (e) { return { e, saida }; } finally { Object.assign(console, antes); }
}

test('provedor fora da lista ou chave em formato errado: recusa antes de ir à rede', async t => {
  const raiz = await fixture(t); const { buscar, vistos } = provedorFalso();
  for (const provedor of ['anthropic', 'groq', '', undefined, 42])
    await assert.rejects(ligarChaveDeModelo({ raiz, env: {}, provedor, chave: CHAVE, buscar, ...gateway() }), e => e.status === 400 && e.message === 'Escolha de onde é a sua chave.');
  for (const chave of ['curta', 'com espaco 12345', 'abc$def12345', 'abc"def12345', "abc'def12345", 'abc\ndef12345', 'abc;def12345', 'abc&def12345', 'abc#def12345', 'abc`def12345', 'a'.repeat(513), 42, undefined, null])
    await assert.rejects(ligarChaveDeModelo({ raiz, env: {}, provedor: 'deepseek', chave, buscar, ...gateway() }), e => e.status === 400 && e.message === 'Essa chave não confere. Copie de novo, sem espaço, e cole aqui.', JSON.stringify(chave));
  assert.deepEqual(vistos, []);
  assert.equal(await readFile(join(raiz, '.env'), 'utf8'), ENV_ANTES);
});

test('chave recusada pelo provedor: 400, nada gravado, a mensagem não traz a chave', async t => {
  for (const provedor of ['opencode-go', 'deepseek']) {
    const raiz = await fixture(t); const { buscar } = provedorFalso({ status: 401 }); const g = gateway(); const env = {};
    await assert.rejects(ligarChaveDeModelo({ raiz, env, provedor, chave: CHAVE, buscar, ...g }), e => e.status === 400 && /recusou a chave/.test(e.message) && !e.message.includes(CHAVE));
    assert.equal(await readFile(join(raiz, '.env'), 'utf8'), ENV_ANTES);
    assert.deepEqual(env, {}); assert.deepEqual(g.c, { regenerar: 0, reiniciar: 0 });
  }
});

test('provedor fora do ar: 502 e nada gravado', async t => {
  const raiz = await fixture(t); const { buscar } = provedorFalso({ falha: true }); const g = gateway();
  await assert.rejects(ligarChaveDeModelo({ raiz, env: {}, provedor: 'opencode-go', chave: CHAVE, buscar, ...g }), e => e.status === 502);
  const { buscar: b500 } = provedorFalso({ status: 500 });
  await assert.rejects(ligarChaveDeModelo({ raiz, env: {}, provedor: 'opencode-go', chave: CHAVE, buscar: b500, ...g }), e => e.status === 502);
  assert.equal(await readFile(join(raiz, '.env'), 'utf8'), ENV_ANTES); assert.deepEqual(g.c, { regenerar: 0, reiniciar: 0 });
});

test('OpenCode Go ok: confere com 1 token, grava no .env, põe no ambiente, regenera e reinicia; o modelo padrão fica', async t => {
  const raiz = await fixture(t); const { buscar, vistos } = provedorFalso(); const g = gateway(); const env = {};
  const r = await ligarChaveDeModelo({ raiz, env, provedor: 'opencode-go', chave: `  ${CHAVE}  `, buscar, ...g });
  assert.deepEqual(r, { mexidos: [], aviso: null });
  assert.equal(await readFile(join(raiz, '.env'), 'utf8'), `${ENV_ANTES}OPENCODE_API_KEY=${CHAVE}\n`);
  assert.equal(env.OPENCODE_API_KEY, CHAVE); assert.deepEqual(g.c, { regenerar: 1, reiniciar: 1 });
  assert.equal(vistos.length, 1); assert.equal(vistos[0].url, 'https://opencode.ai/zen/go/v1/chat/completions'); assert.equal(vistos[0].auth, `Bearer ${CHAVE}`);
  await assert.rejects(readFile(arquivoModelo(raiz)), { code: 'ENOENT' });
});

test('DeepSeek direto como primeira chave: o modelo padrão passa a ser o que tem chave e vai ao commit', async t => {
  const raiz = await fixture(t, { modelo: MODELO_ANTES }); const { buscar, vistos } = provedorFalso(); const env = {};
  const r = await ligarChaveDeModelo({ raiz, env, provedor: 'deepseek', chave: CHAVE, buscar, ...gateway() });
  assert.deepEqual(r, { mexidos: ['config/modelo.json'], aviso: null });
  assert.equal(JSON.parse(await readFile(arquivoModelo(raiz), 'utf8')).primary, 'deepseek/deepseek-flash');
  assert.equal(env.DEEPSEEK_API_KEY, CHAVE); assert.equal(vistos[0].url, 'https://api.deepseek.com/user/balance');
});

test('chave boa sem saldo: liga e avisa', async t => {
  const raiz = await fixture(t); const { buscar } = provedorFalso({ disponivel: false });
  const r = await ligarChaveDeModelo({ raiz, env: {}, provedor: 'deepseek', chave: CHAVE, buscar, ...gateway() });
  assert.match(r.aviso, /sem saldo/); assert.ok(!r.aviso.includes(CHAVE));
});

test('regenerar falha: .env, modelo.json e o ambiente voltam; o erro é genérico e o log não traz a chave', async t => {
  const raiz = await fixture(t, { modelo: MODELO_ANTES }); const { buscar } = provedorFalso(); let reiniciou = 0; const env = { OUTRA: 'x' };
  const { e, saida } = await comConsole(() => ligarChaveDeModelo({ raiz, env, provedor: 'deepseek', chave: CHAVE, buscar, regenerar: async () => { throw new Error(`config quebrou com ${CHAVE}`); }, reiniciar: async () => { reiniciou++; } }));
  assert.equal(e.status, 500); assert.ok(!e.message.includes(CHAVE));
  assert.equal(await readFile(join(raiz, '.env'), 'utf8'), ENV_ANTES);
  assert.equal(await readFile(arquivoModelo(raiz), 'utf8'), MODELO_ANTES);
  assert.deepEqual(env, { OUTRA: 'x' }); assert.equal(reiniciou, 0);
  assert.ok(!saida.join('\n').includes(CHAVE));
});

test('reiniciar falha depois de regenerar: a chave fica e o aviso diz', async t => {
  const raiz = await fixture(t); const { buscar } = provedorFalso();
  const r = await ligarChaveDeModelo({ raiz, env: {}, provedor: 'opencode-go', chave: CHAVE, buscar, regenerar: async () => {}, reiniciar: async () => { throw new Error('gateway caiu'); } });
  assert.equal(r.erroAoReiniciar, true);
  assert.ok((await readFile(join(raiz, '.env'), 'utf8')).includes('OPENCODE_API_KEY='));
});

async function subir(t, raiz, falso = {}) {
  definirSenha(raiz, 'gustavo', 'senha-do-gustavo-123'); definirSenha(raiz, 'ana', 'senha-da-ana-123');
  const sync = []; const g = gateway(); const { buscar, vistos } = provedorFalso(falso); const env = {};
  const s = criarServidor({ raiz, senha: 'x', env, sincronizar: a => { sync.push(a); return { status: 'ok' }; }, pausaSync: 0, regenerarConfig: g.regenerar, reiniciar: async () => { g.c.reiniciar++; }, buscarProvedor: buscar });
  await new Promise(r => s.listen(0, '127.0.0.1', r)); t.after(() => new Promise(r => s.close(r)));
  const url = `http://127.0.0.1:${s.address().port}`;
  const entrar = async (usuario, senha) => {
    const e = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario, senha }) });
    const cookie = e.headers.get('set-cookie').split(';')[0];
    const csrf = (await (await fetch(url + '/api/pessoas', { headers: { cookie } })).json()).csrf;
    return { cookie, csrf, post: (corpo, h = { 'x-painel-csrf': csrf }) => fetch(url + '/api/configuracoes/chave', { method: 'POST', headers: { cookie, 'content-type': 'application/json', ...h }, body: JSON.stringify(corpo) }) };
  };
  return { url, sync, g, vistos, env, entrar };
}

test('rota: sem sessão 401, sem CSRF ou CSRF errado 403, chave ruim 400; nada vai à rede nem ao .env', async t => {
  const raiz = await fixture(t); const { url, g, vistos, entrar } = await subir(t, raiz);
  assert.equal((await fetch(url + '/api/configuracoes/chave', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ provedor: 'deepseek', chave: CHAVE }) })).status, 401);
  const dono = await entrar('gustavo', 'senha-do-gustavo-123');
  assert.equal((await dono.post({ provedor: 'deepseek', chave: CHAVE }, {})).status, 403);
  assert.equal((await dono.post({ provedor: 'deepseek', chave: CHAVE }, { 'x-painel-csrf': 'errado' })).status, 403);
  const ruim = await dono.post({ provedor: 'deepseek', chave: 'tem espaço aqui' });
  assert.equal(ruim.status, 400); assert.ok(!(await ruim.text()).includes('tem espaço'));
  assert.equal((await fetch(url + '/api/configuracoes/chave', { headers: { cookie: dono.cookie } })).status, 405, 'só POST');
  assert.deepEqual(vistos, []); assert.deepEqual(g.c, { regenerar: 0, reiniciar: 0 });
  assert.equal(await readFile(join(raiz, '.env'), 'utf8'), ENV_ANTES);
});

test('rota: quem deixou de ser dono leva 401 e nada muda', async t => {
  const raiz = await fixture(t); const { vistos, entrar } = await subir(t, raiz);
  const ana = await entrar('ana', 'senha-da-ana-123');
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ gustavo: { dono: true }, ana: {} }));
  const r = await ana.post({ provedor: 'deepseek', chave: CHAVE });
  assert.equal(r.status, 401); assert.ok(!(await r.text()).includes(CHAVE));
  assert.deepEqual(vistos, []); assert.equal(await readFile(join(raiz, '.env'), 'utf8'), ENV_ANTES);
});

test('rota: chave recusada 400; ok 200 sem a chave na resposta nem no log; só o modelo.json vai ao commit', async t => {
  const raiz = await fixture(t); const ruim = await subir(t, raiz, { status: 401 });
  const dono1 = await ruim.entrar('gustavo', 'senha-do-gustavo-123');
  const recusa = await dono1.post({ provedor: 'opencode-go', chave: CHAVE });
  assert.equal(recusa.status, 400); const txt = await recusa.text(); assert.ok(!txt.includes(CHAVE)); assert.match(JSON.parse(txt).erro, /recusou a chave/);
  assert.equal(await readFile(join(raiz, '.env'), 'utf8'), ENV_ANTES);

  const raiz2 = await fixture(t); const bom = await subir(t, raiz2);
  const dono = await bom.entrar('gustavo', 'senha-do-gustavo-123');
  const { r, saida } = await comConsole(async () => { const res = await dono.post({ provedor: 'deepseek', chave: CHAVE }); return { status: res.status, texto: await res.text() }; });
  assert.equal(r.status, 200); assert.ok(!r.texto.includes(CHAVE)); assert.deepEqual(JSON.parse(r.texto), { ok: true, commit: 'ok' });
  assert.ok(!saida.join('\n').includes(CHAVE));
  assert.equal(bom.env.DEEPSEEK_API_KEY, CHAVE);
  assert.ok((await readFile(join(raiz2, '.env'), 'utf8')).endsWith(`DEEPSEEK_API_KEY=${CHAVE}\n`));
  assert.deepEqual(bom.sync.map(s => s.apenas), [['config/modelo.json']]);
  assert.deepEqual(bom.g.c, { regenerar: 1, reiniciar: 1 });
});
