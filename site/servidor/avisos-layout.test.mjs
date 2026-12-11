// O aviso que some sozinho (toast.mjs) no navegador: um só jeito de dizer "deu certo" em toda tela, o botão de ação
// (Desfazer) que o teclado alcança, e o lugar dele no celular, acima da barra do trilho. Servidor real, nada de rede.
// Fotos: AVISOS_FOTOS=<pasta>.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { encontrarChrome } from '../../ops/arquivos/arquivos.mjs';
import { criarServidor } from './server.mjs';
import { arquivoPessoas } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';

const CHROME = encontrarChrome();
const FOTOS = process.env.AVISOS_FOTOS;
const sem = { skip: !CHROME, timeout: 60_000 };

async function subir(t) {
  const raiz = await mkdtemp(join(tmpdir(), 'avisos-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  for (const d of ['config', 'estado', 'Skills/relatorio', 'Projects/projeto-alfa']) await mkdir(join(raiz, d), { recursive: true });
  await writeFile(join(raiz, '.env'), '');
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos: {} }));
  await writeFile(join(raiz, 'Skills', 'relatorio', 'SKILL.md'), '---\nname: relatorio\ndescription: Relatório do trabalho\n---\n\n# Relatório\n');
  await writeFile(join(raiz, 'SKILLS.md'), ['| Skill | Faz |', '|---|---|', '| `relatorio` | Relatório do trabalho |', ''].join('\n'));
  await writeFile(join(raiz, 'Projects/_indice.md'), '# Projetos\n\n## Ativos\n\n## Encerrados\n');
  await writeFile(join(raiz, 'Projects/projeto-alfa/projeto.json'), JSON.stringify({ nome: 'Projeto Alfa', descricao: 'Projeto de teste', icone: 'A', cor: '#112233', colaboradores: [], skills: [], fontes: [] }));
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true } }));
  definirSenha(raiz, 'ana', 'senha-da-ana-123');
  const s = criarServidor({ raiz, senha: 'x', agora: () => Date.now(), env: {}, sincronizar: () => ({ status: 'ok' }), pausaSync: 0, buscar: async () => ({ json: async () => ({}) }) });
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
  t.after(() => new Promise((ok) => { s.closeAllConnections?.(); s.close(ok); }));
  return { raiz, url: `http://127.0.0.1:${s.address().port}` };
}
let navegador;
test.after(async () => { await navegador?.close(); });
async function abrir(t, caminho, { largura = 1440, altura = 900, tema = 'light', toque = false } = {}) {
  const srv = await subir(t);
  const e = await fetch(srv.url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'ana', senha: 'senha-da-ana-123' }) });
  const [nome, valor] = e.headers.get('set-cookie').split(';')[0].split('=');
  navegador ??= await chromium.launch({ executablePath: CHROME, headless: true });
  const ctx = await navegador.newContext({ viewport: { width: largura, height: altura }, locale: 'pt-BR', reducedMotion: 'reduce', hasTouch: toque });
  t.after(() => ctx.close());
  await ctx.addCookies([{ name: nome, value: valor, url: srv.url }]);
  const p = await ctx.newPage();
  if (tema === 'dark') await p.addInitScript(() => localStorage.setItem('revy-tema', 'dark'));
  const erros = []; p.on('pageerror', (x) => erros.push(x.message));
  await p.goto(srv.url + caminho);
  return { ...srv, p, erros };
}
const avisar = (p, texto, opcoes = {}) => p.evaluate(async ([texto, o]) => {
  const { mostrarAviso } = await import('/toast.mjs');
  window.__aviso = [];
  mostrarAviso(texto, { ms: o.ms, ...(o.acao && { acao: { texto: o.acao, fazer: () => window.__aviso.push('fez') } }), aoSumir: () => window.__aviso.push('sumiu') });
}, [texto, opcoes]);
const caixa = (p, sel) => p.locator(sel).first().evaluate((n) => { const r = n.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right }; });
const foto = async (p, nome) => { if (!FOTOS) return; mkdirSync(FOTOS, { recursive: true }); await p.screenshot({ path: join(FOTOS, nome) }); };

