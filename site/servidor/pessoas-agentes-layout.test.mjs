// Acesso por agente: na ficha da pessoa (Pessoas) e em "Quem fala com ele" (Configurar). O POST do gateway é interceptado.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { encontrarChrome } from '../../ops/arquivos/arquivos.mjs';
import { arquivoAgentes, arquivoPessoas } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';
import { criarServidor } from './server.mjs';

const CHROME = encontrarChrome();
// Um Chrome por arquivo e um contexto por teste: abrir o Chrome a cada teste era boa parte do tempo da checagem.
let navegador;
test.after(async () => { await navegador?.close(); });
const AGENTES = { revy: { nome: 'Revy', personagem: 'revy', faz: 'Cuida de tudo.', modelo: 'openclaw', contas: [], criadoEm: '2026-11-01T00:00:00.000Z' },
  financas: { nome: 'Finanças', personagem: 'financas', faz: 'Cuida do dinheiro.', instrucoes: 'Só leia.', modelo: 'openclaw', contas: [], criadoEm: '2026-12-01T00:00:00.000Z' },
  vendas: { nome: 'Vendas', personagem: 'vendas', faz: 'Acompanha vendas.', instrucoes: 'Só leia.', modelo: 'openclaw', contas: [], criadoEm: '2026-12-02T00:00:00.000Z' } };

