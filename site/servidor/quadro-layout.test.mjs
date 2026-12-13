// A página /quadro no navegador: seis colunas, cards, faixa da VPS, terminados, 390 px, trilho e módulo desligado.
// Servidor real com esteira falsa; as rotas /api/esteira são respondidas no navegador (no molde de conversa-agente-layout.test.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { encontrarChrome } from '../../ops/arquivos/arquivos.mjs';
import { criarServidor } from './server.mjs';
import { arquivoAgentes, arquivoPessoas } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';

const CHROME = encontrarChrome();
const sem = { skip: !CHROME, timeout: 60_000 };
const AGORA = Date.parse('2026-12-10T15:00:00Z');
const ID = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const card = (numero, estado, extra = {}) => ({ numero, titulo: `Card ${numero}`, repo: 'gacherubini/app-a', estado, etapa: 'dev', volta: 0, conta: 'pessoal', motivo: null, pr: null, conversa: ID(numero), atualizado: new Date(AGORA - 5 * 60000).toISOString(), esperandoVoce: false, ...extra });
const CARDS = [
  card(1, 'grill', { etapa: 'grill', titulo: 'Pedido em conversa' }),
  card(2, 'travou', { titulo: 'Vai travar', volta: 2, conta: 'trabalho', motivo: 'npm test falhou: 3 testes' }),
  card(3, 'pr-pronta', { etapa: 'pr', titulo: 'Pronto para revisar' }),
  card(4, 'feito', { titulo: 'Já terminou' }),
];
const VPS = { conversas: [{ conversa: ID(9), texto: 'Revisar o deploy', desde: AGORA - 3 * 60000 }], rotinas: [] };

async function subir(t, { ligado = true } = {}) {
  const raiz = await mkdtemp(join(tmpdir(), 'quadro-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
  if (ligado) await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos: { desenvolvedor: true } }));
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true } }));
  definirSenha(raiz, 'ana', 'senha-da-ana-123');
  await writeFile(arquivoAgentes(raiz), JSON.stringify({ agentes: { 'desenvolvedor-2': { nome: 'Desenvolvedor', personagem: 'trabalho', faz: 'Do pedido à PR', instrucoes: '', modelo: 'claude', contas: [], criadoEm: '2026-12-03T00:00:00Z', esteira: { freios: { voltas: 4 } } } } }));
  const s = criarServidor({ raiz, senha: 'x', agora: () => AGORA, sincronizar: () => ({ status: 'ok' }), pausaSync: 0, banco: { consultar: async () => ({ rows: [] }) }, esteira: {} });
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok)); t.after(() => new Promise((ok) => { s.closeAllConnections?.(); s.close(ok); }));
  const url = `http://127.0.0.1:${s.address().port}`;
  const e = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'ana', senha: 'senha-da-ana-123' }) });
  return { url, cookie: e.headers.get('set-cookie').split(';')[0] };
}
let navegador;
test.after(async () => { await navegador?.close(); });
async function abrir(t, { largura = 1440, cards = CARDS, vps = VPS, relogio = false } = {}) {
  const srv = await subir(t);
  navegador ??= await chromium.launch({ executablePath: CHROME, headless: true });
  const ctx = await navegador.newContext({ viewport: { width: largura, height: 900 }, locale: 'pt-BR', reducedMotion: 'reduce' });
  t.after(() => ctx.close());
  const [nome, valor] = srv.cookie.split('=');
  await ctx.addCookies([{ name: nome, value: valor, url: srv.url }]);
  const p = await ctx.newPage(); const estado = { cards, vps, falhar: false, pedidos: 0 };
  p.on('pageerror', (e) => (estado.erros ??= []).push(e.message));
  await p.route('**/api/esteira/**', (rota) => {
    const u = new URL(rota.request().url());
    if (u.pathname === '/api/esteira/cards') { estado.pedidos++; if (estado.falhar) return rota.fulfill({ status: 500, contentType: 'application/json', body: '{"erro":"x"}' }); return rota.fulfill({ contentType: 'application/json', body: JSON.stringify({ cards: estado.cards }) }); }
    if (u.pathname === '/api/esteira/vps') return rota.fulfill({ contentType: 'application/json', body: JSON.stringify(estado.vps) });
    return rota.fulfill({ status: 404, body: '{}' });
  });
  if (relogio) await p.clock.install({ time: AGORA }); else await p.clock.setFixedTime(new Date(AGORA));
  await p.goto(srv.url + '/quadro?agente=desenvolvedor-2');
  await p.locator('#colunas .coluna').first().waitFor();
  return { p, estado, ...srv };
}
test('card no Claude Code (DeepSeek) diz o modelo e nenhuma conta; o do Claude Code segue com a conta', sem, async (t) => {
  const ds = card(5, 'fazendo', { titulo: 'No DeepSeek', conta: null, modelo: 'claude-code-deepseek', modeloNome: 'Claude Code (DeepSeek)' });
  const cc = card(6, 'fazendo', { titulo: 'Na assinatura', conta: 'trabalho', modelo: 'claude-code', modeloNome: 'Claude Code' });
  const { p, estado } = await abrir(t, { cards: [ds, cc] });
  const meta = (titulo) => p.locator('.card', { hasText: titulo }).locator('.meta').innerText();
  assert.match(await meta('No DeepSeek'), /Claude Code \(DeepSeek\)/);
  assert.doesNotMatch(await meta('No DeepSeek'), /pessoal/);
  assert.match(await meta('Na assinatura'), /trabalho/);
  assert.doesNotMatch(await meta('Na assinatura'), /DeepSeek/);
  assert.equal(estado.erros, undefined);
});

