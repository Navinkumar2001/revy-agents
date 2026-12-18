// Barra lateral (seções, recolher, gaveta no celular) e o menu grande da pessoa, no servidor de verdade (dono e colaborador).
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

test('dono: barra com três seções e menu em grupos', { skip: !CHROME, timeout: 60000 }, async t => {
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

test('PC: a barra encosta na borda esquerda de cima a baixo, sem passar de 232 px, e o conteúdo abre espaço só para ela', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, true, { width: 1440, height: 900 });
  const barra = await p.locator('#sb').boundingBox();
  assert.deepEqual([barra.x, barra.y, barra.height], [0, 0, 900]);
  assert.ok(barra.width <= 232, `barra fina (${barra.width} px)`);
  assert.equal(await p.locator('.trilho, .eu').count(), 0, 'sem trilho flutuante nem avatar solto');
  const titulo = await p.locator('h1').first().boundingBox();
  assert.ok(titulo.x >= barra.width, `o conteúdo começa depois da barra (${titulo.x})`);
  const sino = await p.locator('#notif-botao').boundingBox();
  assert.ok(sino.x + sino.width > 1440 - 20 && sino.y < 20, 'o sino segue no canto de cima, à direita');
});

test('recolher vale para as outras páginas e volta igual ao recarregar; o botão do canto reabre', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, true, { width: 1440, height: 900 });
  await p.click('#sb-recolher');
  await p.locator('#sb-abrir').waitFor();
  await p.goto(new URL(p.url()).origin + '/mapa');
  // Já na primeira pintura: a classe vem do tema.js, no <head>.
  assert.equal(await p.evaluate(() => document.documentElement.classList.contains('sb-fechada')), true);
  await p.locator('#sb-abrir').waitFor();
  assert.equal(await p.locator('#sb').isVisible(), false);
  await p.click('#sb-abrir');
  await p.locator('#sb').waitFor();
  await p.reload();
  assert.equal(await p.evaluate(() => document.documentElement.classList.contains('sb-fechada')), false);
});

test('celular 390x844: a barra é gaveta, aberta pelo botão do canto e fechada pelo fundo, sem rolagem para o lado', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, true, { width: 390, height: 844 });
  assert.equal(await p.locator('#sb').isVisible(), false);
  await p.click('#sb-abrir');
  await p.waitForTimeout(350);
  assert.equal(await p.locator('#sb').isVisible(), true);
  assert.deepEqual(await p.locator('#trilho a').evaluateAll(a => a.map(x => x.dataset.s)), ['equipe', 'conexoes', 'mapa']);
  await p.click('#eu-botao');
  await p.locator('#eu-menu:not([hidden])').waitFor();
  const menu = await p.locator('#eu-menu').boundingBox();
  assert.ok(menu.x >= 0 && menu.x + menu.width <= 390 && menu.y >= 0 && menu.y + menu.height <= 844, 'o menu cabe na tela');
  await p.keyboard.press('Escape');
  await p.mouse.click(370, 400);
  await p.waitForTimeout(350);
  assert.equal(await p.locator('#sb').isVisible(), false);
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
});

test('celular 390x844: a gaveta tem seções, agentes e a pessoa no pé; o X fecha e devolve o foco ao botão do canto', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, true, { width: 390, height: 844 });
  await p.click('#sb-abrir');
  await p.waitForTimeout(350);
  assert.equal(await p.getAttribute('#sb-abrir', 'aria-expanded'), 'true');
  await p.locator('#sb-lista .sb-ag').first().waitFor();
  assert.equal(await p.locator('#sb-lista .sb-ag').first().getAttribute('data-id'), 'revy');
  const barra = await p.locator('#sb').boundingBox(), eu = await p.locator('#eu-botao').boundingBox();
  assert.ok(barra.x === 0 && barra.width < 390, 'a gaveta encosta na esquerda e deixa o fundo à mostra');
  assert.ok(eu.y + eu.height <= 844, 'a pessoa fica no pé, dentro da tela');
  await p.click('#sb-fechar');
  await p.waitForTimeout(350);
  assert.equal(await p.locator('#sb').isVisible(), false);
  assert.equal(await p.getAttribute('#sb-abrir', 'aria-expanded'), 'false');
  assert.equal(await p.evaluate(() => document.activeElement?.id), 'sb-abrir');
});

test('celular 390x844: em toda página, nada rola para o lado, o sino fica no canto de cima à direita e o botão da gaveta à esquerda', { skip: !CHROME, timeout: 120000 }, async t => {
  const p = await subir(t, true, { width: 390, height: 844 });
  const origem = new URL(p.url()).origin;
  for (const caminho of ['/', '/conversa', '/conexoes', '/mapa', '/projetos', '/memoria', '/pessoas', '/perfil', '/whatsapp', '/vps']) {
    await p.goto(origem + caminho);
    await p.waitForTimeout(300);
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${caminho}: rola para o lado`);
    const sino = await p.locator('#notif-botao').boundingBox(), abrir = await p.locator('#sb-abrir').boundingBox();
    assert.ok(sino.x + sino.width > 390 - 16 && sino.y < 16, `${caminho}: sino fora do canto (${sino.x}, ${sino.y})`);
    assert.ok(abrir.x < 16 && abrir.y < 16, `${caminho}: botão da gaveta fora do canto`);
  }
  // A tela da VPS começa abaixo dos dois botões do topo e vai até o pé: sem o vão da antiga barra de baixo.
  const vps = await p.locator('.vps').boundingBox(), abrir = await p.locator('#sb-abrir').boundingBox();
  assert.ok(vps.y >= abrir.y + abrir.height, `a tela da VPS fica embaixo do botão da gaveta (${vps.y})`);
  assert.ok(844 - (vps.y + vps.height) <= 12, `a tela da VPS vai até o pé (${vps.y + vps.height})`);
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