test('Mapa: o aviso aparece; a faixa de dados do index não toma o lugar do contêiner do toast', sem, async (t) => {
  const { p, erros } = await abrir(t, '/mapa');
  await p.locator('#trilho').waitFor();
  await avisar(p, 'Salvo.');
  const t1 = p.locator('.toast');
  await t1.waitFor();
  assert.equal(await t1.isVisible(), true, 'o toast fica visível');
  assert.equal(await p.locator('#avisos').getAttribute('role'), 'status');
  assert.equal(await p.locator('#avisos').getAttribute('aria-live'), 'polite');
  assert.equal(await p.locator('#avisos').evaluate((n) => n.tagName), 'DIV');
  assert.equal(await p.locator('[id="avisos"]').count(), 1, 'um id avisos só');
  assert.deepEqual(erros, []);
});

test('aviso com ação: botão de verdade, alcançável pelo teclado, para enquanto tem foco; Enter faz e não chama aoSumir', sem, async (t) => {
  const { p } = await abrir(t, '/');
  await p.locator('#trilho').waitFor();
  await avisar(p, 'Histórico apagado', { ms: 400, acao: 'Desfazer' });
  const botao = p.locator('.toast .toast-acao');
  await botao.waitFor();
  assert.equal(await botao.evaluate((b) => b.tagName), 'BUTTON');
  assert.equal(await botao.textContent(), 'Desfazer');
  assert.equal(await botao.evaluate((b) => b.tabIndex), 0);
  assert.equal(await p.locator('.toast').evaluate((n) => n.closest('[aria-live="polite"]') !== null), true, 'texto e botão dentro do aria-live');
  assert.equal(await p.locator('.toast-texto').textContent(), 'Histórico apagado');
  // Pelo teclado: Tab a partir do fim da página chega no botão.
  await p.evaluate(() => { const ultimo = [...document.querySelectorAll('a[href],button:not([disabled])')].filter((b) => !b.closest('.toast') && b.offsetParent).at(-1); ultimo.focus(); });
  for (let i = 0; i < 5 && !(await botao.evaluate((b) => b === document.activeElement)); i++) await p.keyboard.press('Tab');
  assert.equal(await botao.evaluate((b) => b === document.activeElement), true, 'Tab chega no Desfazer');
  await p.waitForTimeout(700);
  assert.equal(await p.locator('.toast').count(), 1, 'com foco, o aviso não some');
  await p.keyboard.press('Enter');
  assert.equal(await p.locator('.toast').count(), 0);
  assert.deepEqual(await p.evaluate(() => window.__aviso), ['fez']);
});

test('aviso com ação: sem clique, some no prazo e chama aoSumir uma vez', sem, async (t) => {
  const { p } = await abrir(t, '/');
  await p.locator('#trilho').waitFor();
  await avisar(p, 'Conversa apagada', { ms: 300, acao: 'Desfazer' });
  await p.waitForFunction(() => window.__aviso.length === 1);
  await p.waitForTimeout(400);
  assert.deepEqual(await p.evaluate(() => window.__aviso), ['sumiu']);
  assert.equal(await p.locator('.toast').count(), 0);
});

// O Desfazer não é trocado: o que chega no meio espera na fila e aparece depois, na ordem.
const texto = (p) => p.locator('.toast-texto').textContent();
const depois = (p, ...textos) => p.evaluate(async (ts) => { const { mostrarAviso } = await import('/toast.mjs'); for (const x of ts) mostrarAviso(x, { ms: 400 }); }, textos);
test('Desfazer pendente: avisos novos esperam na fila; o Desfazer só sai no prazo ou no clique, e a fila anda depois', sem, async (t) => {
  const { p } = await abrir(t, '/');
  await p.locator('#trilho').waitFor();
  await avisar(p, 'Primeiro', { ms: 1500, acao: 'Desfazer' });
  await depois(p, 'Segundo', 'Terceiro');
  assert.deepEqual(await p.evaluate(() => window.__aviso), [], 'o aviso novo não encerrou o Desfazer');
  assert.equal(await p.locator('.toast').count(), 1);
  assert.equal(await texto(p), 'Primeiro');
  await p.waitForFunction(() => window.__aviso.length === 1);
  assert.deepEqual(await p.evaluate(() => window.__aviso), ['sumiu']);
  await p.waitForFunction(() => document.querySelector('.toast-texto')?.textContent === 'Segundo');
  await p.waitForFunction(() => document.querySelector('.toast-texto')?.textContent === 'Terceiro');
  await p.waitForFunction(() => !document.querySelector('.toast'));
  // No clique em Desfazer, nada é gravado e o da fila aparece em seguida.
  await avisar(p, 'Quarto', { ms: 60_000, acao: 'Desfazer' });
  await depois(p, 'Quinto');
  assert.equal(await texto(p), 'Quarto');
  await p.locator('.toast-acao').click();
  assert.deepEqual(await p.evaluate(() => window.__aviso), ['fez']);
  assert.equal(await texto(p), 'Quinto');
  // Aviso com ação mas sem nada pendente (o "Ver" do sino) segue trocável.
  await p.evaluate(async () => { const { mostrarAviso } = await import('/toast.mjs'); mostrarAviso('Nova proposta', { ms: 60_000, acao: { texto: 'Ver', fazer() {} } }); mostrarAviso('Salvo.'); });
  assert.equal(await texto(p), 'Salvo.');
});

