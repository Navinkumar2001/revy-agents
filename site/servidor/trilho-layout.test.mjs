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
  const raiz = await mkdtemp(join(tmpdir(), 'trilho-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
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

test('dono: barra com três seções; o sol/lua no cartão dele e o menu curto, na ordem', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, true);
  assert.deepEqual(await p.locator('#trilho a').evaluateAll(a => a.map(x => x.dataset.s)), ['equipe', 'conexoes', 'mapa']);
  // O tema troca no botão do cartão, sem abrir o menu.
  const antes = await p.evaluate(() => document.documentElement.dataset.theme);
  await p.click('.sb-cartao [data-tema]');
  assert.notEqual(await p.evaluate(() => document.documentElement.dataset.theme), antes);
  assert.equal(await p.locator('#eu-menu').isVisible(), false);
  await p.click('#eu-botao');
  assert.deepEqual(await p.locator('#eu-menu a:visible').evaluateAll(a => a.map(x => x.getAttribute('href'))), ['/perfil', '/pessoas', '/memoria', '/projetos', '/ajustes', '/configuracoes', '/vps']);
  assert.equal(await p.locator('#eu-menu [data-tema]').count(), 0);
  assert.equal(await p.locator('#fab-conversa').count(), 0);
  const caixa = await p.locator('#eu-menu').boundingBox();
  assert.ok(caixa.y >= 0 && caixa.y + caixa.height <= 900, 'o menu cabe na tela');
});

test('colaborador: sem Tela no HTML', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, false);
  assert.equal(await p.locator('[data-s="tela"]').count(), 0);
});

test('PC: a barra encosta na borda esquerda de cima a baixo, sem passar de 272 px, e o conteúdo abre espaço só para ela', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, true, { width: 1440, height: 900 });
  const barra = await p.locator('#sb').boundingBox();
  assert.deepEqual([barra.x, barra.y, barra.height], [0, 0, 900]);
  assert.ok(barra.width <= 272, `barra fina (${barra.width} px)`);
  assert.equal(await p.locator('.trilho, .eu').count(), 0, 'sem trilho flutuante nem avatar solto');
  const titulo = await p.locator('h1').first().boundingBox();
  assert.ok(titulo.x >= barra.width, `o conteúdo começa depois da barra (${titulo.x})`);
  const sino = await p.locator('#notif-botao').boundingBox();
  assert.ok(sino.x + sino.width > 1440 - 20 && sino.y < 20, 'o sino segue no canto de cima, à direita');
});

// Como o mockup aprovado: a conversa é lisa, sem moldura de vidro nem malha de hexágonos, e vai da barra até as bordas da janela.
test('conversa: sem moldura nem malha, encostada na barra e nas bordas; o A− / A+ fica fora do sino e do botão da gaveta', { skip: !CHROME, timeout: 60000 }, async t => {
  for (const [largura, altura] of [[1440, 900], [390, 844]]) {
    const p = await subir(t, true, { width: largura, height: altura });
    await p.goto(new URL(p.url()).origin + '/conversa');
    await p.waitForTimeout(300);
    // Este servidor não tem agente, então a linha de aviso aparece em cima; ela é passageira e fica fora da medida.
    await p.evaluate(() => { document.getElementById('mensagem-status').hidden = true; });
    const barra = largura > 760 ? (await p.locator('#sb').boundingBox()).width : 0;
    const area = await p.locator('#workspace').boundingBox();
    assert.deepEqual([area.x, area.y, area.x + area.width, area.y + area.height].map(Math.round), [Math.round(barra), 0, largura, altura], `${largura}: a conversa encosta na barra e nas bordas`);
    const estilo = await p.evaluate(() => ({ malha: getComputedStyle(document.body).backgroundImage, borda: getComputedStyle(document.getElementById('workspace')).borderTopWidth }));
    assert.deepEqual(estilo, { malha: 'none', borda: '0px' }, `${largura}: sem malha nem moldura`);
    // No celular o A− / A+ mora na gaveta de ajustes (o nome do agente precisa do lugar); o botão da gaveta é que fica no topo.
    const tam = await p.locator(largura <= 520 ? '#ajustes' : '#tamanho').boundingBox(), sino = await p.locator('#notif-botao').boundingBox();
    if (largura <= 520) assert.equal(await p.locator('#tamanho').isVisible(), false);
    const cruza = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
    assert.ok(!cruza(tam, sino), `${largura}: o A− / A+ fica sob o sino`);
    if (largura <= 760) assert.ok(!cruza(tam, await p.locator('#sb-abrir').boundingBox()), 'o A− / A+ fica sob o botão da gaveta');
  }
});

test('recolher deixa a faixa de ícones, vale para as outras páginas e volta igual ao recarregar; o mesmo botão do topo reabre', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, true, { width: 1440, height: 900 });
  const centros = async () => p.locator('#trilho a:visible svg, .sb-marca svg, #sb-nova svg').evaluateAll(l => l.map(e => { const r = e.getBoundingClientRect(); return Math.round(r.x + r.width / 2); }));
  const antes = await centros();
  assert.equal(new Set(antes).size, 1, `logo, + e ícones das seções na mesma coluna (${antes})`);
  await p.click('#sb-recolher');
  assert.equal(await p.getAttribute('#sb-recolher', 'aria-expanded'), 'false');
  assert.equal(await p.getAttribute('#sb-recolher', 'aria-label'), 'Abrir a barra');
  assert.deepEqual(await centros(), antes, 'os ícones não saem do lugar ao recolher');
  await p.goto(new URL(p.url()).origin + '/mapa');
  // Já na primeira pintura: a classe vem do tema.js, no <head>.
  assert.equal(await p.evaluate(() => document.documentElement.classList.contains('sb-fechada')), true);
  const faixa = await p.locator('#sb').boundingBox();
  assert.ok(faixa.width >= 56 && faixa.width <= 72, `faixa de ícones (${faixa.width} px)`);
  assert.equal(await p.locator('#sb-abrir').isVisible(), false, 'no computador não há botão solto no canto');
  assert.equal(await p.locator('#trilho a[data-s=mapa]').getAttribute('title'), 'Mapa');
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await p.click('#sb-recolher');
  assert.ok((await p.locator('#sb').boundingBox()).width > 200);
  await p.reload();
  assert.equal(await p.evaluate(() => document.documentElement.classList.contains('sb-fechada')), false);
  assert.equal(await p.getAttribute('#sb-recolher', 'aria-expanded'), 'true');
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