const naColuna = (p, id) => p.locator(`[data-coluna="${id}"] .card .titulo`).allTextContents();

test('seis colunas na ordem, cada card na sua, com o motivo do que travou', sem, async (t) => {
  const { p } = await abrir(t);
  assert.deepEqual(await p.locator('#colunas .coluna h2 span:first-child').allTextContents(), ['Entendendo o pedido', 'Plano para aprovar', 'Na fila', 'Fazendo', 'Travou', 'Pronto para revisar']);
  // Etapa do card em palavras do dono, não o nome interno (Grill, Spec, Dev, PR).
  assert.equal(await p.locator('[data-coluna="grill"] .card .tag').first().textContent(), 'Entender');
  assert.deepEqual(await naColuna(p, 'grill'), ['Pedido em conversa']);
  assert.deepEqual(await naColuna(p, 'travou'), ['Vai travar']);
  assert.deepEqual(await naColuna(p, 'pr'), ['Pronto para revisar']);
  assert.equal(await p.locator('[data-coluna="travou"] .motivo').textContent(), 'npm test falhou: 3 testes');
  assert.equal(await p.locator('[data-coluna="spec"] .vazio').textContent(), 'Nenhum plano esperando.');
  const travado = p.locator('[data-coluna="travou"] .card');
  assert.match(await travado.locator('.meta').innerText(), /volta 2 de 4/);
  assert.match(await travado.locator('.meta').innerText(), /trabalho/);
  assert.match(await travado.locator('.meta').innerText(), /há 5 min/);
  assert.equal(await travado.getAttribute('href'), `/conversa?agente=desenvolvedor-2&abrir=${ID(2)}`);
  assert.equal(await p.locator('[data-coluna="feito"]').count(), 0);
  assert.equal(await p.locator('.trilho a[data-s="equipe"]').getAttribute('aria-current'), 'page');
});

test('card sem repo (a pergunta do repo ainda aberta) aparece com "Onde: a escolher"; com repo, o nome em palavras e o slug só na dica', sem, async (t) => {
  const { p } = await abrir(t, { cards: [card(6, 'grill', { etapa: 'grill', titulo: 'Sem repo ainda', repo: null, projeto: null }), card(7, 'grill', { etapa: 'grill', titulo: 'Com repo' })] });
  const semRepo = p.locator('[data-coluna="grill"] .card[data-numero="6"] .repo');
  assert.equal(await semRepo.textContent(), 'Onde: a escolher');
  const fonte = (l) => l.evaluate((n) => getComputedStyle(n).fontFamily);
  const doCorpo = await p.evaluate(() => getComputedStyle(document.body).fontFamily);
  assert.equal(await fonte(semRepo), doCorpo);
  const comRepo = p.locator('[data-coluna="grill"] .card[data-numero="7"] .repo');
  assert.equal(await comRepo.textContent(), 'App a');
  assert.equal(await comRepo.getAttribute('title'), 'gacherubini/app-a');
  assert.equal(await fonte(comRepo), doCorpo, 'texto comum, não mono');
  assert.doesNotMatch(await p.locator('#colunas, main').first().innerText(), /gacherubini/);
  assert.deepEqual(await naColuna(p, 'grill'), ['Sem repo ainda', 'Com repo']);
});

test('Mostrar terminados faz aparecer o card feito', sem, async (t) => {
  const { p } = await abrir(t);
  await p.locator('#mostrar-terminados').check();
  assert.deepEqual(await naColuna(p, 'feito'), ['Já terminou']);
  await p.locator('#mostrar-terminados').uncheck();
  assert.equal(await p.locator('[data-coluna="feito"]').count(), 0);
});