test('a região viva existe antes do primeiro aviso (o leitor de tela lê a primeira mudança)', sem, async (t) => {
  const { p } = await abrir(t, '/conversa');
  await p.locator('#trilho').waitFor();
  await p.waitForFunction(() => document.getElementById('nova-conversa'));
  await p.waitForFunction(() => document.querySelectorAll('#avisos[role="status"][aria-live="polite"]').length === 1);
  assert.equal(await p.locator('.toast').count(), 0);
});

test('toque no texto do aviso não segura o prazo (só o mouse em cima segura)', sem, async (t) => {
  const { p } = await abrir(t, '/', { largura: 390, altura: 844, toque: true });
  await p.locator('#trilho').waitFor();
  await avisar(p, 'Histórico apagado', { ms: 800, acao: 'Desfazer' });
  const b = await caixa(p, '.toast-texto');
  await p.touchscreen.tap((b.left + b.right) / 2, (b.top + b.bottom) / 2);
  await p.waitForFunction(() => window.__aviso.length === 1, null, { timeout: 3000 });
  assert.deepEqual(await p.evaluate(() => window.__aviso), ['sumiu']);
});

test('aviso sem pendência com o foco dentro (o "Ver" do sino) não é trocado: o novo espera', sem, async (t) => {
  const { p } = await abrir(t, '/');
  await p.locator('#trilho').waitFor();
  await p.evaluate(async () => { const { mostrarAviso } = await import('/toast.mjs'); mostrarAviso('Nova proposta', { ms: 600, acao: { texto: 'Ver', fazer() {} } }); });
  await p.locator('.toast-acao').focus();
  await p.evaluate(async () => { const { mostrarAviso } = await import('/toast.mjs'); mostrarAviso('Salvo.'); });
  assert.equal(await texto(p), 'Nova proposta', 'o foco não cai no body');
  await p.evaluate(() => document.activeElement.blur());
  await p.waitForFunction(() => document.querySelector('.toast-texto')?.textContent === 'Salvo.', null, { timeout: 3000 });
});

