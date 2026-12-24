// A pílula do pé da barra (site/publico/pilula-atualizacao.mjs), no servidor de verdade: atualização do app pronta
// (window.revyApp de mentira, como o preload do app expõe) e versão nova do painel (/api/versao-painel interceptado).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { encontrarChrome } from '../../ops/arquivos/arquivos.mjs';
import { relativo } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';
import { criarServidor } from './server.mjs';

const CHROME = encontrarChrome();
let navegador;
test.after(async () => { await navegador?.close(); });

// O preload do app: aoPronto avisa a versão pronta, reiniciar responde que vai reiniciar.
const APP_PRONTO = () => {
  window.revyApp = { atualizacao: {
    aoPronto: (fn) => setTimeout(() => fn('0.3.3'), 50),
    reiniciar: async () => { window.reiniciou = (window.reiniciou ?? 0) + 1; return true; },
  } };
};

async function subir(t, { viewport = { width: 1280, height: 900 }, antes } = {}) {
  const raiz = await mkdtemp(join(tmpdir(), 'pilula-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true });
  await writeFile(join(raiz, relativo.pessoas), JSON.stringify({ ana: { dono: true } }));
  definirSenha(raiz, 'ana', 'senha-da-ana-123');
  const s = criarServidor({ raiz, agora: () => Date.now(), buscar: async () => ({ json: async () => ({}) }) });
  await new Promise(r => s.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${s.address().port}`;
  const entrada = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'ana', senha: 'senha-da-ana-123' }) });
  const [nome, valor] = entrada.headers.get('set-cookie').split(';')[0].split('=');
  navegador ??= await chromium.launch({ executablePath: CHROME, headless: true });
  const ctx = await navegador.newContext({ viewport, serviceWorkers: 'block' }); t.after(async () => { await ctx.close(); s.closeAllConnections(); await new Promise(r => s.close(r)); });
  await ctx.addCookies([{ name: nome, value: valor, url }]);
  const p = await ctx.newPage();
  await antes?.(p);
  return { p, url };
}
// Troca a versão que o servidor diz ter: `versao.atual = null` deixa passar a de verdade.
async function versaoFalsa(p) {
  const versao = { atual: null };
  await p.route('**/api/versao-painel', (r) => (versao.atual ? r.fulfill({ json: { versao: versao.atual } }) : r.continue()));
  return versao;
}
const voltarAAba = (p) => p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));

test('sem mudança, sem pílula: a página sai com a versão do servidor', { skip: !CHROME, timeout: 60000 }, async t => {
  const { p, url } = await subir(t);
  const resposta = p.waitForResponse('**/api/versao-painel');
  await p.goto(url + '/');
  const { versao } = await (await resposta).json();
  assert.match(versao, /^[0-9a-f]{12}$/);
  assert.equal(await p.locator('#sb-atualizar').getAttribute('data-versao'), versao);
  await p.waitForTimeout(200);
  assert.equal(await p.locator('#sb-atualizar').isVisible(), false);
});

test('app com atualização pronta: "Atualização pronta · Reiniciar", que chama o app; vem antes do painel novo', { skip: !CHROME, timeout: 60000 }, async t => {
  const { p, url } = await subir(t, { antes: async (p) => { await p.addInitScript(APP_PRONTO); (await versaoFalsa(p)).atual = 'ffffffffffff'; } });
  await p.goto(url + '/');
  const pilula = p.locator('#sb-atualizar');
  await pilula.waitFor({ state: 'visible' });
  await p.waitForTimeout(200); // a conferência do painel já voltou: segue a do app
  assert.equal(await pilula.locator('.sb-atualizar-texto').textContent(), 'Atualização pronta');
  assert.equal(await pilula.locator('button').textContent(), 'Reiniciar');
  assert.match(await pilula.locator('button').getAttribute('aria-label'), /0\.3\.3/);
  const caixa = await pilula.boundingBox(), limites = await p.locator('#eu-botao').boundingBox();
  assert.ok(caixa.y + caixa.height <= limites.y, 'fica acima da pessoa, no pé');
  await pilula.locator('button').click();
  await p.waitForFunction(() => window.reiniciou === 1);
});

test('versão do servidor mudou depois de abrir: "Nova versão · Recarregar" ao voltar à aba; Recarregar recarrega', { skip: !CHROME, timeout: 60000 }, async t => {
  let versao;
  const { p, url } = await subir(t, { antes: async (p) => { versao = await versaoFalsa(p); } });
  await p.goto(url + '/');
  await p.waitForTimeout(300);
  const pilula = p.locator('#sb-atualizar');
  assert.equal(await pilula.isVisible(), false);
  versao.atual = 'ffffffffffff';
  await voltarAAba(p);
  await pilula.waitFor({ state: 'visible' });
  assert.equal(await pilula.locator('.sb-atualizar-texto').textContent(), 'Nova versão');
  assert.equal(await pilula.locator('button').textContent(), 'Recarregar');
  await p.evaluate(() => { window.marca = 1; });
  await Promise.all([p.waitForEvent('load'), pilula.locator('button').click()]);
  assert.equal(await p.evaluate(() => window.marca), undefined, 'a página recarregou');
});

test('página guardada pelo service worker, com a versão de antes do deploy: abre sem pílula; só a mudança depois de abrir a acende', { skip: !CHROME, timeout: 60000 }, async t => {
  let versao;
  const { p, url } = await subir(t, { antes: async (p) => {
    versao = await versaoFalsa(p);
    // O HTML guardado (sw-cache.js abre ele antes do novo) saiu com a versão velha; o servidor já está na nova.
    await p.route((u) => new URL(u).pathname === '/', async (r) => {
      const resposta = await r.fetch(), html = (await resposta.text()).replace(/data-versao="[0-9a-f]{12}"/, 'data-versao="aaaaaaaaaaaa"');
      await r.fulfill({ response: resposta, body: html });
    });
  } });
  await Promise.all([p.waitForResponse('**/api/versao-painel'), p.goto(url + '/')]);
  assert.equal(await p.locator('#sb-atualizar').getAttribute('data-versao'), 'aaaaaaaaaaaa');
  await p.waitForTimeout(300);
  const pilula = p.locator('#sb-atualizar');
  assert.equal(await pilula.isVisible(), false, 'abrir não acende a pílula');
  await Promise.all([p.waitForResponse('**/api/versao-painel'), voltarAAba(p)]);
  await p.waitForTimeout(200);
  assert.equal(await pilula.isVisible(), false, 'a mesma versão ao voltar à aba também não');
  versao.atual = 'ffffffffffff';
  await voltarAAba(p);
  await pilula.waitFor({ state: 'visible' });
});

test('com o campo do chat preenchido a pílula do painel espera; vazio, aparece', { skip: !CHROME, timeout: 60000 }, async t => {
  let versao;
  const { p, url } = await subir(t, { antes: async (p) => { versao = await versaoFalsa(p); } });
  await p.goto(url + '/conversa');
  await p.waitForTimeout(300);
  // Este servidor não tem agente e o campo fica desligado: o texto entra pelo script, com o evento de quem digita.
  const escrever = (texto) => p.evaluate((texto) => { const c = document.getElementById('pedido'); c.value = texto; c.dispatchEvent(new Event('input', { bubbles: true })); }, texto);
  await escrever('meio pedido');
  versao.atual = 'ffffffffffff';
  await Promise.all([p.waitForResponse('**/api/versao-painel'), voltarAAba(p)]);
  await p.waitForTimeout(200);
  assert.equal(await p.locator('#sb-atualizar').isVisible(), false);
  await escrever('');
  await p.locator('#sb-atualizar').waitFor({ state: 'visible' });
});

test('barra recolhida: só o ícone ↻, com o que é no title', { skip: !CHROME, timeout: 60000 }, async t => {
  const { p, url } = await subir(t, { viewport: { width: 1440, height: 900 }, antes: async (p) => {
    await p.addInitScript(() => localStorage.setItem('revy-barra', 'fechada'));
    await p.addInitScript(APP_PRONTO);
  } });
  await p.goto(url + '/');
  const pilula = p.locator('#sb-atualizar'), botao = pilula.locator('button');
  await pilula.waitFor({ state: 'visible' });
  assert.equal(await pilula.locator('.sb-atualizar-texto').isVisible(), false);
  assert.equal(await botao.locator('span').isVisible(), false);
  assert.equal(await botao.locator('svg').isVisible(), true);
  assert.equal(await botao.getAttribute('title'), 'Atualização pronta · Reiniciar');
  const b = await botao.boundingBox(), nova = await p.locator('#sb-nova').boundingBox();
  assert.ok(Math.abs(b.width - nova.width) < 1 && Math.abs(b.x - nova.x) < 1, `na coluna dos ícones (${b.x},${b.width} x ${nova.x},${nova.width})`);
});

test('celular: a pílula mora na gaveta e o botão que a abre ganha o ponto', { skip: !CHROME, timeout: 60000 }, async t => {
  const { p, url } = await subir(t, { viewport: { width: 390, height: 844 }, antes: (p) => p.addInitScript(APP_PRONTO) });
  await p.goto(url + '/');
  await p.waitForFunction(() => document.getElementById('sb-abrir').hasAttribute('data-novidade'));
  await p.click('#sb-abrir');
  await p.locator('#sb-atualizar').waitFor({ state: 'visible' });
});
