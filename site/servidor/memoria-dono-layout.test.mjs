// "O que sei de você" na página própria (/memoria, entrada "Memória" no menu), no navegador: grupos, editar no lugar (Enter/Esc), esquecer com Desfazer, ensinar,
// só o dono, 1440 e 390 px sem rolagem lateral. Servidor real. Fotos: MEMORIA_FOTOS=<pasta>.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { encontrarChrome } from '../../ops/arquivos/arquivos.mjs';
import { criarServidor } from './server.mjs';
import { arquivoPessoas } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';

const CHROME = encontrarChrome();
const FOTOS = process.env.MEMORIA_FOTOS;
const sem = { skip: !CHROME, timeout: 90_000 };
const AGORA = Date.parse('2026-12-12T15:00:00Z');
let navegador;
test.after(async () => { await navegador?.close(); });

async function abrir(t, { largura = 1440, dono = true, vazio = false, rota = '/memoria' } = {}) {
  const raiz = await mkdtemp(join(tmpdir(), 'memoria-perfil-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  for (const d of ['config', 'estado', 'Projects/revy', 'Spaces/casa-nova']) await mkdir(join(raiz, d), { recursive: true });
  await writeFile(join(raiz, '.env'), '');
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ nome: 'Casa Teste', modulos: {} }));
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ dono: { dono: true }, bia: { dono: true } }));
  if (!vazio) {
    await writeFile(join(raiz, 'USER.md'), '# USER.md\n\n- Nome: Gustavo Abreu Cardoso. Dev, trabalha sozinho.\n- Trato: direto, comando e arquivo alterado, porquê em 1-2 linhas.\n- Faculdade: faculdade, Ciência da Computação.\n');
    await writeFile(join(raiz, 'MEMORY.md'), '# Memória\n\n- 2026-09-14: `company-brain` vende brains; `gustavo-brain` é o piloto pessoal e demo.\n- 2026-11-29: Telegram: bot próprio, só responde ao ID do Gustavo no privado. Rotinas e alertas vão ao grupo Brain.\n- 2026-12-01: Escrita no brain é direta e commita como o Gustavo.\n');
    await writeFile(join(raiz, 'Projects/revy/projeto.json'), JSON.stringify({ nome: 'Revy' }));
    await writeFile(join(raiz, 'Projects/revy/MEMORY.md'), '# Revy\n\n- 2026-10-02: O site fica na Vercel; o painel roda na VPS.\n- 2026-11-10: Cliente aprova por WhatsApp.\n');
    await writeFile(join(raiz, 'Spaces/casa-nova/MEMORY.md'), '# Casa nova\n\n- 2026-08-03: Paga todo dia 5.\n');
  }
  definirSenha(raiz, 'dono', 'senha-dono-12345'); definirSenha(raiz, 'bia', 'senha-bia-12345');
  const s = criarServidor({ raiz, senha: 'x', agora: () => AGORA, sincronizar: () => ({ status: 'ok' }), pausaSync: 0, env: {} });
  await new Promise((r) => s.listen(0, '127.0.0.1', r)); t.after(() => { s.closeAllConnections(); return new Promise((r) => s.close(r)); });
  const url = `http://127.0.0.1:${s.address().port}`;
  const usuario = dono ? 'dono' : 'bia';
  const e = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario, senha: `senha-${usuario}-12345` }) });
  if (!dono) await writeFile(arquivoPessoas(raiz), JSON.stringify({ dono: { dono: true }, bia: {} }));
  const [nome, valor] = e.headers.get('set-cookie').split(';')[0].split('=');
  navegador ??= await chromium.launch({ executablePath: CHROME, headless: true });
  const ctx = await navegador.newContext({ viewport: { width: largura, height: largura > 700 ? 1250 : 900 }, locale: 'pt-BR', reducedMotion: 'reduce', timezoneId: 'America/Sao_Paulo' });
  t.after(() => ctx.close());
  await ctx.addCookies([{ name: nome, value: valor, url }]);
  const p = await ctx.newPage();
  await p.clock.setFixedTime(AGORA);
  const pedidos = []; p.on('request', (r) => pedidos.push(new URL(r.url()).pathname));
  const resp = await p.goto(url + rota);
  if (dono) await p.locator(rota === '/perfil' ? '#p-nome' : '#mem').waitFor();
  return { p, raiz, pedidos, url, resp };
}
const semRolagem = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
// A página rola dentro de .perfil no desktop e solta no celular: a foto é da janela, com a seção no topo (e inteira em 390 px).
const foto = async (p, nome) => {
  if (!FOTOS) return;
  mkdirSync(FOTOS, { recursive: true });
  await p.locator('#mem').evaluate((e) => e.scrollIntoView({ block: 'start' }));
  const larga = p.viewportSize().width < 700;
  if (larga) await p.evaluate(() => scrollTo(0, 0)); // elementos fixos (menu, sino) ficam no topo da foto inteira
  await p.screenshot({ path: join(FOTOS, nome), fullPage: larga });
};