test('a faixa Rodando mostra a conversa; texto de fora não vira HTML', sem, async (t) => {
  const { p } = await abrir(t, { cards: [card(5, 'grill', { titulo: '<img src=x onerror="window.pwn=1">' })] });
  assert.equal(await p.locator('#vps-t').textContent(), 'Rodando', 'sem "na VPS"');
  assert.match(await p.locator('#vps-lista li').first().innerText(), /Revisar o deploy\s+há 3 min/);
  assert.equal(await p.locator('.card .titulo img').count(), 0);
  assert.equal(await p.evaluate(() => window.pwn), undefined);
});

test('a faixa Rodando mostra a etapa do card em palavras, sem erro na tela', sem, async (t) => {
  const { p } = await abrir(t, { cards: [card(2, 'grill', { etapa: 'design' })], vps: { conversas: [{ conversa: ID(2), card: 2, etapa: 'design', texto: 'prompt', desde: AGORA - 5 * 60000 }], rotinas: [] } });
  await p.locator('#vps-lista li').first().waitFor({ timeout: 3000 });
  assert.match(await p.locator('#vps-lista li').first().innerText(), /Card 2 · Tela\s+há 5 min/);
  assert.equal(await p.getByText('Não deu para ler o quadro.').isVisible(), false);
});

test('sem cards: o estado de vazio vem escrito', sem, async (t) => {
  const { p } = await abrir(t, { cards: [], vps: { conversas: [], rotinas: [] } });
  assert.match(await p.locator('#quadro-vazio').textContent(), /Nenhum card ainda/);
  assert.equal(await p.locator('#vps-vazio').isVisible(), true);
});

test('o que está rodando não veio: o aviso não fala de VPS', sem, async (t) => {
  const { p } = await abrir(t, { vps: null });
  await p.locator('#vps-vazio:not([hidden])').waitFor();
  assert.equal(await p.locator('#vps-vazio').textContent(), 'Não deu para ler o que está rodando.');
});

test('releitura que falha mostra o erro sem apagar o último quadro; Tentar de novo volta', sem, async (t) => {
  const { p, estado } = await abrir(t);
  estado.falhar = true;
  await p.locator('#quadro-tentar').evaluate((b) => b.click()); // o botão está escondido: a releitura vem do clique
  await p.locator('#quadro-erro').waitFor({ state: 'visible' });
  assert.match(await p.locator('#quadro-erro-texto').textContent(), /500/);
  // Erro de leitura não é estado destrutivo: o detalhe do servidor fica no cinza secundário, como nas outras telas.
  const cores = await p.locator('#quadro-erro-texto').evaluate((n) => {
    const cor = (v) => { const s = document.createElement('span'); s.style.color = v; document.body.append(s); const c = getComputedStyle(s).color; s.remove(); return c; };
    return { detalhe: getComputedStyle(n).color, cinza: cor('var(--muted)') };
  });
  assert.equal(cores.detalhe, cores.cinza, 'detalhe em cinza, não em vermelho');
  assert.deepEqual(await naColuna(p, 'travou'), ['Vai travar']);
  estado.falhar = false;
  await p.locator('#quadro-tentar').click();
  await p.locator('#quadro-erro').waitFor({ state: 'hidden' });
});

test('a releitura de 10 s para com a aba escondida', sem, async (t) => {
  const { p, estado } = await abrir(t, { relogio: true });
  const antes = estado.pedidos;
  await p.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
  await p.clock.runFor(35_000);
  assert.equal(estado.pedidos, antes);
  await p.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); document.dispatchEvent(new Event('visibilitychange')); });
  await p.clock.runFor(11_000);
  for (let i = 0; i < 50 && estado.pedidos <= antes; i++) await p.waitForTimeout(50);
  assert.ok(estado.pedidos > antes);
});

test('390 px: as colunas ficam empilhadas, sem rolagem lateral', sem, async (t) => {
  const { p } = await abrir(t, { largura: 390 });
  const colunas = await p.locator('#colunas').evaluate((n) => getComputedStyle(n).gridTemplateColumns.split(' ').length);
  assert.equal(colunas, 1);
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
});

test('módulo desligado: /quadro dá 404', sem, async (t) => {
  const srv = await subir(t, { ligado: false });
  assert.equal((await fetch(srv.url + '/quadro', { headers: { cookie: srv.cookie } })).status, 404);
});
