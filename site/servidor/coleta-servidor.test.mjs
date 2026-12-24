// Painel: interruptor "Coletar fatos" no cartão do Email. Só com coletaFontesLigada; a Composio é um dublê (lista de contas gravada).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { criarServidor } from './server.mjs';
import { arquivoPessoas } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';
import { encontrarChrome } from '../../ops/arquivos/arquivos.mjs';

const CHROME = encontrarChrome();
const AGORA = Date.parse('2026-12-04T15:00:00Z');
const DICA = 'Falta escolher a conta da Empresa que a coleta lê.';
const TODOS = { pessoas: true, memoriaProjetos: true, coletaFontes: true };
const CONTAS = [{ id: 'c1', toolkit: 'gmail', dona: 'empresa', conta: 'a@exemplo.test' }, { id: 'c2', toolkit: 'gmail', dona: 'dono', conta: 'b@exemplo.test' }, { id: 'c3', toolkit: 'googledrive', dona: 'empresa', conta: 'c@exemplo.test' }];

async function subir(t, { modulos = TODOS, chave } = {}) {
  const raiz = await mkdtemp(join(tmpdir(), 'coleta-painel-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado', 'conexoes'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ nome: 'Teste', modulos }));
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ dono: { dono: true }, bia: {} }));
  await writeFile(join(raiz, 'estado', 'conexoes', 'composio-contas.json'), JSON.stringify(CONTAS));
  if (chave) await writeFile(join(raiz, 'config', 'coleta-fontes.json'), JSON.stringify(chave));
  definirSenha(raiz, 'dono', 'senha-dono-12345');
  const semRede = async () => { throw new Error('sem rede'); };
  const s = criarServidor({ raiz, senha: 'x', agora: () => AGORA, sincronizar: () => ({ status: 'ok' }), pausaSync: 0, buscarContas: semRede, buscarFontes: semRede, buscarMarcas: semRede, env: {} });
  await new Promise(r => s.listen(0, '127.0.0.1', r)); t.after(() => { s.closeAllConnections(); return new Promise((r) => s.close(r)); });
  const url = `http://127.0.0.1:${s.address().port}`;
  const e = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'dono', senha: 'senha-dono-12345' }) });
  const cookie = e.headers.get('set-cookie').split(';')[0];
  const csrf = (await (await fetch(url + '/api/agente', { headers: { cookie } })).json()).csrf;
  const email = async () => (await (await fetch(url + '/api/estado', { headers: { cookie } })).json()).conexoes.find(f => f.id === 'email');
  const post = (corpo, { semCsrf = false } = {}) => fetch(url + '/api/fontes/coletar', { method: 'POST', headers: { cookie, 'content-type': 'application/json', ...(semCsrf ? {} : { 'x-painel-csrf': csrf }) }, body: JSON.stringify(corpo) });
  return { raiz, url, email, post };
}
const chaves = async raiz => JSON.parse(await readFile(join(raiz, 'config', 'coleta-fontes.json'), 'utf8'));

test('desligado: /api/estado sem coleta no Email; /api/fontes/coletar dá 404 antes do CSRF', async (t) => {
  const { email, post } = await subir(t, { modulos: { memoriaProjetos: true } });
  assert.ok(!('coleta' in await email()));
  assert.equal((await post({ id: 'email', ligada: true }, { semCsrf: true })).status, 404);
});

test('ligado com conta da empresa mas sem conta escolhida: disponivel false e a dica; ligar dá 400 com a dica; desligar dá 200', async (t) => {
  const { raiz, email, post } = await subir(t);
  assert.deepEqual((await email()).coleta, { ligada: false, disponivel: false, dica: DICA });
  const r = await post({ id: 'email', ligada: true });
  assert.deepEqual([r.status, (await r.json()).erro], [400, DICA]);
  const d = await post({ id: 'email', ligada: false });
  assert.equal(d.status, 200); assert.equal((await d.json()).ligada, false);
  assert.equal((await chaves(raiz)).email.ligada, false);
});

