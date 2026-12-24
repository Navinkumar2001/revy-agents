// Campo do id do Telegram na ficha da pessoa (peça 4): no desktop e no celular, ligado e desligado. Todos os ids são falsos.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { criarServidor } from './server.mjs';
import { arquivoPessoas } from '../../ops/comum/caminhos.mjs';
import { lerPessoas } from '../../ops/pessoas/pessoa.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';
import { encontrarChrome } from '../../ops/arquivos/arquivos.mjs';

const CHROME = encontrarChrome();
const AGORA = Date.parse('2026-11-11T15:00:00Z');

async function subir(t, { ligado = true } = {}) {
  const raiz = await mkdtemp(join(tmpdir(), 'pessoas-telegram-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
  if (ligado) await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos: { telegramMultipessoa: true } }));
  await writeFile(arquivoPessoas(raiz), JSON.stringify({
    gustavo: { dono: true, numero: '+5551900000009', telegram: { id: 990000000001 } },
    carla: { numero: '+5551900000002', telegram: { id: 990000000002 }, liberado: [{ tool: 'linear__list_issues', modo: 'leitura' }] },
    dani: { numero: '+5551900000003' },
  }));
  definirSenha(raiz, 'gustavo', 'senha-do-gustavo-123');
  const s = criarServidor({ raiz, senha: 'x', agora: () => AGORA, sincronizar: () => ({ status: 'ok' }), pausaSync: 0, regenerarConfig: async () => {} });
  await new Promise(r => s.listen(0, '127.0.0.1', r)); t.after(() => { s.closeAllConnections(); return new Promise((r) => s.close(r)); });
  return { raiz, url: `http://127.0.0.1:${s.address().port}` };
}

async function abrir(t, { largura = 1440, ligado = true } = {}) {
  const { raiz, url } = await subir(t, { ligado });
  const navegador = await chromium.launch({ executablePath: CHROME, headless: true });
  t.after(() => navegador.close());
  const contexto = await navegador.newContext({ viewport: { width: largura, height: largura === 390 ? 844 : 900 }, reducedMotion: 'reduce' });
  const page = await contexto.newPage();
  await page.goto(url + '/entrar');
  await page.fill('#usuario', 'gustavo');
  await page.fill('#senha', 'senha-do-gustavo-123');
  await Promise.all([page.waitForURL(url + '/'), page.click('button[type=submit]')]);
  const ficha = async pessoa => { await page.goto(`${url}/pessoas?pessoa=${pessoa}&aba=acesso`); await page.waitForSelector('#ficha:not([hidden]) #ficha-nome:not(:empty)'); };
  return { raiz, page, ficha };
}

for (const largura of [1440, 390]) test(`ficha com o Telegram ligado a ${largura} px`, { skip: !CHROME }, async (t) => {
  const { page, ficha } = await abrir(t, { largura });
  await ficha('carla');
  assert.equal((await page.locator('#telegram-ligar').textContent()).trim(), 'Trocar');
  assert.equal(await page.locator('#telegram-tirar').count(), 1);
  assert.equal(await page.locator('#telegram-id').inputValue(), '');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'sem rolagem horizontal');
  await ficha('dani');
  assert.equal((await page.locator('#telegram-ligar').textContent()).trim(), 'Ligar');
  assert.equal(await page.locator('#telegram-tirar').count(), 0);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'sem rolagem horizontal');
  await ficha('gustavo');
  assert.equal(await page.locator('#ficha-telegram').count(), 0);
});

test('ligar o id na ficha da dani grava no registro', { skip: !CHROME }, async (t) => {
  const { raiz, page, ficha } = await abrir(t);
  await ficha('dani');
  await page.fill('#telegram-id', '990000000004');
  await page.click('#telegram-ligar');
  await page.waitForFunction(() => document.querySelector('#ficha-ligacoes').textContent.includes('Telegram ligado'));
  await page.locator('.toast', { hasText: 'Telegram ligado.' }).waitFor();
  assert.equal(await page.locator('#telegram-nota').textContent(), '', 'o "deu certo" vai no aviso, não na linha do campo');
  assert.equal(lerPessoas(raiz).dani.telegram.id, 990000000004);
  assert.equal((await page.locator('#telegram-ligar').textContent()).trim(), 'Trocar');
});

test('salvar uma liberação na ficha da carla não faz o bloco do Telegram sumir', { skip: !CHROME }, async (t) => {
  const { page, ficha } = await abrir(t);
  await ficha('carla');
  await page.click('.app.solta .text-button'); // tira a liberação de uma conexão que não existe mais: muda o rascunho
  await page.waitForSelector('#barra:not([hidden])');
  await page.click('#salvar');
  await page.locator('.toast', { hasText: /^Salvo\./ }).waitFor();
  assert.equal(await page.locator('#ficha-telegram').count(), 1);
});

test('desligado: nenhuma ficha tem o bloco do Telegram', { skip: !CHROME }, async (t) => {
  const { page, ficha } = await abrir(t, { ligado: false });
  for (const p of ['carla', 'dani', 'gustavo']) { await ficha(p); assert.equal(await page.locator('#ficha-telegram').count(), 0, p); }
});