test('celular 390x844: o aviso fica acima da barra do trilho, com o recuo da área segura; no PC, no pé da tela', sem, async (t) => {
  const cel = await abrir(t, '/', { largura: 390, altura: 844 });
  await cel.p.locator('#trilho').waitFor();
  await avisar(cel.p, 'Histórico apagado', { ms: 60_000, acao: 'Desfazer' });
  await cel.p.locator('.toast').waitFor();
  const [aviso, barra] = [await caixa(cel.p, '.toast'), await caixa(cel.p, '#trilho')];
  assert.ok(aviso.bottom <= barra.top - 8, `o aviso (fundo ${aviso.bottom}) acima da barra (topo ${barra.top})`);
  assert.ok(aviso.left >= 8 && aviso.right <= 390 - 8, `o aviso cabe na largura (${aviso.left}..${aviso.right})`);
  const css = await readFile(new URL('../publico/casca.css', import.meta.url), 'utf8');
  // Guarda de texto: o headless não tem área segura (env() dá 0), então só o CSS mostra que ela entra na conta.
  assert.match(css, /\.toast\{[^}]*bottom:calc\([^}]*env\(safe-area-inset-bottom\)/, 'o pé do aviso soma o recuo da área segura');
  await foto(cel.p, 'toast-390-claro.png');
  // A altura da barra mora numa variável só; mudou a barra, o aviso acompanha.
  await cel.p.evaluate(() => document.documentElement.style.setProperty('--trilho-alto', '100px'));
  const [aviso2, barra2] = [await caixa(cel.p, '.toast'), await caixa(cel.p, '#trilho')];
  assert.ok(Math.abs(barra2.bottom - barra2.top - 100) <= 0.5, `a barra segue --trilho-alto (${barra2.bottom - barra2.top})`);
  assert.ok(Math.abs(barra2.top - 12 - aviso2.bottom) <= 0.5, `o aviso fica 12 px acima da barra mais alta (fundo ${aviso2.bottom}, topo ${barra2.top})`);
  assert.doesNotMatch(css, /\.toast\{[^}]*bottom:calc\(\d+px/, 'sem altura de barra fixa no pé do aviso');
  const pc = await abrir(t, '/', { largura: 1440, altura: 900 });
  await pc.p.locator('#trilho').waitFor();
  await avisar(pc.p, 'Salvo.', { ms: 60_000 });
  await pc.p.locator('.toast').waitFor();
  const noPc = await caixa(pc.p, '.toast');
  assert.ok(Math.abs(900 - noPc.bottom - 28) <= 1, `no PC o aviso fica a 28 px do pé (${900 - noPc.bottom})`);
});

test('editor de skill: salvar diz "salvo" no aviso, não na faixa verde do topo', sem, async (t) => {
  const { p, raiz } = await abrir(t, '/skill?skill=relatorio');
  await p.locator('#arquivos button').first().waitFor();
  await p.locator('#ver-editar').click();
  await p.locator('#texto-md').fill('---\nname: relatorio\ndescription: Relatório do trabalho\n---\n\n# Relatório novo\n');
  await p.locator('#salvar').click();
  await p.locator('.toast', { hasText: 'Alterações salvas na skill.' }).waitFor();
  assert.equal(await p.locator('#mensagem-status').isVisible(), false, 'a faixa do topo fica só para problema');
  assert.match(await readFile(join(raiz, 'Skills', 'relatorio', 'SKILL.md'), 'utf8'), /Relatório novo/);
});

test('editor de skill: o título é o nome da skill, não o slug; o rodapé não mostra o caminho do arquivo', sem, async (t) => {
  const { p } = await abrir(t, '/skill?skill=relatorio');
  await p.locator('#arquivos button').first().waitFor();
  await p.waitForFunction(() => !/Carregando/.test(document.getElementById('markdown').textContent));
  assert.equal(await p.locator('#nome-skill').textContent(), 'Relatório');
  assert.match(await p.title(), /^Relatório · /);
  assert.doesNotMatch(await p.locator('#arquivo-caminho').textContent(), /Skills\/|\//, 'sem caminho');
});

test('editor de skill: os contadores +N −N só aparecem quando há mudança', sem, async (t) => {
  const { p } = await abrir(t, '/skill?skill=relatorio');
  await p.locator('#arquivos button').first().waitFor();
  await p.waitForFunction(() => !/Carregando/.test(document.getElementById('markdown').textContent));
  const contagem = p.locator('#contagem-diff');
  assert.equal(await contagem.isVisible(), false, 'nada mudou: sem "+0 −0"');
  await p.locator('#ver-editar').click();
  await p.locator('#texto-md').fill('---\nname: relatorio\ndescription: Relatório do trabalho\n---\n\n# Relatório\n\nLinha nova\n');
  await p.waitForFunction(() => !document.getElementById('contagem-diff').hidden);
  assert.equal(await contagem.isVisible(), true);
  assert.match(await contagem.textContent(), /\+\d+/);
  await p.locator('#salvar').click();
  await p.locator('.toast', { hasText: 'Alterações salvas na skill.' }).waitFor();
  assert.equal(await contagem.isVisible(), false, 'salvo: os contadores somem');
});

test('projeto: salvar diz "Projeto salvo." no aviso, sem linha solta acima da trilha', sem, async (t) => {
  const { p } = await abrir(t, '/projetos?projeto=projeto-alfa');
  await p.locator('#form-tela:not([hidden]) #p-desc').waitFor();
  await p.locator('#p-desc').fill('Outra descrição');
  await p.locator('#salvar').click();
  await p.locator('.toast', { hasText: 'Projeto salvo.' }).waitFor();
  assert.equal(await p.locator('#proj-msg').isVisible(), false);
  // As skills do projeto aparecem pelo nome (o "# " do SKILL.md), não pelo slug.
  assert.deepEqual(await p.locator('#skills-proj label').allTextContents(), ['Relatório']);
});

test('Mapa: salvar o código do navegador diz "Código salvo" no aviso, não numa linha da ficha; sem token, gateway nem .env', sem, async (t) => {
  const { p } = await abrir(t, '/mapa');
  await p.route('**/api/fontes/navegador', (r) => r.fulfill({ json: { ok: true } }));
  await p.locator('[data-k="fonte:navegador"]').first().waitFor({ state: 'attached' });
  await p.locator('[data-k="fonte:navegador"]').first().evaluate((b) => b.click());
  await p.locator('.navegador').waitFor();
  const form = p.locator('.navegador .fonte-form');
  if (!(await form.isVisible())) await p.locator('.nav-troca > summary').click();
  await form.locator('input').fill('token-de-teste');
  await form.locator('button[type=submit]').click();
  await p.locator('.toast', { hasText: 'Código salvo.' }).waitFor();
  assert.doesNotMatch(await p.locator('.toast-texto').textContent(), /token|gateway/i);
  assert.equal(await p.locator('.navegador').getByText('Código salvo.').count(), 0);
  // A ficha inteira (passos, campo, botões) em palavras do dono.
  await p.locator('.nav-troca').evaluate((d) => { d.open = true; });
  assert.doesNotMatch(await p.locator('.navegador').innerText(), /token|gateway|\.env|do dono/i);
});

// O prazo para só enquanto o mouse está em cima ou o foco está dentro; acabou um e o outro, ele recomeça.
test('Desfazer com foco posto pelo código: passar o mouse e sair recomeça o prazo (o aviso não fica preso)', sem, async (t) => {
  const { p } = await abrir(t, '/');
  await p.locator('#trilho').waitFor();
  await p.mouse.move(5, 5);
  await p.evaluate(async () => {
    document.activeElement?.blur();
    const { mostrarAviso } = await import('/toast.mjs');
    window.__aviso = [];
    mostrarAviso('Conversa apagada', { ms: 500, focar: true, acao: { texto: 'Desfazer', fazer() {} }, aoSumir: () => window.__aviso.push('sumiu') });
  });
  const botao = p.locator('.toast-acao');
  assert.equal(await botao.evaluate((b) => b === document.activeElement), true, 'o foco foi para o Desfazer');
  await p.locator('.toast').hover();
  await p.waitForTimeout(800);
  assert.equal(await p.locator('.toast').count(), 1, 'com o mouse em cima, o aviso fica');
  await p.mouse.move(5, 5);
  await p.waitForFunction(() => window.__aviso.length === 1, null, { timeout: 2000 });
  assert.deepEqual(await p.evaluate(() => window.__aviso), ['sumiu']);
  assert.equal(await p.locator('.toast').count(), 0);
});

test('mouse e foco juntos: sair com o mouse não solta enquanto o foco (posto pela pessoa) está dentro; sair dos dois solta', sem, async (t) => {
  const { p } = await abrir(t, '/');
  await p.locator('#trilho').waitFor();
  await p.mouse.move(5, 5);
  await avisar(p, 'Histórico apagado', { ms: 500, acao: 'Desfazer' });
  await p.evaluate(() => { const ultimo = [...document.querySelectorAll('a[href],button:not([disabled])')].filter((b) => !b.closest('.toast') && b.offsetParent).at(-1); ultimo.focus(); });
  const botao = p.locator('.toast-acao');
  for (let i = 0; i < 5 && !(await botao.evaluate((b) => b === document.activeElement)); i++) await p.keyboard.press('Tab');
  await p.locator('.toast').hover();
  await p.mouse.move(5, 5);
  await p.waitForTimeout(800);
  assert.equal(await p.locator('.toast').count(), 1, 'o foco dentro segura o prazo');
  await p.evaluate(() => document.activeElement.blur());
  await p.waitForFunction(() => window.__aviso.length === 1, null, { timeout: 2000 });
  assert.deepEqual(await p.evaluate(() => window.__aviso), ['sumiu']);
});
