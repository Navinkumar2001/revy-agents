// Tela Equipe no servidor de verdade: cartões, contas só quando há, aside "Esperando você" e colaborador só com a Revy.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { encontrarChrome } from '../../ops/arquivos/arquivos.mjs';
import { arquivoAgentes, arquivoComposioContas, relativo } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';
import { criarServidor } from './server.mjs';

const CHROME = encontrarChrome();

async function subir(t, { marcas = false, dono = true, largura = 1280, altura = 900, rotas } = {}) {
  const raiz = await mkdtemp(join(tmpdir(), 'equipe-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true });
  await writeFile(join(raiz, relativo.pessoas), JSON.stringify({ ana: { dono: true } }));
  await writeFile(arquivoComposioContas(raiz), JSON.stringify({ migrado: true, contas: {} }));
  await writeFile(arquivoAgentes(raiz), JSON.stringify({ agentes: { financas: { nome: 'Finanças', personagem: 'financas', faz: 'Cuida do dinheiro.', instrucoes: '', modelo: 'claude', contas: [], criadoEm: '2026-12-01T00:00:00.000Z' } } }));
  definirSenha(raiz, 'ana', 'senha-da-ana-123');
  if (marcas) {
    await writeFile(arquivoComposioContas(raiz), JSON.stringify({ migrado: true, contas: { gmail_a: { toolkit: 'gmail', dona: 'ana', apelido: 'pessoal' } } }));
    await mkdir(join(raiz, 'estado', 'marcas', 'composio'), { recursive: true }); await writeFile(join(raiz, 'estado', 'marcas', 'composio', 'gmail.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24" fill="red"/></svg>');
  }
  const s = criarServidor({ raiz, agora: () => Date.now(), buscar: async () => ({ json: async () => ({}) }) });
  await new Promise(r => s.listen(0, '127.0.0.1', r)); t.after(() => new Promise(r => s.close(r)));
  const url = `http://127.0.0.1:${s.address().port}`;
  const entrada = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'ana', senha: 'senha-da-ana-123' }) });
  if (!dono) await writeFile(join(raiz, relativo.pessoas), JSON.stringify({ ana: {} })); // rebaixada depois de entrar
  const [nome, valor] = entrada.headers.get('set-cookie').split(';')[0].split('=');
  const navegador = await chromium.launch({ executablePath: CHROME, headless: true }); t.after(() => navegador.close());
  const ctx = await navegador.newContext({ viewport: { width: largura, height: altura } });
  await ctx.addCookies([{ name: nome, value: valor, url }]);
  if (rotas) await rotas(ctx);
  const p = await ctx.newPage(); await p.goto(url + '/'); await p.waitForSelector('.equipe .ag');
  return p;
}

test('dono: dois cartões, Finanças sem .contas vazio, link para a conversa e aside vazio', { skip: !CHROME }, async t => {
  const p = await subir(t);
  assert.equal(await p.locator('.equipe a.ag:not(.novo)').count(), 2);
  assert.equal(await p.locator('h1#t-equipe').textContent(), 'Equipe');
  assert.equal(await p.locator('#t-espera').textContent(), 'Esperando você');
  const fin = p.locator('.ag', { hasText: 'Finanças' });
  assert.equal(await fin.getAttribute('href'), '/conversa?agente=financas');
  assert.equal(await fin.locator('.contas').count(), 0);
  assert.equal(await p.locator('.ag.novo').isVisible(), true);
  assert.equal(await p.locator('.ag.novo').getAttribute('href'), '/agentes/novo');
  await p.waitForFunction(() => document.getElementById('espera').textContent.includes('Nada esperando por você.'));
  assert.equal((await p.locator('#espera').textContent()).trim(), 'Nada esperando por você.');
});

test('celular 390x844: .equipe em 2 colunas e o aside abaixo', { skip: !CHROME }, async t => {
  const p = await subir(t, { largura: 390, altura: 844 });
  const colunas = await p.locator('.equipe').evaluate(e => getComputedStyle(e).gridTemplateColumns.split(' ').length);
  assert.equal(colunas, 2);
  const { fundo, topo } = await p.evaluate(() => ({ fundo: document.querySelector('.equipe').getBoundingClientRect().bottom, topo: document.querySelector('aside').getBoundingClientRect().top }));
  assert.ok(topo > fundo, `aside (${topo}) abaixo de .equipe (${fundo})`);
});