for (const [conta, quem] of [['c2', 'conta pessoal'], ['c3', 'conta de outro app']]) {
  test(`ligado com conta escolhida (${quem}): disponivel false e a dica`, async (t) => {
    const { email, post } = await subir(t, { chave: { email: { ligada: true, ligadaEm: '2026-12-01', conta } } });
    assert.deepEqual((await email()).coleta, { ligada: true, disponivel: false, dica: DICA });
    const r = await post({ id: 'email', ligada: true });
    assert.deepEqual([r.status, (await r.json()).erro], [400, DICA]);
  });
}

test('ligado com conta escolhida válida: dica null; ligar grava ligadaEm, mantém a conta e commita', async (t) => {
  const { raiz, email, post } = await subir(t, { chave: { email: { ligada: false, conta: 'c1' } } });
  assert.deepEqual((await email()).coleta, { ligada: false, disponivel: true, dica: null });
  const r = await post({ id: 'email', ligada: true }), corpo = await r.json();
  assert.equal(r.status, 200);
  assert.deepEqual([corpo.ligada, corpo.ligadaEm, corpo.commit], [true, '2026-12-04', 'ok']);
  assert.deepEqual((await chaves(raiz)).email, { ligada: true, ligadaEm: '2026-12-04', conta: 'c1' });
  assert.equal((await email()).coleta.ligada, true);
  assert.equal((await post({ id: 'drive', ligada: true })).status, 400);
  assert.equal((await post({ id: 'email', ligada: 'sim' })).status, 400);
  assert.equal((await post({ id: 'outra', ligada: true })).status, 400);
});

test('cada exigência do predicado: sem pessoas, ou sem memoriaProjetos, nada de coleta no estado e a rota dá 404', async (t) => {
  for (const modulos of [{ memoriaProjetos: true, coletaFontes: true }, { pessoas: true, coletaFontes: true }, { pessoas: true, memoriaProjetos: true }]) {
    const { email, post } = await subir(t, { modulos });
    assert.ok(!('coleta' in await email()), JSON.stringify(modulos));
    assert.equal((await post({ id: 'email', ligada: false })).status, 404, JSON.stringify(modulos));
  }
});

test('o cartão do Email mostra o interruptor só quando /api/estado traz coleta', { skip: !CHROME }, async (t) => {
  const navegador = await chromium.launch({ executablePath: CHROME, headless: true });
  t.after(() => navegador.close());
  const abrir = async (opcoes) => {
    const { url } = await subir(t, opcoes);
    const page = await (await navegador.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })).newPage();
    await page.goto(url + '/entrar'); await page.fill('#usuario', 'dono'); await page.fill('#senha', 'senha-dono-12345');
    await Promise.all([page.waitForURL(url + '/'), page.click('button[type=submit]')]);
    await page.goto(url + '/mapa');   // / abre a Equipe; o Mapa mora em /mapa
    await page.waitForSelector('#nos-do-mapa [data-k="fonte:email"]', { state: 'attached' });
    await page.evaluate(() => document.querySelector('#nos-do-mapa [data-k="fonte:email"]').click());
    await page.waitForSelector('.ficha.on');
    return page;
  };
  const ligado = await abrir({ chave: { email: { ligada: false } } });
  const chave = ligado.locator('.ficha.on input[role=switch]');
  assert.equal(await chave.count(), 1);
  assert.equal(await chave.isDisabled(), true);
  assert.match(await ligado.locator('.ficha.on .ferr-msg').innerText(), /Falta escolher a conta da Empresa/);
  assert.match(await ligado.locator('.ficha.on').innerText(), /Coletar fatos/);
  const desligado = await abrir({ modulos: {} });
  assert.equal(await desligado.locator('.ficha.on input[role=switch]').count(), 0);
});
