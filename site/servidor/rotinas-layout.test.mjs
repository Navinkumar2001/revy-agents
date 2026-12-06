// A página /rotinas no navegador (peça 11): linha do dia, lista, ficha, 390 px, movimento reduzido e o menu com o módulo desligado.
// Servidor real com os dados falsos de rotinas-fixture.mjs; Chrome do PC pelo Playwright, no molde de memoria-layout.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { encontrarChrome } from '../../ops/arquivos/arquivos.mjs';
import { criarServidor } from './server.mjs';
import { arquivoCrons } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';
import { AGORA, montarWorkspace } from './rotinas-fixture.mjs';

const CHROME = encontrarChrome();
const FOTOS = process.env.ROTINAS_FOTOS;

// Um servidor, um Chrome, um contexto em Tóquio (hora calculada no fuso do navegador quebraria 09:00 e 07:30).
async function abrir(t, { modulos = { rotinas: true }, largura = 1440, agora = AGORA, crons, log, rotas = {}, caminho = '/rotinas' } = {}) {
  const opcoes = { modulos };
  if (crons !== undefined) opcoes.crons = crons;
  if (log !== undefined) opcoes.log = log;
  const raiz = montarWorkspace(t, opcoes);
  definirSenha(raiz, 'ana', 'senha-da-ana-123');
  const s = criarServidor({ raiz, senha: 'x', agora: () => agora, sincronizar: () => ({ status: 'ok' }), pausaSync: 0, env: {} });
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${s.address().port}`;
  const e = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'ana', senha: 'senha-da-ana-123' }) });
  const [nome, valor] = e.headers.get('set-cookie').split(';')[0].split('=');
  const navegador = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--lang=pt-BR'] });
  t.after(async () => { await navegador.close(); await new Promise((ok) => s.close(ok)); });
  const contexto = await navegador.newContext({ viewport: { width: largura, height: 900 }, timezoneId: 'Asia/Tokyo', locale: 'pt-BR', reducedMotion: 'reduce' });
  await contexto.addCookies([{ name: nome, value: valor, url }]);
  const p = await contexto.newPage();
  // O relógio fixo para o Date.now() mas não os timers: nenhum teste espera pela releitura de 60 s.
  await p.clock.setFixedTime(new Date(agora));
  for (const [padrao, resposta] of Object.entries(rotas)) await p.route(padrao, (r) => r.fulfill(resposta));
  await p.goto(url + caminho);
  return { p, raiz, url, cookie: `${nome}=${valor}` };
}
const semRolagem = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
const escondido = (p, sel) => p.locator(sel).evaluate((n) => getComputedStyle(n).display === 'none');
const crons = (raiz) => JSON.parse(readFileSync(arquivoCrons(raiz), 'utf8'));
const lerRotina = (raiz, id) => crons(raiz).find((c) => c.id === id);

test('desligado: /rotinas dá 404 e o item Rotinas do trilho segue abrindo a seção do mapa', { skip: !CHROME }, async (t) => {
  const { p, url, cookie } = await abrir(t, { modulos: {}, caminho: '/' });
  assert.equal((await fetch(url + '/rotinas', { headers: { cookie } })).status, 404);
  const item = p.locator('a[data-s="rotinas"]');
  assert.equal(await item.getAttribute('href'), '/#rotinas');
  // Antes do primeiro /api/estado o clique não faz nada: tenta até a seção abrir.
  for (let i = 0; i < 30 && !(await p.locator('#painel.on').count()); i++) { await item.click(); await p.waitForTimeout(150); }
  assert.equal(await p.evaluate(() => location.pathname), '/');
  assert.equal(await p.locator('#painel.on').count(), 1);
});

test('mapa com rotina desligada (módulo desligado): texto e etiqueta de desligada, ficha com "Desligada, não roda"', { skip: !CHROME }, async (t) => {
  const { p } = await abrir(t, { modulos: {}, caminho: '/#rotinas' });
  await p.locator('button.linha[data-k="cron:r5"]').waitFor();
  assert.match(await p.locator('button.linha[data-k="cron:r5"] small').textContent(), /^Ana\. Desligada, não roda\. Última: /);
  assert.equal(await p.locator('button.linha[data-k="cron:r5"] .tag').textContent(), 'desligada');
  assert.match(await p.locator('button.linha[data-k="cron:r1"] small').textContent(), /Próxima: \S/);
  await p.locator('button.linha[data-k="cron:r5"]').click();
  const proxima = p.locator('dt', { hasText: /^Próxima$/ }).locator('xpath=following-sibling::dd[1]');
  assert.equal(await proxima.first().textContent(), 'Desligada, não roda');
});

test('1440: a linha do dia, o agora, a faixa, o desligado, o lembrete e a lista', { skip: !CHROME }, async (t) => {
  const { p } = await abrir(t);
  await p.locator('#linha-do-dia').waitFor({ state: 'visible' });
  assert.equal(await p.locator('#agora').isVisible(), true);
  assert.equal(await p.locator('#linha-do-dia [data-rotina="r1"] [data-execucao][data-estado="entregue"]').count(), 1);
  assert.equal(await p.locator('#linha-do-dia [data-rotina="r2"] [data-execucao][data-estado="previsto"]').count(), 1);
  assert.equal(await p.locator('#linha-do-dia [data-rotina="r3"] [data-execucao]').count(), 0);
  assert.equal(await p.locator('#linha-do-dia [data-rotina="r3"] [data-faixa]').count(), 1);
  assert.equal(await p.locator('[data-rotina="r5"][data-ligada="false"]').count(), 1);
  assert.equal(await p.locator('[data-rotina="r4"][data-uma-vez]').count(), 1);
  assert.equal(await p.locator('#lista-rotinas [data-abrir]').count(), 5);
  // A hora é a de São Paulo, não a do navegador (Tóquio).
  assert.equal(await p.locator('[data-rotina="r1"] [data-execucao] time').textContent(), '09:00');
  assert.equal(await semRolagem(p), true);
});

test('teclado: Enter abre a ficha, Espaço liga/desliga sem perder o foco, Esc fecha e devolve o foco à lista', { skip: !CHROME }, async (t) => {
  const { p, raiz } = await abrir(t);
  await p.locator('#lista-rotinas [data-abrir="r1"]').focus();
  await p.keyboard.press('Enter');
  await p.locator('dialog#ficha-rotina[open]').waitFor();
  assert.equal(await p.evaluate(() => document.activeElement.closest('#ficha-rotina') !== null), true);
  assert.equal(await p.locator('#ficha-ligada').getAttribute('aria-checked'), 'true');
  await p.locator('#ficha-ligada').focus();
  await p.keyboard.press('Space');
  await p.locator('#ficha-ligada[aria-checked="false"]').waitFor();
  await p.waitForFunction(() => document.querySelector('#lista-rotinas [data-abrir="r1"]')?.dataset.ligada === 'false');
  assert.equal(lerRotina(raiz, 'r1').ligada, false);
  assert.equal(await p.evaluate(() => document.activeElement.id), 'ficha-ligada');
  assert.equal(await p.locator('dialog#ficha-rotina').evaluate((d) => d.open), true);
  await p.keyboard.press('Escape');
  assert.equal(await p.locator('dialog#ficha-rotina').evaluate((d) => d.open), false);
  await p.waitForFunction(() => document.activeElement?.dataset.abrir === 'r1');
});

test('clique na linha do dia abre a ficha; trocar o horário grava e move a marca', { skip: !CHROME }, async (t) => {
  const { p, raiz } = await abrir(t);
  await p.locator('#linha-do-dia [data-rotina="r1"]').click();
  await p.locator('dialog#ficha-rotina[open]').waitFor();
  await p.locator('#ficha-hora').fill('07:30');
  await p.locator('#ficha-dias').selectOption('todos');
  await p.locator('#ficha-salvar-horario').click();
  await p.locator('#ficha-quando', { hasText: 'Todo dia, às 07:30' }).waitFor();
  assert.equal(lerRotina(raiz, 'r1').horario, '30 7 * * *');
  const marca = p.locator('#linha-do-dia [data-rotina="r1"] [data-execucao]');
  await p.waitForFunction(() => document.querySelector('#linha-do-dia [data-rotina="r1"] [data-execucao]')?.dataset.estado === 'sem registro');
  assert.equal(await marca.locator('time').textContent(), '07:30');
});

test('lembrete de uma vez: sem interruptor e sem formulário de horário', { skip: !CHROME }, async (t) => {
  const { p } = await abrir(t);
  await p.locator('#lista-rotinas [data-abrir="r4"]').click();
  await p.locator('dialog#ficha-rotina[open]').waitFor();
  assert.equal(await escondido(p, '#ficha-liga-caixa'), true);
  assert.equal(await escondido(p, '#ficha-horario'), true);
  assert.equal(await p.locator('#ficha-so-conversa').isVisible(), true);
});

test('erro ao salvar: a mensagem do servidor aparece e o interruptor volta', { skip: !CHROME }, async (t) => {
  const { p } = await abrir(t, { rotas: { '**/api/rotinas/ligar': { status: 409, contentType: 'application/json', body: '{"erro":"falhou de propósito"}' } } });
  await p.locator('#lista-rotinas [data-abrir="r1"]').click();
  await p.locator('dialog#ficha-rotina[open]').waitFor();
  await p.locator('#ficha-ligada').click();
  await p.locator('#ficha-erro', { hasText: 'falhou de propósito' }).waitFor();
  assert.equal(await p.locator('#ficha-ligada').getAttribute('aria-checked'), 'true');
});

test('390 px: sem rolagem lateral, com a ficha como folha de baixo', { skip: !CHROME }, async (t) => {
  const { p } = await abrir(t, { largura: 390 });
  await p.locator('#linha-do-dia').waitFor({ state: 'visible' });
  assert.equal(await semRolagem(p), true);
  await p.locator('#lista-rotinas [data-abrir="r1"]').click();
  await p.locator('dialog#ficha-rotina[open]').waitFor();
  const caixa = await p.locator('#ficha-rotina').boundingBox();
  assert.ok(caixa.width <= 390, JSON.stringify(caixa));
  assert.equal(await p.locator('#ficha-ligada').isVisible(), true);
  assert.equal(await semRolagem(p), true);
});

test('390 px: nenhum rótulo de hora fica por baixo da pílula do agora', { skip: !CHROME }, async (t) => {
  const { p } = await abrir(t, { largura: 390 });
  await p.locator('#agora').waitFor();
  const r = await p.evaluate(() => {
    const a = document.querySelector('#agora b').getBoundingClientRect();
    return [...document.querySelectorAll('.eixo-h')].filter((n) => n.offsetWidth && getComputedStyle(n).visibility !== 'hidden')
      .map((n) => n.getBoundingClientRect()).filter((b) => b.left < a.right && a.left < b.right);
  });
  assert.deepEqual(r, []);
});

test('390 px: de madrugada a pílula do agora fica dentro da tela, sem rolagem', { skip: !CHROME }, async (t) => {
  const { p } = await abrir(t, { largura: 390, agora: Date.parse('2026-12-07T03:05:00Z') });
  await p.locator('#agora').waitFor();
  assert.equal(await semRolagem(p), true);
  const caixa = await p.locator('#agora b').boundingBox();
  assert.ok(caixa.x >= 0 && caixa.x + caixa.width <= 390, JSON.stringify(caixa));
});

test('390 px: perto da meia-noite a pílula do agora fica dentro da tela, sem rolagem', { skip: !CHROME }, async (t) => {
  const { p } = await abrir(t, { largura: 390, agora: Date.parse('2026-12-08T02:50:00Z') });
  await p.locator('#agora').waitFor();
  assert.equal(await semRolagem(p), true);
  const caixa = await p.locator('#agora b').boundingBox();
  assert.ok(caixa.x >= 0 && caixa.x + caixa.width <= 390, JSON.stringify(caixa));
});

test('vazio e erro de leitura', { skip: !CHROME }, async (t) => {
  const a = await abrir(t, { crons: null });
  await a.p.locator('#rotinas-vazio').waitFor({ state: 'visible' });
  assert.equal(await a.p.locator('#rotinas-vazio a[href="/conversa?criar=rotina"]').count(), 1);
  assert.equal(await escondido(a.p, '#linha-do-dia'), true);
  const b = await abrir(t, { rotas: { '**/api/rotinas': { status: 500, contentType: 'application/json', body: '{"erro":"x"}' } } });
  await b.p.locator('#rotinas-erro').waitFor({ state: 'visible' });
  assert.equal(await b.p.locator('#rotinas-erro').getAttribute('role'), 'alert');
});

test('movimento reduzido: ficha, agora e marcas sem animação nem transição', { skip: !CHROME }, async (t) => {
  const { p } = await abrir(t);
  await p.locator('#lista-rotinas [data-abrir="r1"]').click();
  await p.locator('dialog#ficha-rotina[open]').waitFor();
  const parados = await p.evaluate(() => [...document.querySelectorAll('#ficha-rotina, #agora, [data-execucao]')].map((n) => {
    const c = getComputedStyle(n);
    return c.animationName === 'none' && c.transitionDuration.split(',').every((d) => d.trim() === '0s');
  }));
  assert.ok(parados.length >= 2 && parados.every(Boolean), JSON.stringify(parados));
});

test('fotos (só com ROTINAS_FOTOS): dia, ficha, vazio e erro a 1440 e 390', { skip: !CHROME || !FOTOS }, async (t) => {
  mkdirSync(FOTOS, { recursive: true });
  for (const largura of [1440, 390]) {
    const { p } = await abrir(t, { largura });
    await p.locator('#linha-do-dia').waitFor({ state: 'visible' });
    await p.screenshot({ path: join(FOTOS, `dia-${largura}.png`), fullPage: true });
    for (const id of ['r1', 'r4', 'r3']) {
      await p.locator(`#lista-rotinas [data-abrir="${id}"]`).click();
      await p.locator('dialog#ficha-rotina[open]').waitFor();
      await p.waitForTimeout(150);
      await p.screenshot({ path: join(FOTOS, `ficha-${id}-${largura}.png`) });
      await p.keyboard.press('Escape');
    }
    const v = await abrir(t, { largura, crons: null });
    await v.p.locator('#rotinas-vazio').waitFor({ state: 'visible' });
    await v.p.screenshot({ path: join(FOTOS, `vazio-${largura}.png`), fullPage: true });
    const e = await abrir(t, { largura, rotas: { '**/api/rotinas': { status: 500, contentType: 'application/json', body: '{"erro":"config/crons.json corrompido: restaure pelo git."}' } } });
    await e.p.locator('#rotinas-erro').waitFor({ state: 'visible' });
    await e.p.screenshot({ path: join(FOTOS, `erro-${largura}.png`), fullPage: true });
  }
});
