// Seção Timesheet na ficha da pessoa (entrega 8): login e token, token que não volta, e o servidor sem TS_MCP_URL (a seção some).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { criarServidor } from './server.mjs';
import { arquivoPessoas } from '../../ops/comum/caminhos.mjs';
import { lerPessoas } from '../../ops/pessoas/pessoa.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';
import { encontrarChrome } from '../../ops/arquivos/arquivos.mjs';

const CHROME = encontrarChrome();
// Um Chrome por arquivo e um contexto por teste: abrir o Chrome a cada teste era boa parte do tempo da checagem.
let navegador;
test.after(async () => { await navegador?.close(); });
const AGORA = Date.parse('2026-11-11T15:00:00Z');

async function subir(t, env) {
  const raiz = await mkdtemp(join(tmpdir(), 'pessoas-timesheet-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ gustavo: { dono: true, numero: '+5551900000009' }, ana: { numero: '+5551900000001' } }));
  definirSenha(raiz, 'gustavo', 'senha-do-gustavo-123');
  const chamadas = [];
  const s = criarServidor({ raiz, senha: 'x', env, agora: () => AGORA, sincronizar: () => ({ status: 'ok' }), pausaSync: 0, reiniciar: async (...a) => { chamadas.push(['reiniciar', a[0]]); }, regenerarConfig: async () => { chamadas.push(['gerarConfig']); } });
  await new Promise(r => s.listen(0, '127.0.0.1', r)); t.after(() => { s.closeAllConnections(); return new Promise((r) => s.close(r)); });
  return { raiz, chamadas, url: `http://127.0.0.1:${s.address().port}` };
}

async function abrir(t, env, pessoa = 'ana') {
  const { raiz, chamadas, url } = await subir(t, env);
  navegador ??= await chromium.launch({ executablePath: CHROME, headless: true });
  const contexto = await navegador.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  t.after(() => contexto.close());
  const page = await contexto.newPage();
  const posts = [];
  page.on('request', r => { if (r.method() === 'POST' && r.url().endsWith('/api/pessoas/timesheet')) posts.push(JSON.parse(r.postData())); });
  await page.goto(url + '/entrar');
  await page.fill('#usuario', 'gustavo');
  await page.fill('#senha', 'senha-do-gustavo-123');
  await Promise.all([page.waitForURL(url + '/'), page.click('button[type=submit]')]);
  await page.goto(`${url}/pessoas?pessoa=${pessoa}&aba=acesso`);
  await page.waitForSelector('#ficha:not([hidden]) #ficha-nome:not(:empty)');
  return { raiz, chamadas, page, posts };
}

test('salvar o login da Ana manda usuario e token, e o token não volta', { skip: !CHROME }, async (t) => {
  const { raiz, chamadas, page, posts } = await abrir(t, { TS_MCP_URL: 'https://ts.exemplo/mcp' });
  assert.equal(await page.locator('#ts-token').getAttribute('type'), 'password');
  assert.equal(await page.locator('#ts-acoes').count(), 0, 'sem login, sem interruptor');
  await page.fill('#ts-usuario', 'ana@exemplo.com');
  await page.fill('#ts-token', 'segredo-123');
  await page.click('#ts-salvar');
  await page.locator('.toast', { hasText: 'Login do timesheet salvo.' }).waitFor();
  assert.equal(await page.locator('#ts-nota').textContent(), '');
  assert.deepEqual(posts, [{ pessoa: 'ana', usuario: 'ana@exemplo.com', token: 'segredo-123' }]);
  assert.equal(lerPessoas(raiz).ana.timesheet.usuario, 'ana@exemplo.com');
  assert.deepEqual(chamadas, [['gerarConfig'], ['reiniciar', ['gateway']]]);
  assert.equal(await page.locator('#ts-token').inputValue(), '');
  assert.equal(await page.locator('#ts-token').getAttribute('placeholder'), 'Token salvo');
  assert.ok(!(await page.content()).includes('segredo-123'));
  assert.ok(!(await readFile(arquivoPessoas(raiz), 'utf8')).includes('segredo-123'));
  // Com login, o colaborador ganha o interruptor de lançar horas; ligar grava `timesheetAcoes` sem mandar nem tocar o token.
  assert.equal(await page.locator('#ts-acoes').count(), 1);
  assert.equal(await page.locator('#ts-acoes').isChecked(), false);
  await page.locator('#ts-acoes').evaluate(el => el.click());
  await page.locator('.toast', { hasText: 'Pode lançar e alterar horas.' }).waitFor();
  assert.deepEqual(posts.at(-1), { pessoa: 'ana', usuario: 'ana@exemplo.com', timesheetAcoes: true });
  assert.equal(lerPessoas(raiz).ana.timesheetAcoes, true);
  assert.equal(lerPessoas(raiz).ana.timesheet.usuario, 'ana@exemplo.com');
  assert.equal(await page.locator('#ts-token').getAttribute('placeholder'), 'Token salvo');
});

test('o dono não vê o interruptor de lançar horas', { skip: !CHROME }, async (t) => {
  const { page } = await abrir(t, { TS_MCP_URL: 'https://ts.exemplo/mcp' }, 'gustavo');
  assert.equal(await page.locator('#ts-usuario').count(), 1);
  assert.equal(await page.locator('#ts-acoes').count(), 0);
});

test('sem TS_MCP_URL a seção do timesheet não aparece', { skip: !CHROME }, async (t) => {
  const { page } = await abrir(t, {});
  assert.equal(await page.locator('#ficha-timesheet').count(), 0);
  assert.equal(await page.getByText('Timesheet').count(), 0);
  assert.equal(await page.locator('#ts-usuario').count(), 0);
  assert.equal(await page.locator('#ts-salvar').count(), 0);
});