test('colaborador: a página recusa, o menu não tem Memória e o perfil não pede a lista', sem, async (t) => {
  const { resp } = await abrir(t, { dono: false });
  assert.equal(resp.status(), 403);
  const { p, pedidos } = await abrir(t, { dono: false, rota: '/perfil' });
  await p.waitForTimeout(600);
  await p.click('#eu-botao');
  assert.equal(await p.locator('#eu-menu a[href="/memoria"]').count(), 0);
  assert.ok(!pedidos.some((x) => x.includes('/api/perfil/memoria')));
});

test('o perfil não mostra a memória: só o cartão "Sobre você", que leva para ela', sem, async (t) => {
  const { p, pedidos } = await abrir(t, { rota: '/perfil' });
  await p.locator('#sobre-abrir:not([hidden])').waitFor();
  assert.equal(await p.locator('#mem').count(), 0);
  assert.doesNotMatch(await p.locator('main').innerText(), /O que sei de você/);
  assert.equal(await p.locator('#sobre-abrir').getAttribute('href'), '/memoria');
  assert.ok(!pedidos.some((x) => x.includes('/api/perfil/memoria')));
});

for (const largura of [1440, 390]) {
  test(`dono a ${largura} px: o menu tem Memória e ela abre a página`, sem, async (t) => {
    const { p } = await abrir(t, { largura, rota: '/perfil' });
    // No celular a pessoa mora no pé da gaveta: abre a gaveta antes.
    if (largura <= 760) { await p.click('#sb-abrir'); await p.waitForTimeout(350); }
    await p.click('#eu-botao');
    const entrada = p.locator('#eu-menu a[href="/memoria"]');
    assert.equal(await entrada.innerText(), 'Memória');
    assert.equal(await entrada.locator('svg').count(), 1);
    if (FOTOS) { mkdirSync(FOTOS, { recursive: true }); await p.screenshot({ path: join(FOTOS, `memoria-menu-${largura}.png`) }); }
    await Promise.all([p.waitForURL('**/memoria'), entrada.click()]);
    await p.locator('#mem .mem-item').first().waitFor();
    assert.equal(await p.locator(largura <= 760 ? '#sb-abrir' : '#trilho').isVisible(), true);
    assert.equal(await p.locator('#eu-menu a[href="/memoria"]').getAttribute('aria-current'), 'page');
    assert.equal(await p.locator('h1').innerText(), 'Memória');
  });
}