test('colaborador: só o cartão da Revy', { skip: !CHROME }, async t => {
  const p = await subir(t, { dono: false });
  assert.equal(await p.locator('.equipe a.ag:not(.novo)').count(), 1);
  assert.equal(await p.locator('.ag').first().getAttribute('href'), '/conversa?agente=revy');
  assert.equal(await p.locator('.ag .faz').textContent(), 'Seu agente do dia a dia: lembretes, anotações e qualquer pedido.');
  assert.equal(await p.locator('.ag.novo').isHidden(), true);
});

test('aside: pedido pendente com Aceitar/Recusar/Ver na conversa, .cracha no cartão; decidir tira a linha', { skip: !CHROME }, async t => {
  const decididos = [];
  const pedido = { id: 'ap1', agente: 'financas', titulo: 'Pagar a conta <b>de luz</b>?', criado: Date.now() - 120000, expira: Date.now() + 3600000 };
  const p = await subir(t, { rotas: async ctx => {
    let pendentes = [pedido];
    await ctx.route('**/api/aprovacoes/pendentes', r => r.fulfill({ json: { aprovacoes: pendentes } }));
    await ctx.route('**/api/aprovacoes/decidir', r => { decididos.push({ csrf: r.request().headers()['x-painel-csrf'], corpo: r.request().postDataJSON() }); pendentes = []; r.fulfill({ json: { ok: true } }); });
  } });
  const fin = p.locator('a.ag', { hasText: 'Finanças' });
  assert.equal((await fin.locator('.cracha').textContent()).trim(), '1');
  assert.match(await fin.locator('.tag').textContent(), /espera você/);
  assert.equal(await p.locator('a.ag', { hasText: 'Revy' }).locator('.cracha').count(), 0);
  assert.match(await p.locator('a.ag', { hasText: 'Revy' }).locator('.tag').textContent(), /tudo certo/);
  assert.equal(await p.locator('a.ag', { hasText: 'Revy' }).locator('.faz').textContent(), 'Seu agente do dia a dia: lembretes, anotações e qualquer pedido.');
  // O CSP bloqueia style="...": tamanho do avatar e cor do estado têm de vir por CSSOM e classes.
  assert.equal(await fin.locator('.ag-av').evaluate(e => e.getBoundingClientRect().width), 160);
  assert.notEqual(await fin.locator('.tag').evaluate(e => getComputedStyle(e).color), await p.locator('a.ag', { hasText: 'Revy' }).locator('.tag').evaluate(e => getComputedStyle(e).color));
  const linha = p.locator('.aviso');
  assert.equal(await linha.count(), 1);
  assert.equal(await linha.locator('p').textContent(), 'Pagar a conta <b>de luz</b>?'); // texto escapado
  assert.equal(await linha.locator('a.acao').getAttribute('href'), '/conversa?agente=financas');
  assert.deepEqual(await linha.locator('.acao').allTextContents(), ['Aceitar', 'Recusar', 'Ver na conversa']);
  await linha.locator('button[data-d=aceitar]').click();
  await p.waitForFunction(() => !document.querySelector('.aviso'));
  assert.equal(decididos.length, 1);
  assert.deepEqual(decididos[0].corpo, { id: 'ap1', decisao: 'aceitar' });
  assert.ok(decididos[0].csrf);
  assert.equal(await fin.locator('.cracha').count(), 0);
  assert.match(await p.locator('#espera').textContent(), /Nada esperando por você/);
});

test('cartão da Revy mostra a marca baixada da conta (imagem /marcas/composio/gmail.svg)', { skip: !CHROME }, async t => {
  const p = await subir(t, { marcas: true });
  const img = p.locator('a.ag', { hasText: 'Revy' }).locator('.contas .brand-chip image');
  assert.equal(await img.getAttribute('href'), '/marcas/composio/gmail.svg');
});

test('decisão que falha: a linha fica, os botões voltam e o erro aparece', { skip: !CHROME }, async t => {
  const pedido = { id: 'ap2', agente: 'financas', titulo: 'Pagar?', criado: Date.now() - 60000, expira: Date.now() + 3600000 };
  const p = await subir(t, { rotas: async ctx => {
    await ctx.route('**/api/aprovacoes/pendentes', r => r.fulfill({ json: { aprovacoes: [pedido] } }));
    await ctx.route('**/api/aprovacoes/decidir', r => r.fulfill({ status: 409, json: { erro: 'Esse pedido já foi decidido.' } }));
  } });
  await p.locator('.aviso button[data-d=aceitar]').click();
  await p.locator('.aviso .erro').waitFor();
  assert.equal(await p.locator('.aviso .erro').textContent(), 'Esse pedido já foi decidido.');
  assert.equal(await p.locator('.aviso').count(), 1);
  assert.equal(await p.locator('.aviso button[data-d=aceitar]').isDisabled(), false);
});