async function subir(t, { caminho, largura = 1920, altura = 1000, ana }) {
  const raiz = await mkdtemp(join(tmpdir(), 'pessoas-agentes-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ gustavo: { dono: true, numero: '+5551900000009', telegram: { id: 990000000001 } }, ana: { numero: '+5551900000002', ...ana } }));
  await writeFile(arquivoAgentes(raiz), JSON.stringify({ agentes: AGENTES }));
  definirSenha(raiz, 'gustavo', 'senha-do-gustavo-123');
  const s = criarServidor({ raiz, senha: 'x', agora: () => Date.now(), sincronizar: () => ({ status: 'ok' }), pausaSync: 0 });
  await new Promise(r => s.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${s.address().port}`;
  navegador ??= await chromium.launch({ executablePath: CHROME, headless: true });
  const ctx = await navegador.newContext({ viewport: { width: largura, height: altura }, reducedMotion: 'reduce', colorScheme: 'light' });
  // O contexto fecha antes do servidor, e o servidor derruba as conexões abertas antes de fechar.
  t.after(async () => { await ctx.close(); s.closeAllConnections(); await new Promise(r => s.close(r)); });
  const entrada = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'gustavo', senha: 'senha-do-gustavo-123' }) });
  const [nome, valor] = entrada.headers.get('set-cookie').split(';')[0].split('=');
  await ctx.addCookies([{ name: nome, value: valor, url }]);
  const posts = [];
  await ctx.route('**/api/pessoas/agentes', r => { const corpo = r.request().postDataJSON(); posts.push(corpo); r.fulfill({ json: { pessoa: { id: 'ana', nome: 'Ana', foto: false, papel: 'colaborador', desenvolvedor: false, telegram: false, agentes: corpo.agentes, liberado: [] } } }); });
  const p = await ctx.newPage(); await p.goto(url + caminho);
  return { p, posts };
}

test('Pessoas: ligar Finanças na ficha da Ana manda a lista; "Todos" manda "todos"; o dono tem texto fixo', { skip: !CHROME, timeout: 60000 }, async t => {
  const { p, posts } = await subir(t, { caminho: '/pessoas?pessoa=ana', ana: {} });
  await p.waitForSelector('#agentes-pessoa .troca');
  assert.deepEqual(await p.locator('#agentes-pessoa li b').allTextContents(), ['Finanças', 'Vendas'], 'sem a Revy');
  assert.equal(await p.locator('#agentes-pessoa li .troca[aria-checked=true]').count(), 0);
  assert.equal(await p.locator('#agentes-pessoa li .ag-av').first().evaluate(e => e.getBoundingClientRect().width), 34);
  await p.locator('#agentes-pessoa li', { hasText: 'Finanças' }).locator('.troca').click();
  await p.waitForFunction(() => document.querySelector('#agentes-pessoa li .troca[aria-checked=true]'));
  assert.equal(await p.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Finanças', 'o foco volta à mesma troca');
  assert.deepEqual(posts, [{ pessoa: 'ana', agentes: ['financas'] }]);
  if (process.env.TELA_PESSOA) await p.screenshot({ path: process.env.TELA_PESSOA });
  await p.locator('#agentes-todos').click();
  await p.waitForFunction(() => document.querySelector('#agentes-todos[aria-checked=true]'));
  assert.deepEqual(posts[1], { pessoa: 'ana', agentes: 'todos' });
  assert.equal(await p.locator('#agentes-pessoa li .troca:disabled').count(), 2, 'individuais travados com Todos ligado');
  await p.locator('#agentes-todos').click();
  await p.waitForFunction(() => !document.querySelector('#agentes-todos[aria-checked=true]'));
  assert.deepEqual(posts[2], { pessoa: 'ana', agentes: ['financas', 'vendas'] });
  await p.goto(p.url().replace('ana', 'gustavo'));
  await p.waitForSelector('#agentes-pessoa');
  assert.equal(await p.locator('#agentes-pessoa .troca').count(), 0);
  assert.match(await p.locator('#agentes-pessoa').textContent(), /Todos os agentes/);
});

// O botão da casca (.editor-page) tem 44 px de altura mínima e fundo próprio no hover: a chave não pode herdar nenhum dos dois.
test('Pessoas: as chaves de agente são interruptores de 44x26, a 1920 e a 390, e o hover não troca a cor', { skip: !CHROME, timeout: 60000 }, async t => {
  for (const largura of [1920, 390]) {
    const { p } = await subir(t, { caminho: '/pessoas?pessoa=ana', ana: {}, largura, altura: 900 });
    await p.waitForSelector('#agentes-pessoa .troca');
    const caixas = await p.locator('#agentes-pessoa .troca').evaluateAll(l => l.map(e => { const r = e.getBoundingClientRect(); return [r.width, r.height]; }));
    assert.equal(caixas.length, 3);
    for (const c of caixas) assert.deepEqual(c, [44, 26], `chave a ${largura}: ${c}`);
    const fundo = () => p.locator('#agentes-todos').evaluate(e => getComputedStyle(e).backgroundColor);
    const antes = await fundo();
    await p.locator('#agentes-todos').hover();
    assert.equal(await fundo(), antes, 'hover mantém a cor da chave desligada');
  }
});

test('Configurar: a linha da Ana aparece ligada, a do dono fica fixa e o link leva a /pessoas', { skip: !CHROME, timeout: 60000 }, async t => {
  const { p, posts } = await subir(t, { caminho: '/agente?id=financas', ana: { agentes: ['financas', 'vendas'] } });
  // A linha nasce vazia e enche quando as pessoas chegam.
  await p.waitForFunction(() => document.querySelector('#abre-pessoas small')?.textContent === 'Você e Ana');
  await p.locator('#abre-pessoas').click();
  const ana = p.locator('#quem-fala li', { hasText: 'Ana' }), dono = p.locator('#quem-fala li', { hasText: 'Gustavo' });
  const chave = ana.getByRole('switch', { name: 'Ana' });
  assert.equal(await chave.getAttribute('aria-checked'), 'true');
  assert.equal(await dono.getByRole('switch').count(), 0, 'a linha do dono não tem chave');
  assert.equal(await dono.locator('.fixo').getAttribute('title'), 'Sempre ligado para você');
  assert.match(await dono.textContent(), /Dono, .*Telegram/); assert.match(await dono.textContent(), /WhatsApp/); assert.doesNotMatch(await ana.textContent(), /Telegram/);
  assert.equal(await p.locator('#quem-liberar').getAttribute('href'), '/pessoas');
  await chave.click();
  await p.waitForFunction(() => document.querySelector('#abre-pessoas small')?.textContent === 'Você');
  await p.locator('.toast', { hasText: 'Salvo' }).waitFor();
  assert.equal(await chave.getAttribute('aria-checked'), 'false');
  assert.equal(await p.evaluate(() => document.activeElement?.dataset.p), 'ana', 'o foco fica na chave');
  assert.deepEqual(posts, [{ pessoa: 'ana', agentes: ['vendas'] }], 'os outros agentes da Ana ficam');
});

test('Configurar da Revy: todos aparecem, todos fixos', { skip: !CHROME, timeout: 60000 }, async t => {
  const { p } = await subir(t, { caminho: '/agente?id=revy', ana: {} });
  await p.locator('#abre-pessoas').click();
  assert.equal(await p.locator('#quem-fala li .fixo').count(), 2);
  assert.equal(await p.locator('#dlg-pessoas [role=switch], #quem-liberar').count(), 0);
});