for (const largura of [1440, 390]) {
  test(`dono a ${largura} px: grupos, editar, esquecer com Desfazer e ensinar`, sem, async (t) => {
    const { p, raiz } = await abrir(t, { largura });
    const mem = p.locator('#mem');
    await mem.waitFor();
    const texto = await mem.innerText();
    for (const t1 of ['Memória', 'Sobre você', 'O que eu lembro', 'Revy', 'Casa nova', '29 nov', '14 set']) assert.ok(texto.includes(t1), t1);
    assert.doesNotMatch(texto, /MEMORY|USER\.md|Projects\/|Spaces\//);
    assert.ok(await semRolagem(p));
    await foto(p, `memoria-${largura}.png`);

    // Editar: Esc cancela, Enter salva.
    const trato = mem.locator('.mem-item', { hasText: 'Trato' });
    await trato.getByRole('button', { name: /^Editar/ }).click();
    const campo = mem.locator('.mem-edita');
    await campo.fill('Trato: calmo');
    await campo.press('Escape');
    assert.equal(await mem.locator('.mem-edita').count(), 0);
    assert.match(await readFile(join(raiz, 'USER.md'), 'utf8'), /Trato: direto/);
    await mem.locator('.mem-item', { hasText: 'Trato' }).getByRole('button', { name: /^Editar/ }).click();
    await mem.locator('.mem-edita').fill('Trato: calmo e curto');
    await foto(p, `memoria-editando-${largura}.png`);
    await mem.locator('.mem-edita').press('Enter');
    await p.locator('.toast', { hasText: 'Corrigido.' }).waitFor();
    assert.match(await readFile(join(raiz, 'USER.md'), 'utf8'), /^- Trato: calmo e curto$/m);

    // Esquecer: some na hora; Desfazer devolve e nada vai ao arquivo.
    const bot = mem.locator('.mem-item', { hasText: 'Escrita no brain' });
    await bot.getByRole('button', { name: /^Esquecer/ }).click();
    assert.equal(await mem.locator('.mem-item:visible', { hasText: 'Escrita no brain' }).count(), 0);
    await p.locator('.toast-acao', { hasText: 'Desfazer' }).click();
    assert.equal(await mem.locator('.mem-item:visible', { hasText: 'Escrita no brain' }).count(), 1);
    assert.match(await readFile(join(raiz, 'MEMORY.md'), 'utf8'), /Escrita no brain/);

    // Esquecer de verdade: grava quando o aviso vai embora.
    await mem.locator('.mem-item', { hasText: 'Escrita no brain' }).getByRole('button', { name: /^Esquecer/ }).click();
    await p.waitForResponse('**/memoria/esquecer', { timeout: 12_000 });
    assert.doesNotMatch(await readFile(join(raiz, 'MEMORY.md'), 'utf8'), /Escrita no brain/);

    // Ensinar: entra no topo de "O que eu lembro".
    await mem.locator('#mem-novo').fill('Prefiro reunião de manhã');
    await mem.getByRole('button', { name: 'Guardar' }).click();
    await mem.locator('.mem-item', { hasText: 'Prefiro reunião de manhã' }).waitFor();
    assert.match(await readFile(join(raiz, 'MEMORY.md'), 'utf8'), /- 2026-12-12: Prefiro reunião de manhã/);
    assert.ok(await semRolagem(p));
  });
}

test('sem nada guardado: frase calma e o campo de ensinar', sem, async (t) => {
  const { p } = await abrir(t, { vazio: true });
  await p.locator('#mem').waitFor();
  assert.match(await p.locator('#mem').innerText(), /Ainda não guardei nada sobre você/);
  assert.ok(await semRolagem(p));
  await foto(p, 'memoria-vazio.png');
});

test('esquecer a 1a e a 3a linha do mesmo arquivo: só essas duas somem', sem, async (t) => {
  const { p, raiz } = await abrir(t);
  await writeFile(join(raiz, 'MEMORY.md'), '# M\n\n- 2026-12-04: quatro\n- 2026-12-03: tres\n- 2026-12-02: dois\n- 2026-12-01: um\n');
  await p.reload();
  const mem = p.locator('#mem'); await mem.waitFor();
  const lembro = mem.locator('.mem-grupo', { hasText: 'O que eu lembro' });
  await lembro.locator('.mem-item', { hasText: 'quatro' }).getByRole('button', { name: /^Esquecer/ }).click();
  await p.waitForResponse((r) => r.url().endsWith('/memoria/esquecer'), { timeout: 15_000 });
  await lembro.locator('.mem-item', { hasText: 'dois' }).getByRole('button', { name: /^Esquecer/ }).click();
  await p.waitForResponse((r) => r.url().endsWith('/memoria/esquecer'), { timeout: 15_000 });
  assert.equal(await readFile(join(raiz, 'MEMORY.md'), 'utf8'), '# M\n\n- 2026-12-03: tres\n- 2026-12-01: um\n');
  assert.deepEqual(await lembro.locator('.mem-item .mem-texto').allTextContents(), ['tres', 'um']);
});

test('arquivo mudou por fora: avisa e recarrega a lista', sem, async (t) => {
  const { p, raiz } = await abrir(t);
  const mem = p.locator('#mem'); await mem.waitFor();
  await writeFile(join(raiz, 'USER.md'), '# U\n\n- Nome: Outro nome\n');
  await mem.locator('.mem-item', { hasText: 'Trato' }).getByRole('button', { name: /^Editar/ }).click();
  await mem.locator('.mem-edita').fill('Trato: novo');
  await mem.locator('.mem-edita').press('Enter');
  await p.locator('.toast', { hasText: 'mudou' }).waitFor();
  await mem.locator('.mem-item', { hasText: 'Outro nome' }).waitFor();
  assert.equal(await mem.locator('.mem-item', { hasText: 'Trato' }).count(), 0);
});

test('fechar a página com o Desfazer na tela ainda esquece (keepalive)', sem, async (t) => {
  const { p, raiz } = await abrir(t);
  const mem = p.locator('#mem'); await mem.waitFor();
  await mem.locator('.mem-item', { hasText: 'Escrita no brain' }).getByRole('button', { name: /^Esquecer/ }).click();
  await p.locator('.toast-acao').waitFor();
  await p.close({ runBeforeUnload: true });
  // Leitura síncrona: o servidor roda neste processo, e um readFile assíncrono aberto no meio do rename dele (gravarAtomico)
  // segura o arquivo no Windows (EPERM) até o loop voltar, o que só acontece depois do rename: o esquecer dava 500.
  const memoria = () => readFileSync(join(raiz, 'MEMORY.md'), 'utf8');
  for (let i = 0; i < 50 && /Escrita no brain/.test(memoria()); i++) await new Promise((r) => setTimeout(r, 100));
  assert.doesNotMatch(memoria(), /Escrita no brain/);
});
