// Trilho de três lugares e o menu grande do avatar, no servidor de verdade (dono e colaborador).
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
// Um Chrome por arquivo e um contexto por teste: abrir o Chrome a cada teste era boa parte do tempo da checagem.
let navegador;
test.after(async () => { await navegador?.close(); });

async function subir(t, dono, viewport = { width: 1280, height: 900 }) {
  const raiz = await mkdtemp(join(tmpdir(), 'trilho-')); t.after(() => rm(raiz, { recursive: true, force: true }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true });
  await writeFile(join(raiz, relativo.pessoas), JSON.stringify({ ana: { dono: true } }));
  definirSenha(raiz, 'ana', 'senha-da-ana-123');
  const s = criarServidor({ raiz, agora: () => Date.now(), buscar: async () => ({ json: async () => ({}) }) });
  await new Promise(r => s.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${s.address().port}`;
  const entrada = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'ana', senha: 'senha-da-ana-123' }) });
  // Entra como dono e só então rebaixa: a sessão segue valendo.
  if (!dono) await writeFile(join(raiz, relativo.pessoas), JSON.stringify({ ana: {} }));
  const [nome, valor] = entrada.headers.get('set-cookie').split(';')[0].split('=');
  navegador ??= await chromium.launch({ executablePath: CHROME, headless: true });
  const ctx = await navegador.newContext({ viewport }); t.after(async () => { await ctx.close(); s.closeAllConnections(); await new Promise(r => s.close(r)); });
  await ctx.addCookies([{ name: nome, value: valor, url }]);
  const p = await ctx.newPage(); await p.goto(url + '/');
  return p;
}

test('dono: trilho com três lugares e menu em grupos', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, true);
  assert.deepEqual(await p.locator('#trilho a').evaluateAll(a => a.map(x => x.dataset.s)), ['equipe', 'conexoes', 'mapa']);
  await p.click('#eu-botao');
  const grupos = await p.locator('#eu-menu .eu-grupo').allTextContents();
  assert.deepEqual(grupos, ['O que os agentes fazem', 'Acompanhar', 'Avançado']);
  await p.waitForFunction(() => /Dono · \d+ agentes?/.test(document.getElementById('eu-menu-papel').textContent));
  assert.equal(await p.locator('#eu-menu [data-s="tela"]').count(), 1);
  assert.equal(await p.locator('#fab-conversa').count(), 0);
  const caixa = await p.locator('#eu-menu').boundingBox();
  assert.ok(caixa.y >= 0 && caixa.y + caixa.height <= 900, 'o menu cabe na tela');
});

test('colaborador: sem Tela no HTML', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, false);
  assert.equal(await p.locator('[data-s="tela"]').count(), 0);
  await p.click('#eu-botao');
  assert.equal(await p.locator('#eu-menu .eu-grupo').count(), 3);
});

test('celular 390x844: o trilho vira barra no pé da tela, com os três lugares lado a lado', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, true, { width: 390, height: 844 });
  const barra = await p.locator('#trilho').boundingBox();
  assert.ok(barra.y + barra.height > 844 - 20, `barra no pé (fundo em ${barra.y + barra.height})`);
  assert.ok(barra.width > 390 * 0.9 && barra.height < 100, `barra larga e baixa (${barra.width}x${barra.height})`);
  const itens = await p.locator('#trilho a').evaluateAll(a => a.map(x => { const r = x.getBoundingClientRect(); return { x: r.x, y: r.y }; }));
  assert.equal(itens.length, 3);
  assert.ok(itens.every(i => Math.abs(i.y - itens[0].y) < 2) && itens[0].x < itens[1].x && itens[1].x < itens[2].x, 'itens na mesma linha');
});

test('menu do perfil: aberto com o mouse, Esc fecha e devolve o foco ao botão; com o foco fora dele, também', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, true);
  await p.click('#eu-botao');
  await p.locator('#eu-menu:not([hidden])').waitFor();
  await p.keyboard.press('Escape');
  assert.equal(await p.locator('#eu-menu').isHidden(), true, 'Esc com o foco no botão fecha');
  assert.equal(await p.getAttribute('#eu-botao', 'aria-expanded'), 'false');
  assert.equal(await p.evaluate(() => document.activeElement?.id), 'eu-botao');
  await p.click('#eu-botao');
  await p.locator('#eu-menu:not([hidden])').waitFor();
  await p.evaluate(() => document.activeElement.blur());
  await p.keyboard.press('Escape');
  assert.equal(await p.locator('#eu-menu').isHidden(), true, 'Esc com o foco na página fecha');
  assert.equal(await p.evaluate(() => document.activeElement?.id), 'eu-botao');
  // Pelo teclado, dentro do menu, segue igual.
  await p.focus('#eu-botao'); await p.keyboard.press('ArrowDown');
  await p.locator('#eu-menu:not([hidden])').waitFor();
  await p.keyboard.press('Escape');
  assert.equal(await p.locator('#eu-menu').isHidden(), true);
  assert.equal(await p.evaluate(() => document.activeElement?.id), 'eu-botao');
});
