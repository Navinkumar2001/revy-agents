// Tela Equipe no servidor de verdade: a Revy em cima, uma linha por agente, "Esperando você" e colaborador só com a Revy.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { encontrarChrome } from '../../ops/arquivos/arquivos.mjs';
import { arquivoAgentes, arquivoComposioContas, relativo } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';
import { registroEmMemoria, conferir, pedidoDeReview } from '../../ops/aprovacao/aprovacao.mjs';
import { previa } from '../../ops/empresa/conversas.mjs';
import { criarServidor } from './server.mjs';

const CHROME = encontrarChrome();
// Um Chrome por arquivo e um contexto por teste: abrir o Chrome a cada teste era boa parte do tempo da checagem.
let navegador;
test.after(async () => { await navegador?.close(); });
// Sem `conversas`, o servidor leria o banco de verdade da máquina (a última mensagem real); aqui ele é o "sem banco".
delete process.env.BRAIN_DB_URL;

async function subir(t, { marcas = false, dono = true, largura = 1280, altura = 900, rotas, semear, agentes, conversas, escuro = false, modulos, esperar = '.equipe .eq-link' } = {}) {
  const raiz = await mkdtemp(join(tmpdir(), 'equipe-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
  await writeFile(join(raiz, relativo.pessoas), JSON.stringify({ ana: { dono: true } }));
  if (modulos) await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos }));
  await writeFile(arquivoComposioContas(raiz), JSON.stringify({ migrado: true, contas: {} }));
  await writeFile(arquivoAgentes(raiz), JSON.stringify({ agentes: agentes ?? { financas: { nome: 'Finanças', personagem: 'financas', faz: 'Cuida do dinheiro.', instrucoes: '', modelo: 'claude', contas: [], criadoEm: '2026-12-01T00:00:00.000Z' } } }));
  definirSenha(raiz, 'ana', 'senha-da-ana-123');
  if (marcas) {
    await writeFile(arquivoComposioContas(raiz), JSON.stringify({ migrado: true, contas: { gmail_a: { toolkit: 'gmail', dona: 'ana', apelido: 'pessoal' } } }));
    await mkdir(join(raiz, 'estado', 'marcas', 'composio'), { recursive: true }); await writeFile(join(raiz, 'estado', 'marcas', 'composio', 'gmail.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24" fill="red"/></svg>');
  }
  const aprovacoes = registroEmMemoria(); if (semear) await semear(aprovacoes);
  const s = criarServidor({ raiz, aprovacoes, agora: () => Date.now(), buscar: async () => ({ json: async () => ({}) }), ...(conversas && { conversas }) });
  await new Promise(r => s.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${s.address().port}`;
  const entrada = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'ana', senha: 'senha-da-ana-123' }) });
  if (!dono) await writeFile(join(raiz, relativo.pessoas), JSON.stringify({ ana: {} })); // rebaixada depois de entrar
  const [nome, valor] = entrada.headers.get('set-cookie').split(';')[0].split('=');
  navegador ??= await chromium.launch({ executablePath: CHROME, headless: true });
  const ctx = await navegador.newContext({ viewport: { width: largura, height: altura } }); t.after(async () => { await ctx.close(); s.closeAllConnections(); await new Promise(r => s.close(r)); });
  await ctx.addCookies([{ name: nome, value: valor, url }]);
  if (escuro) await ctx.addInitScript(() => { localStorage.setItem('revy-tema', 'dark'); });
  if (rotas) await rotas(ctx);
  const p = await ctx.newPage(); await p.goto(url + '/'); if (esperar) await p.waitForSelector(esperar);
  return p;
}

test('dono: duas linhas, Finanças sem .contas vazio, link para a conversa e aside vazio', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t);
  assert.equal(await p.locator('.equipe a.eq-link').count(), 2);
  assert.equal(await p.locator('h1#t-equipe').textContent(), 'Equipe');
  assert.equal(await p.locator('#t-espera').textContent(), 'Esperando você');
  const fin = p.locator('.eq-link', { hasText: 'Finanças' });
  assert.equal(await fin.getAttribute('href'), '/conversa?agente=financas');
  assert.equal(await p.locator('.contas, .brand-chip, .tag').count(), 0, 'sem contas nem "tudo certo" na linha');
  const mais = p.getByRole('link', { name: 'Novo agente' });
  assert.equal(await mais.isVisible(), true);
  assert.equal(await mais.getAttribute('href'), '/agentes/novo');
  assert.equal(await p.locator('.eq-link', { hasText: 'Novo agente' }).count(), 0, 'o cartão Novo agente saiu da lista');
  await p.waitForFunction(() => document.getElementById('espera').textContent.includes('Nada esperando por você.'));
  assert.equal((await p.locator('#espera .nada').textContent()).trim(), 'Nada esperando por você.');
});

test('dono: cada linha tem o botão Configurar, visível, focável e que leva a /agente?id=', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t);
  for (const [nome, id] of [['Revy', 'revy'], ['Finanças', 'financas']]) {
    const b = p.getByRole('link', { name: `Configurar ${nome}` });
    assert.equal(await b.count(), 1);
    assert.equal(await b.isVisible(), true);
    assert.equal(await b.getAttribute('href'), `/agente?id=${id}`);
    await b.focus();
    assert.equal(await b.evaluate(e => e === document.activeElement), true);
  }
  // Engrenagem, não um sol: um contorno fechado com dentes em volta do furo, sem raios soltos.
  const icone = await p.getByRole('link', { name: 'Configurar Revy' }).locator('svg').evaluate((s) => ({ paths: [...s.querySelectorAll('path')].map((x) => x.getAttribute('d')), circulos: s.querySelectorAll('circle').length }));
  assert.equal(icone.paths.length, 1, 'um contorno só');
  assert.match(icone.paths[0], /[zZ]\s*$/, 'contorno fechado');
  assert.equal(icone.circulos, 1, 'o furo do meio');
  await p.getByRole('link', { name: 'Configurar Revy' }).click();
  await p.waitForURL('**/agente?id=revy');
  assert.equal(await p.locator('h1#t-config').textContent(), 'Configurar Revy');
});

test('colaborador: sem botão Configurar', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, { dono: false });
  assert.equal(await p.locator('.eq-config').count(), 0);
});

test('celular 390x844: sem rolagem lateral, o que espera você logo abaixo da Revy e a lista depois', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, { ...comItens, largura: 390, altura: 844 });
  const c = await p.evaluate(() => ({ rolagem: document.documentElement.scrollWidth - innerWidth, revy: document.querySelector('.eq-revy').getBoundingClientRect().bottom, topo: document.querySelector('.lado-espera').getBoundingClientRect().top, fundo: document.querySelector('.lado-espera').getBoundingClientRect().bottom, lista: document.querySelector('#equipe').getBoundingClientRect().top }));
  assert.ok(c.rolagem <= 0, 'sem rolagem lateral');
  assert.ok(c.topo >= c.revy - 1 && c.lista > c.fundo, `Revy (${c.revy}), espera (${c.topo} a ${c.fundo}), lista (${c.lista})`);
});

test('colaborador: só a linha da Revy, sem "+" nem engrenagem', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, { dono: false });
  assert.equal(await p.locator('.equipe a.eq-link').count(), 1);
  assert.equal(await p.locator('.eq-link').first().getAttribute('href'), '/conversa?agente=revy');
  assert.equal(await p.locator('.eq-link .eq-previa').textContent(), 'Seu agente do dia a dia: lembretes, anotações e qualquer pedido.');
  assert.equal(await p.locator('#novo-agente').isHidden(), true);
  assert.equal(await p.getByRole('link', { name: 'Novo agente' }).count(), 0);
  assert.equal(await p.locator('.eq-grupo').count(), 0);
});

test('aside: pedido pendente com Aceitar/Recusar/Abrir conversa, .eq-cracha na linha; decidir tira a linha', { skip: !CHROME, timeout: 60000 }, async t => {
  const decididos = [];
  const pedido = { id: 'ap1', agente: 'financas', caminho: 'telegram', titulo: 'Pagar a conta <b>de luz</b>?', criado: Date.now() - 120000, expira: Date.now() + 3600000 };
  const p = await subir(t, { rotas: async ctx => {
    let pendentes = [pedido];
    await ctx.route('**/api/aprovacoes/pendentes', r => r.fulfill({ json: { aprovacoes: pendentes } }));
    await ctx.route('**/api/aprovacoes/decidir', r => { decididos.push({ csrf: r.request().headers()['x-painel-csrf'], corpo: r.request().postDataJSON() }); pendentes = []; r.fulfill({ json: { ok: true } }); });
  } });
  const fin = p.locator('a.eq-link', { hasText: 'Finanças' });
  assert.equal(await fin.locator('.eq-cracha > [aria-hidden]').textContent(), '1');
  assert.equal(await fin.locator('.eq-cracha .so-leitor').textContent(), '1 pedido esperando você', 'o crachá tem nome acessível');
  assert.notEqual(await fin.locator('.eq-cracha .eq-conta').evaluate(e => getComputedStyle(e).backgroundColor), 'rgba(0, 0, 0, 0)', 'cor de estado');
  assert.equal(await p.locator('a.eq-link', { hasText: 'Revy' }).locator('.eq-cracha').count(), 0);
  assert.equal(await p.locator('a.eq-link', { hasText: 'Revy' }).locator('.eq-previa').textContent(), 'Seu agente do dia a dia: lembretes, anotações e qualquer pedido.');
  // O CSP bloqueia style="...": o tamanho do avatar tem de vir por CSSOM.
  assert.equal(await p.locator('#espera .ag-av').evaluate(e => e.getBoundingClientRect().width), 44);
  assert.match(await fin.locator('.ag-av img').getAttribute('src'), /financas-rosto\.png$/, 'o rosto no círculo');
  assert.match(await p.locator('.eq-revy .ag-av img').getAttribute('src'), /revy\.png$/, 'a Revy inteira');
  const linha = p.locator('#espera .aviso');
  assert.equal(await linha.count(), 1);
  assert.equal(await linha.locator('p').textContent(), 'Pagar a conta <b>de luz</b>?'); // texto escapado
  assert.equal(await linha.locator('a.acao').getAttribute('href'), '/conversa');
  assert.deepEqual(await linha.locator('.acao').allTextContents(), ['Aceitar', 'Recusar', 'Abrir conversa'], 'o mesmo texto do sino e do cartão do quadro');
  await linha.locator('button[data-d=aceitar]').click();
  await p.waitForFunction(() => !document.querySelector('#espera .aviso'));
  assert.equal(decididos.length, 1);
  assert.deepEqual(decididos[0].corpo, { id: 'ap1', decisao: 'aceitar' });
  assert.ok(decididos[0].csrf);
  assert.equal(await fin.locator('.eq-cracha').count(), 0);
  assert.match(await p.locator('#espera').textContent(), /Nada esperando por você/);
});

test('aside: pedido de review mostra só a PR, quantos comentários e "Ver review"; as decisões ficam escondidas na linha, sem Abrir conversa; tudo como texto', { skip: !CHROME, timeout: 60000 }, async t => {
  const decididos = [];
  const comentario = '<img src=x onerror="window.__xss=1"> Missing null check.';
  const pedido = { id: 'rev1', tipo: 'review', agente: 'financas', caminho: 'rotina', sessao: null, titulo: 'Enviar o review da #530', onde: 'GitHub', detalhes: [['PR', '#530 de ana'], ['Comentários', '1'], ['src/a.ts:12', comentario]], criado: Date.now() - 60000, expira: Date.now() + 7 * 864e5 };
  const p = await subir(t, { rotas: async ctx => {
    let pendentes = [pedido];
    await ctx.route('**/api/aprovacoes/pendentes', r => r.fulfill({ json: { aprovacoes: pendentes } }));
    await ctx.route('**/api/aprovacoes/decidir', r => { decididos.push(r.request().postDataJSON()); pendentes = []; r.fulfill({ json: { ok: true } }); });
  } });
  const linha = p.locator('#espera .aviso');
  await linha.waitFor();
  assert.equal(await linha.locator('p').textContent(), 'Enviar o review da #530');
  assert.equal(await linha.locator('.pedido-resumo').textContent(), '#530 de ana, 1 comentário no código');
  assert.equal(await linha.locator('.pedido-linhas').count(), 0);
  assert.equal(await linha.getByText('Abrir conversa').count(), 0);
  assert.deepEqual(await linha.locator('.acoes button:visible').allTextContents(), ['Ver review']);
  assert.equal(await linha.locator('.q img').count(), 0);
  assert.equal(await p.evaluate(() => window.__xss), undefined);
  await linha.getByRole('button', { name: 'Ver review' }).click();
  await p.locator('dialog[open]').getByRole('button', { name: 'Enviar', exact: true }).click();
  await p.waitForFunction(() => !document.querySelector('#espera .aviso'));
  assert.deepEqual(decididos, [{ id: 'rev1', decisao: 'aceitar' }]);
});

test('aside: pedido de review tem "Abrir no GitHub" em texto ao lado do "Ver review", montado do repositório e do número; slug estranho fica sem link', { skip: !CHROME, timeout: 60000 }, async t => {
  const pedido = (id, n, review) => ({ id, tipo: 'review', agente: 'financas', caminho: 'rotina', sessao: null, titulo: `Enviar o review da #${n}`, onde: 'GitHub', detalhes: [['PR', `#${n} de ana`]], criado: Date.now() - 60000, expira: Date.now() + 7 * 864e5, texto: 'aviso', review });
  const pedidos = [
    pedido('rev1', 530, { slug: 'acme/app', numero: 530, url: 'https://evil.example/phish', corpo: 'Ship.', comentarios: [] }),
    pedido('rev2', 531, { slug: 'evil.example/x/y', numero: 531, url: 'https://github.com/acme/app/pull/531', corpo: 'Ship.', comentarios: [] }),
  ];
  const p = await subir(t, { rotas: async ctx => { await ctx.route('**/api/aprovacoes/pendentes', r => r.fulfill({ json: { aprovacoes: pedidos } })); } });
  const [boa, ruim] = [p.locator('#espera .aviso').nth(0), p.locator('#espera .aviso').nth(1)];
  await ruim.waitFor();
  const ir = boa.getByRole('link', { name: 'Abrir no GitHub' });
  assert.deepEqual([await ir.getAttribute('href'), await ir.getAttribute('target'), await ir.getAttribute('rel')], ['https://github.com/acme/app/pull/530', '_blank', 'noopener noreferrer'], 'do slug e do número, nunca da url');
  assert.deepEqual(await boa.locator('.acoes > :visible').allTextContents(), ['Ver review', 'Abrir no GitHub'], 'só o botão e o link');
  assert.equal(await boa.locator('.acoes a.acao.fantasma').count(), 1, 'link em texto, não botão cheio');
  assert.equal(await ruim.getByRole('link', { name: 'Abrir no GitHub' }).count(), 0);
  assert.equal(await p.locator('a[href*="evil.example"]').count(), 0);
});

test('aside: em inglês o review também sai sem "Open chat", e o pedido comum com ele', { skip: !CHROME, timeout: 60000 }, async t => {
  const base = { agente: 'financas', caminho: 'rotina', criado: Date.now() - 60000, expira: Date.now() + 36e5 };
  const p = await subir(t, { rotas: async ctx => {
    await ctx.addCookies([{ name: 'painel_idioma', value: 'en', url: 'http://127.0.0.1' }]);
    await ctx.route('**/api/aprovacoes/pendentes', r => r.fulfill({ json: { aprovacoes: [{ ...base, id: 'r1', tipo: 'review', titulo: 'x', detalhes: [['PR', '#1 de ana']] }, { ...base, id: 'c1', caminho: 'telegram', titulo: 'y' }] } }));
  } });
  assert.deepEqual(await p.locator('#espera .aviso').nth(0).locator('.acoes > :visible').allTextContents(), ['See review']);
  assert.deepEqual(await p.locator('#espera .aviso').nth(1).locator('.acoes > :visible').allTextContents(), ['Accept', 'Decline', 'Open chat']);
});

test('aside: "Ver review" abre o pop-up com o corpo e os comentários como texto; Esc fecha e o foco volta; Descartar no rodapé decide pela linha', { skip: !CHROME, timeout: 60000 }, async t => {
  const decididos = [];
  const corpo = 'Resumo.\n\n<img src=x onerror="window.__xss=1"> linha dois';
  const review = { slug: 'acme/app', numero: 530, url: 'https://github.com/acme/app/pull/530', corpo, comentarios: [{ caminho: 'src/a.ts', linha: 12, texto: 'Missing null check.\nDe novo.' }] };
  const pedido = { id: 'rev1', tipo: 'review', agente: 'financas', caminho: 'rotina', sessao: null, titulo: 'Enviar o review da #530', onde: 'GitHub', detalhes: [['PR', '#530 de ana']], criado: Date.now() - 60000, expira: Date.now() + 7 * 864e5, texto: 'aviso', review };
  const p = await subir(t, { rotas: async ctx => {
    let pendentes = [pedido];
    await ctx.route('**/api/aprovacoes/pendentes', r => r.fulfill({ json: { aprovacoes: pendentes } }));
    await ctx.route('**/api/aprovacoes/decidir', r => { decididos.push(r.request().postDataJSON()); pendentes = []; r.fulfill({ json: { ok: true } }); });
  } });
  const linha = p.locator('#espera .aviso');
  await linha.waitFor();
  assert.deepEqual(await linha.locator('.acoes button[data-id]').allTextContents(), ['Enviar', 'Aprovar', 'Pedir mudanças', 'Descartar']);
  const ver = linha.getByRole('button', { name: 'Ver review' });
  await ver.click();
  const d = p.locator('dialog.rev-pop[open]');
  await d.waitFor();
  assert.equal(await d.locator('h2').textContent(), 'Review da PR #530');
  const ir = d.getByRole('link', { name: 'Abrir a PR no GitHub' });
  assert.deepEqual([await ir.getAttribute('href'), await ir.getAttribute('target'), await ir.getAttribute('rel')], ['https://github.com/acme/app/pull/530', '_blank', 'noopener noreferrer']);
  assert.equal(await d.locator('.rev-pop-corpo').textContent(), corpo);
  assert.deepEqual(await d.locator('.rev-pop-com code').allTextContents(), ['src/a.ts:12']);
  assert.equal(await d.locator('img').count(), 0);
  assert.equal(await p.evaluate(() => window.__xss), undefined);
  assert.deepEqual(await d.locator('footer button').allTextContents(), ['Enviar', 'Aprovar', 'Pedir mudanças', 'Descartar']);
  await p.keyboard.press('Escape');
  await p.waitForFunction(() => !document.querySelector('dialog.rev-pop[open]'));
  assert.equal(await p.evaluate(() => document.activeElement?.textContent), 'Ver review');
  await ver.click(); await d.waitFor();
  await d.getByRole('button', { name: 'Descartar' }).click();
  await p.waitForFunction(() => !document.querySelector('#espera .aviso'));
  assert.deepEqual(decididos, [{ id: 'rev1', decisao: 'recusar' }]);
});

test('aside: a explicação em português aparece no cartão e no topo do pop-up, como texto', { skip: !CHROME, timeout: 60000 }, async t => {
  const explicacao = process.env.FOTOS ? 'A PR troca a exigência de ticket do Linear por issue do GitHub. Está certa e testada. Achei só um detalhe: se alguém escrever "Fixes #535" e o 535 for uma PR, o check passa mas o anúncio do preview falha. Recomendo aprovar.' : 'A PR troca o ticket. <b>Recomendo aprovar.</b>';
  const review = { slug: 'acme/app', numero: 530, url: 'https://github.com/acme/app/pull/530', corpo: 'Ship.', explicacao, comentarios: [] };
  const pedido = { id: 'rev1', tipo: 'review', agente: 'financas', caminho: 'rotina', sessao: null, titulo: 'Enviar o review da #530', onde: 'GitHub', detalhes: [['PR', '#530 de ana'], ['Comentários', '0']], criado: Date.now() - 60000, expira: Date.now() + 7 * 864e5, texto: 'aviso', review };
  const p = await subir(t, { rotas: async ctx => { await ctx.route('**/api/aprovacoes/pendentes', r => r.fulfill({ json: { aprovacoes: [pedido] } })); } });
  const linha = p.locator('#espera .aviso');
  await linha.waitFor();
  assert.equal(await linha.locator('.pedido-explica').textContent(), explicacao);
  assert.equal(await linha.locator('.pedido-resumo').textContent(), '#530 de ana');
  assert.equal(await linha.locator('b').count(), 0);
  await linha.getByRole('button', { name: 'Ver review' }).click();
  const d = p.locator('dialog[open]');
  assert.equal(await d.locator('.rev-pop-explica').textContent(), explicacao);
  assert.equal(await d.locator('b').count(), 0);
  assert.equal(await d.locator('.rev-pop-sub').textContent(), 'A review, como vai para o GitHub');
  if (process.env.FOTOS) { await d.press('Escape'); await p.setViewportSize({ width: 1440, height: 900 }); await p.waitForTimeout(600); await p.screenshot({ path: join(process.env.FOTOS, 'review-cartao.png') }); await linha.getByRole('button', { name: 'Ver review' }).click(); await p.waitForTimeout(400); await p.screenshot({ path: join(process.env.FOTOS, 'review-pop-explica.png') }); }
});

test('servidor: /api/aprovacoes/pendentes leva ao dono o corpo e os comentários do review, sem id do rascunho, cabeça nem assinatura; o pop-up abre com eles', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, { semear: async (registro) => {
    await registro.gravar(pedidoDeReview({ cron: { id: 'r1' }, pessoa: 'ana', slug: 'acme/app', numero: 7, autor: 'bia', url: 'https://github.com/acme/app/pull/7', reviewId: 4141, cabeca: 'c'.repeat(40), assinatura: 'd'.repeat(64), corpo: 'Resumo\nlinha 2', comentarios: [{ caminho: 'src/a.ts', linha: 3, texto: 'x' }], texto: 'aviso' }));
  } });
  const r = await p.evaluate(async () => (await (await fetch('/api/aprovacoes/pendentes', { cache: 'no-store' })).json()).aprovacoes);
  assert.equal(r.length, 1);
  assert.deepEqual(r[0].review, { slug: 'acme/app', numero: 7, url: 'https://github.com/acme/app/pull/7', corpo: 'Resumo\nlinha 2', explicacao: null, comentarios: [{ caminho: 'src/a.ts', linha: 3, texto: 'x' }] });
  assert.equal(r[0].texto, 'aviso');
  const json = JSON.stringify(r);
  assert.ok(!json.includes('4141') && !json.includes('c'.repeat(40)) && !json.includes('d'.repeat(64)), json);
  await p.locator('#espera .aviso').getByRole('button', { name: 'Ver review' }).click();
  assert.equal(await p.locator('dialog.rev-pop[open] .rev-pop-corpo').textContent(), 'Resumo\nlinha 2');
});

test('aside: Aprovar e Pedir mudanças do pedido de review decidem aceitar com o evento; pedido comum não ganha os botões', { skip: !CHROME, timeout: 60000 }, async t => {
  for (const [rotulo, evento] of [['Aprovar', 'APPROVE'], ['Pedir mudanças', 'REQUEST_CHANGES']]) {
    const decididos = [];
    const pedido = { id: 'rev1', tipo: 'review', agente: 'financas', caminho: 'rotina', sessao: null, titulo: 'Enviar o review da #530', onde: 'GitHub', detalhes: [['PR', '#530 de ana']], criado: Date.now() - 60000, expira: Date.now() + 7 * 864e5 };
    const p = await subir(t, { rotas: async ctx => {
      let pendentes = [pedido];
      await ctx.route('**/api/aprovacoes/pendentes', r => r.fulfill({ json: { aprovacoes: pendentes } }));
      await ctx.route('**/api/aprovacoes/decidir', r => { decididos.push(r.request().postDataJSON()); pendentes = []; r.fulfill({ json: { ok: true } }); });
    } });
    const linha = p.locator('#espera .aviso');
    await linha.waitFor();
    await linha.getByRole('button', { name: 'Ver review' }).click();
    await p.locator('dialog[open]').getByRole('button', { name: rotulo, exact: true }).click();
    await p.waitForFunction(() => !document.querySelector('#espera .aviso'));
    assert.deepEqual(decididos, [{ id: 'rev1', decisao: 'aceitar', evento }]);
  }
  const comum = { id: 'ap1', agente: 'financas', caminho: 'telegram', titulo: 'Pagar?', criado: Date.now() - 60000, expira: Date.now() + 3600000 };
  const p = await subir(t, { rotas: async ctx => { await ctx.route('**/api/aprovacoes/pendentes', r => r.fulfill({ json: { aprovacoes: [comum] } })); } });
  await p.locator('#espera .aviso').waitFor();
  assert.deepEqual(await p.locator('#espera .aviso .acoes button').allTextContents(), ['Aceitar', 'Recusar']);
});

test('decisão que falha: a linha fica, os botões voltam e o erro aparece', { skip: !CHROME, timeout: 60000 }, async t => {
  const pedido = { id: 'ap2', agente: 'financas', caminho: 'telegram', titulo: 'Pagar?', criado: Date.now() - 60000, expira: Date.now() + 3600000 };
  const p = await subir(t, { rotas: async ctx => {
    await ctx.route('**/api/aprovacoes/pendentes', r => r.fulfill({ json: { aprovacoes: [pedido] } }));
    await ctx.route('**/api/aprovacoes/decidir', r => r.fulfill({ status: 409, json: { erro: 'Esse pedido já foi decidido.' } }));
  } });
  await p.locator('#espera .aviso button[data-d=aceitar]').click();
  await p.locator('#espera .aviso .erro').waitFor();
  assert.equal(await p.locator('#espera .aviso .erro').textContent(), 'Esse pedido já foi decidido.');
  assert.equal(await p.locator('#espera .aviso').count(), 1);
  assert.equal(await p.locator('#espera .aviso button[data-d=aceitar]').isDisabled(), false);
});

test('decidir mostra o anel no botão até o servidor responder, e o clique duplo manda uma vez só', { skip: !CHROME, timeout: 60000 }, async t => {
  const comum = { id: 'ap3', agente: 'financas', caminho: 'telegram', titulo: 'Pagar?', criado: Date.now() - 60000, expira: Date.now() + 3600000 };
  const review = { ...comum, id: 'ap4', tipo: 'review', titulo: 'x', detalhes: [['PR', '#1 de ana']], review: { corpo: 'Olhei.', comentarios: [] } };
  let soltar, posts = 0;
  const p = await subir(t, { rotas: async ctx => {
    await ctx.route('**/api/aprovacoes/pendentes', r => r.fulfill({ json: { aprovacoes: [comum, review] } }));
    await ctx.route('**/api/aprovacoes/decidir', async r => { posts++; await new Promise(ok => { soltar = ok; }); await r.fulfill({ status: 409, json: { erro: 'Não deu.' } }); });
  } });
  const linha = p.locator('#espera .aviso').first(), b = linha.locator('button[data-d=aceitar]');
  await b.click();
  await linha.locator('button[aria-busy=true] .anel').waitFor();
  assert.equal(await b.isDisabled(), true); assert.equal(await linha.locator('button[data-d=recusar]').isDisabled(), true);
  await b.click({ force: true }).catch(() => {});
  soltar(); await linha.locator('.erro').waitFor();
  await p.waitForFunction(() => !document.querySelector('#espera [aria-busy=true]'));
  assert.equal(await b.textContent(), 'Aceitar'); assert.equal(await b.isDisabled(), false); assert.equal(posts, 1);

  const doReview = p.locator('#espera .aviso').nth(1);
  await doReview.locator('button[data-ver]').click();
  await p.locator('dialog[open] .rev-pop-pri').click();
  await doReview.locator('button[data-ver][aria-busy=true] .anel').waitFor();
  soltar(); await doReview.locator('.erro').waitFor(); assert.equal(posts, 2);
});

test('aside: pedido feito na conversa do painel leva à conversa em vez de decidir por POST', { skip: !CHROME, timeout: 60000 }, async t => {
  let posts = 0;
  const pedido = { id: 'ap3', agente: 'financas', caminho: 'painel', sessao: 'sess-9', titulo: 'Pagar?', criado: Date.now() - 60000, expira: Date.now() + 3600000 };
  const p = await subir(t, { rotas: async ctx => {
    await ctx.route('**/api/aprovacoes/pendentes', r => r.fulfill({ json: { aprovacoes: [pedido] } }));
    await ctx.route('**/api/aprovacoes/decidir', r => { posts++; r.fulfill({ json: { ok: true } }); });
    await ctx.route('**/conversa**', r => r.fulfill({ contentType: 'text/html', body: '<title>conversa</title>' }));
  } });
  assert.equal(await p.locator('#espera .aviso a.acao').getAttribute('href'), '/conversa?abrir=sess-9');
  await p.locator('#espera .aviso button[data-d=aceitar]').click();
  await p.waitForURL(u => u.pathname === '/conversa' && u.search === '?abrir=sess-9&aprov=ap3&decisao=aceitar');
  assert.equal(await p.evaluate(() => sessionStorage.getItem('revy-decisao')), 'ap3 aceitar', 'o clique vai anotado: sem ele a conversa não decide');
  assert.equal(posts, 0);
});

test('aside: pedido real de uma entrada do dono (ana--financas) aparece no cartão e na linha, com o rosto de Finanças', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, { semear: reg => conferir(reg, { agente: 'ana--financas', chave: 'agent:ana--financas:main', sessao: 'sess-1', toolName: 'composio__GMAIL_SEND_EMAIL', params: { recipient_email: 'joao@x.com', subject: 'Oi', body: 'oi' } }, Date.now()) });
  await p.locator('#espera .aviso').waitFor();
  assert.equal(await p.locator('#espera .aviso').count(), 1);
  assert.match(await p.locator('#espera .aviso p').textContent(), /joao@x.com/);
  assert.equal(await p.locator('#espera .aviso strong').textContent(), 'Finanças');
  assert.equal(await p.locator('#espera .aviso').getAttribute('aria-label'), 'Pedido de Finanças');
  const fin = p.locator('a.eq-link', { hasText: 'Finanças' });
  assert.equal(await fin.locator('.eq-cracha > [aria-hidden]').textContent(), '1');
  assert.equal(await p.locator('a.eq-link', { hasText: 'Revy' }).locator('.eq-cracha').count(), 0);
  const rosto = await p.locator('#espera .aviso .ag-av').innerHTML(), rostoCartao = await fin.locator('.ag-av').innerHTML();
  assert.ok(rosto.length > 0 && rostoCartao.length > 0);
});

test('aside: pedido de agente apagado mostra "Agente apagado" com o rosto da Revy', { skip: !CHROME, timeout: 60000 }, async t => {
  const pedido = { id: 'ap4', agente: 'sumiu', caminho: 'telegram', titulo: 'Pagar?', criado: Date.now() - 60000, expira: Date.now() + 3600000 };
  const p = await subir(t, { rotas: async ctx => { await ctx.route('**/api/aprovacoes/pendentes', r => r.fulfill({ json: { aprovacoes: [pedido] } })); } });
  await p.locator('#espera .aviso').waitFor();
  assert.equal(await p.locator('#espera .aviso strong').textContent(), 'Agente apagado');
  assert.equal(await p.locator('#espera .aviso .ag-av').getAttribute('data-p') ?? 'revy', await p.locator('a.eq-link', { hasText: 'Revy' }).locator('.ag-av').getAttribute('data-p') ?? 'revy');
});

test('aside: pedido de colaborador mostra "Ana pediu pelo Finanças: título" e Aceitar decide por POST mesmo com caminho painel', { skip: !CHROME, timeout: 60000 }, async t => {
  const decididos = [];
  const pedido = { id: 'ap9', agente: 'financas', pessoa: 'ana', aprovador: 'gustavo', caminho: 'painel', sessao: 'sess-ana', titulo: 'Enviar <i>e-mail</i>?', criado: Date.now() - 60000, expira: Date.now() + 3600000 };
  const p = await subir(t, { rotas: async ctx => {
    let pendentes = [pedido];
    await ctx.route('**/api/aprovacoes/pendentes', r => r.fulfill({ json: { aprovacoes: pendentes } }));
    await ctx.route('**/api/aprovacoes/decidir', r => { decididos.push(r.request().postDataJSON()); pendentes = []; r.fulfill({ json: { ok: true } }); });
  } });
  const linha = p.locator('#espera .aviso');
  assert.equal(await linha.locator('p').textContent(), 'Ana pediu pelo Finanças: Enviar <i>e-mail</i>?');
  assert.equal(await linha.locator('.ag-av').count(), 1);
  await linha.locator('button[data-d=aceitar]').click();
  await p.waitForFunction(() => !document.querySelector('#espera .aviso'));
  assert.deepEqual(decididos, [{ id: 'ap9', decisao: 'aceitar' }]);
  assert.match(p.url(), /\/$/); // não navegou
});

test('aside: pedido de colaborador para agente apagado diz "Agente apagado"', { skip: !CHROME, timeout: 60000 }, async t => {
  const pedido = { id: 'ap8', agente: 'sumiu', pessoa: 'ana', aprovador: 'gustavo', caminho: 'telegram', titulo: 'X?', criado: Date.now(), expira: Date.now() + 3600000 };
  const p = await subir(t, { rotas: async ctx => { await ctx.route('**/api/aprovacoes/pendentes', r => r.fulfill({ json: { aprovacoes: [pedido] } })); } });
  assert.equal(await p.locator('#espera .aviso p').textContent(), 'Ana pediu pelo Agente apagado: X?');
});

test('colaborador: o próprio pedido mostra "Esperando Marta decidir" (o nome, não o id) e nenhum botão', { skip: !CHROME, timeout: 60000 }, async t => {
  const pedido = { id: 'ap7', agente: 'revy', pessoa: 'ana', aprovador: 'dono-1', aprovadorNome: 'Marta', caminho: 'telegram', titulo: 'Enviar?', criado: Date.now(), expira: Date.now() + 3600000 };
  const p = await subir(t, { dono: false, rotas: async ctx => { await ctx.route('**/api/aprovacoes/pendentes', r => r.fulfill({ json: { aprovacoes: [pedido] } })); } });
  const linha = p.locator('#espera .aviso');
  assert.match(await linha.textContent(), /Esperando Marta decidir/);
  assert.doesNotMatch(await linha.textContent(), /dono-1/);
  assert.equal(await linha.locator('button').count(), 0);
});

test('Esperando você: card do Desenvolvedor vira "Aprovar spec: <título>" com link para a conversa, sem HTML do título', { skip: !CHROME, timeout: 60000 }, async t => {
  const conversa = '00000000-0000-4000-8000-000000000007';
  const p = await subir(t, { rotas: async ctx => {
    await ctx.route('**/api/esteira/esperando', r => r.fulfill({ json: { itens: [{ numero: 7, titulo: 'Tela <b>X</b>', tipo: 'aprovar', conversa }] } }));
  } });
  const item = p.locator('#espera a.card-esperando');
  assert.equal(await item.count(), 1);
  assert.equal(await item.locator('p').textContent(), 'Aprovar spec: Tela <b>X</b>');
  assert.equal(await item.getAttribute('href'), `/conversa?abrir=${conversa}`);
  assert.equal(await p.locator('#espera .nada').count(), 0);
});


test('Esperando você: comentário pendente na PR vira "Comentário na PR: <título>" com link para a conversa', { skip: !CHROME, timeout: 60000 }, async t => {
  const conversa = '00000000-0000-4000-8000-000000000007';
  const p = await subir(t, { rotas: async ctx => {
    await ctx.route('**/api/esteira/esperando', r => r.fulfill({ json: { itens: [{ numero: 7, titulo: 'Tela <b>X</b>', tipo: 'comentario', conversa }] } }));
  } });
  const item = p.locator('#espera a.card-esperando');
  assert.equal(await item.count(), 1);
  assert.equal(await item.locator('p').textContent(), 'Comentário na PR: Tela <b>X</b>');
  assert.equal(await item.getAttribute('href'), `/conversa?abrir=${conversa}`);
});
test('Esperando você: card com tela vira "Aprovar spec e tela: <título>"; sem tela fica "Aprovar spec"', { skip: !CHROME, timeout: 60000 }, async t => {
  const conversa = '00000000-0000-4000-8000-000000000007';
  const p = await subir(t, { rotas: async ctx => {
    await ctx.route('**/api/esteira/esperando', r => r.fulfill({ json: { itens: [{ numero: 7, titulo: 'Tela de contas', tipo: 'aprovar', comTela: true, conversa }, { numero: 8, titulo: 'Só a API', tipo: 'aprovar', comTela: false, conversa: conversa.replace(/7$/, '8') }] } }));
  } });
  const itens = p.locator('#espera a.card-esperando p');
  await itens.first().waitFor();
  assert.deepEqual(await itens.allTextContents(), ['Aprovar spec e tela: Tela de contas', 'Aprovar spec: Só a API']);
});

test('módulo desligado: /api/esteira/esperando dá 404 e a Equipe desenha sem erro no console', { skip: !CHROME, timeout: 60000 }, async t => {
  const erros = [];
  const p = await subir(t, { rotas: async ctx => { ctx.on('page', pg => pg.on('pageerror', e => erros.push(e.message))); } });
  assert.equal(await p.locator('.equipe a.eq-link').count(), 2);
  assert.equal(await p.locator('#espera .nada').textContent(), 'Nada esperando por você.');
  assert.deepEqual(erros, []);
});

// "Esperando você" fica ao lado da Revy, com o mesmo topo (embaixo dela no celular); vazio, é uma frase no mesmo painel.
const CONVERSA = '00000000-0000-4000-8000-000000000007';
const comItens = { rotas: async ctx => { await ctx.route('**/api/esteira/esperando', r => r.fulfill({ json: { itens: [{ numero: 7, titulo: 'Tela de contas', tipo: 'aprovar', conversa: CONVERSA }, { numero: 8, titulo: 'Qual repositório?', tipo: 'pergunta', conversa: CONVERSA.replace(/7$/, '8') }] } })); } };
for (const [largura, altura] of [[1440, 900], [1920, 1080], [390, 844]]) {
  for (const [estado, opcoes] of [['vazio', {}], ['lista', comItens]]) {
    test(`Esperando você ao lado da Revy, ${estado}, a ${largura} px`, { skip: !CHROME, timeout: 60000 }, async t => {
      const p = await subir(t, { ...opcoes, largura, altura });
      const painel = p.locator('aside.lado-espera');
      await painel.waitFor();
      if (estado === 'lista') await p.locator('#espera a.card-esperando').first().waitFor(); else await p.locator('#espera .vazio').waitFor();
      const c = await painel.evaluate(e => { const r = e.getBoundingClientRect(), revy = document.querySelector('.eq-revy').getBoundingClientRect(), cad = e.closest('.equipe').getBoundingClientRect(); return { revyDireita: revy.right, revyTopo: revy.top, revyFundo: revy.bottom, dentro: r.left >= cad.left && r.right <= cad.right, x: r.left, w: r.width, topo: r.top, fundo: r.bottom, rolagem: document.documentElement.scrollWidth - innerWidth }; });
      assert.ok(c.dentro, 'dentro da tela da Equipe');
      assert.ok(c.rolagem <= 0, 'sem rolagem lateral');
      assert.ok(c.x + c.w <= largura + 0.5, 'painel dentro da tela');
      if (largura >= 1440) assert.ok(c.x >= c.revyDireita && Math.abs(c.topo - c.revyTopo) <= 1 && (estado === 'lista' || Math.abs(c.fundo - c.revyFundo) <= 1), 'ao lado da Revy, mesmo topo; vazio, a mesma altura');
      else assert.ok(c.topo >= c.revyFundo - 1, 'embaixo da Revy');
      if (estado === 'lista') {
        assert.equal(await p.locator('#espera-n').textContent(), '2');
        const links = await p.locator('#espera a.card-esperando').evaluateAll(l => l.map(a => a.getAttribute('href')));
        assert.deepEqual(links, [`/conversa?abrir=${CONVERSA}`, `/conversa?abrir=${CONVERSA.replace(/7$/, '8')}`]);
        assert.match(await p.locator('#espera a.card-esperando').first().textContent(), /Abrir conversa/);
      } else {
        assert.equal(await p.locator('#espera-n').isHidden(), true);
        assert.match(await p.locator('#espera .vazio').textContent(), /Nada esperando por você\./);
      }
    });
  }
}

// A lista: ordem, grupos, hora, prévia e banco fora.
const reg = (nome, personagem, extra = {}) => ({ nome, personagem, faz: `Faz coisas de ${nome}.`, instrucoes: '', contas: [], criadoEm: '2026-12-01T00:00:00.000Z', ...extra });
const REGISTRO = { agentes: {
  ana: reg('Ana', 'agenda', { papel: 'Agente', grupo: 'Trabalho', criadoEm: '2026-12-01T00:00:01.000Z' }),
  vic: reg('Vic', 'financas', { grupo: 'Pessoal', criadoEm: '2026-12-01T00:00:02.000Z' }),
  solto: reg('Solto', 'ideias', { papel: 'Ajudante', criadoEm: '2026-12-01T00:00:03.000Z' }),
  calvin: reg('Calvin', 'carreira', { papel: 'Escritor', grupo: 'Trabalho', criadoEm: '2026-12-01T00:00:04.000Z' }),
  paty: reg('Paty', 'vendas', { papel: 'Secretária', grupo: 'trabalho', criadoEm: '2026-12-01T00:00:05.000Z' }),
  bob: reg('Bob', 'atendimento', { grupo: 'Ácidos', criadoEm: '2026-12-01T00:00:06.000Z' }),
  zeca: reg('Zeca', 'divulgacao', { criadoEm: '2026-12-01T00:00:07.000Z' }),
} };
const meioDia = (dias) => { const d = new Date(); d.setDate(d.getDate() + dias); d.setHours(12, 0, 0, 0); return d.toISOString(); };

test('ordem: Revy em destaque, soltos sem título, grupos em ordem alfabética, criação dentro do grupo', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, { agentes: REGISTRO.agentes });
  assert.deepEqual(await p.locator('.eq-link .eq-nome b').allTextContents(), ['Revy', 'Solto', 'Zeca', 'Bob', 'Vic', 'Ana', 'Calvin', 'Paty']);
  assert.deepEqual(await p.locator('.eq-grupo h2').allTextContents(), ['Ácidos', 'Pessoal', 'Trabalho']);
  assert.equal(await p.locator('.eq-revy').count(), 1);
  assert.equal(await p.locator('.eq-revy .eq-nome b').textContent(), 'Revy');
  // A Revy fica em cima, fora da lista; os soltos, na lista sem título; os grupos têm o deles.
  assert.equal(await p.locator('#revy .eq-revy').count(), 1);
  assert.equal(await p.locator('#equipe > .eq-lista .eq-nome b').count(), 2);
  // A linha é neutra; a cor do personagem fica só no círculo do rosto, uma por personagem.
  const fundo = (s) => p.locator(s).evaluateAll((l) => l.map((e) => getComputedStyle(e).backgroundColor));
  assert.deepEqual(new Set(await fundo('#equipe .eq-item')), new Set(['rgba(0, 0, 0, 0)']));
  const tons = await fundo('#equipe .eq-item .ag-av');
  assert.equal(new Set(tons).size, 7, `sete personagens, sete tons: ${tons.join(' ')}`);
  assert.deepEqual(await p.locator('.eq-papel').allTextContents(), ['Ajudante', 'Agente', 'Escritor', 'Secretária']);
});

test('link da linha e engrenagem são irmãos, e a engrenagem tem alvo de 44px que recebe o clique', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t);
  assert.equal(await p.locator('a a').count(), 0, 'nenhum link dentro de link');
  const item = p.locator('.eq-item', { hasText: 'Finanças' });
  assert.equal(await item.locator(':scope > a').count(), 2);
  const caixa = await item.locator('.eq-config').boundingBox();
  assert.ok(caixa.width >= 44 && caixa.height >= 44);
  await item.hover();
  const alvo = await p.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('a')?.className, [caixa.x + caixa.width / 2, (await item.locator('.eq-config').boundingBox()).y + caixa.height / 2]);
  assert.equal(alvo, 'eq-config', 'por cima do link da capa');
});

test('prévia: a última mensagem e a hora, "Você:" nas minhas; sem conversa vale o "faz" sem hora; resposta que não diz nada vira o "faz"', { skip: !CHROME, timeout: 60000 }, async t => {
  const ultimas = { revy: { quando: meioDia(0), texto: 'Bom dia para você', minha: false }, ana: { quando: meioDia(-1), texto: 'Mês fechado', minha: true }, vic: { quando: meioDia(0), texto: '42.', minha: false }, bob: { quando: meioDia(-20), texto: previa('Achei três voos. O mais barato sai dia 12 à noite. Os outros dois têm uma parada longa em Madri, então eu não recomendaria nenhum deles para quem viaja com criança.'), minha: false } };
  const p = await subir(t, { agentes: REGISTRO.agentes, conversas: { ultimasPorAgente: async () => ultimas } });
  const linha = (nome) => p.locator('.eq-item', { hasText: nome });
  const [texto, hora] = [(n) => linha(n).locator('.eq-previa').textContent(), (n) => linha(n).locator('time').allTextContents()];
  assert.equal(await texto('Revy'), 'Bom dia para você');
  assert.equal(await p.locator('.eq-revy time').count(), 0, 'a Revy não mostra hora');
  assert.deepEqual([await texto('Ana'), await hora('Ana')], ['Você: Mês fechado', ['ontem']]);
  assert.deepEqual([await texto('Vic'), await hora('Vic')], ['Faz coisas de Vic.', ['12:00']]);
  assert.equal(await texto('Bob'), 'Achei três voos. O mais barato sai dia 12 à noite.', 'cortado na última frase inteira');
  assert.deepEqual([await texto('Calvin'), await hora('Calvin')], ['Faz coisas de Calvin.', []]);
});

test('prévia com HTML vira texto: nada é desenhado nem executado', { skip: !CHROME, timeout: 60000 }, async t => {
  const sujo = '<img src=x onerror="window.__xss=1"> <b>oi</b>';
  const p = await subir(t, { conversas: { ultimasPorAgente: async () => ({ revy: { quando: meioDia(0), texto: sujo, minha: false }, financas: { quando: meioDia(0), texto: sujo, minha: true } }) } });
  assert.equal(await p.locator('.eq-previa').first().textContent(), sujo);
  assert.equal(await p.locator('.eq-previa img, .eq-previa b').count(), 0);
  await p.waitForTimeout(200);
  assert.equal(await p.evaluate(() => window.__xss), undefined);
});

test('banco fora (erro ou parado): a lista abre igual, sem hora, com o "faz", e sem esperar', { skip: !CHROME, timeout: 60000 }, async t => {
  for (const conversas of [{ ultimasPorAgente: async () => { throw Object.assign(new Error('Banco fora do ar.'), { status: 503 }); } }, { ultimasPorAgente: () => new Promise(() => {}) }, undefined]) {
    const t0 = Date.now();
    const p = await subir(t, { conversas });
    assert.ok(Date.now() - t0 < 5000, 'não ficou esperando o banco');
    assert.equal(await p.locator('.eq-link').count(), 2);
    assert.equal(await p.locator('.eq-item time').count(), 0);
    assert.equal(await p.locator('.eq-item', { hasText: 'Finanças' }).locator('.eq-previa').textContent(), 'Cuida do dinheiro.');
  }
});

test('celular 390x844 com a lista cheia: sem rolagem lateral, nome e papel longos com reticências', { skip: !CHROME, timeout: 60000 }, async t => {
  const agentes = { ...REGISTRO.agentes, longo: reg('Atendimento da loja do centro de São Paulo', 'atendimento', { papel: 'Coordenador geral', grupo: 'Trabalho' }) };
  const p = await subir(t, { agentes, largura: 390, altura: 844, conversas: { ultimasPorAgente: async () => ({ longo: { quando: meioDia(0), texto: 'x'.repeat(140), minha: false } }) } });
  const c = await p.evaluate(() => ({ rolagem: document.documentElement.scrollWidth - innerWidth, estoura: [...document.querySelectorAll('.eq-item')].filter((e) => e.getBoundingClientRect().right > innerWidth + 0.5).length }));
  assert.ok(c.rolagem <= 0, 'sem rolagem lateral');
  assert.equal(c.estoura, 0);
  const nome = p.locator('.eq-item', { hasText: 'Atendimento da loja' }).locator('.eq-nome b');
  assert.ok(await nome.evaluate(e => e.scrollWidth > e.clientWidth), 'nome cortado com reticências');
  assert.equal(await nome.evaluate(e => getComputedStyle(e).textOverflow), 'ellipsis');
  const gear = await p.locator('.eq-config').first().evaluate(e => ({ o: getComputedStyle(e).opacity, w: e.getBoundingClientRect().width }));
  assert.ok(gear.w >= 44);
});

// Fotos (FOTOS=<pasta>): três agentes e vinte e poucos, com e sem algo esperando, em três larguras, claro e escuro.
const TIPOS = ['financas', 'agenda', 'trabalho', 'vendas', 'atendimento', 'carreira', 'prospeccao', 'ideias', 'divulgacao'];
const NOMES = ['Vic', 'Ana', 'Desenvolvedor', 'Paty', 'Bob', 'Calvin', 'Prospecção', 'Nutricionista', 'Zeca', 'Cobranças', 'Reuniões', 'Suporte da loja', 'Contratos', 'Viagens', 'Leitura', 'Estoque', 'Marketing', 'Casa', 'Currículo', 'Impostos', 'Clientes antigos', 'Pesquisa'];
const GRUPOS = [null, 'Trabalho', 'Trabalho', 'Trabalho', 'Trabalho', 'Trabalho', 'Trabalho', null, 'Loja', 'Loja', 'Loja', 'Loja', 'Loja', 'Pessoal', 'Pessoal', 'Loja', 'Loja', 'Pessoal', 'Estudos', 'Pessoal', 'Trabalho', 'Estudos'];
const muitos = Object.fromEntries(NOMES.map((n, i) => [`a${i}`, reg(n, TIPOS[i % TIPOS.length], { ...(i % 3 === 1 && { papel: 'Secretária' }), ...(GRUPOS[i] && { grupo: GRUPOS[i] }), criadoEm: new Date(Date.UTC(2026, 11, 1, 0, 0, i)).toISOString() })]));
const poucos = { a0: reg('Vic', 'financas', { faz: 'Cuida das contas e avisa antes de vencer.' }), a1: reg('Ana', 'agenda', { papel: 'Secretária', faz: 'Marca reuniões.', criadoEm: '2026-12-01T00:00:01.000Z' }) };
const FALAS = { revy: { quando: meioDia(0), texto: 'Bom dia! Hoje você tem duas reuniões e uma fatura vencendo.', minha: false }, a0: { quando: meioDia(0), texto: 'A conta de luz vence amanhã. Quer que eu deixe agendada?', minha: false }, a1: { quando: meioDia(-1), texto: 'Pode marcar para quinta às 15h.', minha: true }, a4: { quando: meioDia(-3), texto: 'Respondi os três clientes que faltavam.', minha: false } };
const PEDIDOS = [
  { id: 'ap1', agente: 'a0', caminho: 'telegram', titulo: 'Enviar o resumo do mês para o contador?', detalhes: [['Para', 'contador@exemplo.com'], ['Assunto', 'Resumo de dezembro']], criado: Date.now() - 120000, expira: Date.now() + 3600000 },
  { id: 'ap2', tipo: 'review', agente: 'a1', caminho: 'rotina', titulo: 'Enviar o review da #530', detalhes: [['PR', '#530 de ana'], ['Comentários', '2']], criado: Date.now() - 6e6, expira: Date.now() + 36e5, review: { slug: 'acme/app', numero: 530, corpo: 'Ok.', explicacao: 'A PR troca o ticket pela issue do GitHub. Está certa e testada. Recomendo aprovar.', comentarios: [] } },
];
const daCena = ({ cheia, pedidos }) => ({ agentes: cheia ? muitos : poucos, conversas: { ultimasPorAgente: async () => FALAS }, rotas: async ctx => {
  await ctx.route('**/api/aprovacoes/pendentes', r => r.fulfill({ json: { aprovacoes: PEDIDOS.slice(0, pedidos) } }));
  await ctx.route('**/api/agente/andamento', r => r.fulfill({ json: { andamento: cheia ? [{ conversa: 'x', agente: 'a2' }] : [], falhas: [] } }));
  if (pedidos > 1) await ctx.route('**/api/esteira/esperando', r => r.fulfill({ json: { itens: [{ numero: 7, titulo: 'Tela de contas', tipo: 'aprovar', conversa: CONVERSA }] } }));
} });
for (const [largura, altura] of [[1440, 900], [1920, 1080], [390, 844]]) for (const escuro of [false, true]) for (const cheia of [false, true]) for (const pedidos of [0, 1, 2]) {
  const arquivo = `${cheia ? 'muitos' : 'tres'}-${['nada', 'um', 'varios'][pedidos]}-${largura}-${escuro ? 'escuro' : 'claro'}`;
  test(`foto ${arquivo}`, { skip: !CHROME || !process.env.FOTOS, timeout: 60000 }, async t => {
    const p = await subir(t, { ...daCena({ cheia, pedidos }), largura, altura, escuro });
    await p.waitForFunction(() => [...document.images].every((i) => i.complete)); await p.waitForTimeout(700);
    await p.screenshot({ path: join(process.env.FOTOS, `${arquivo}.png`), fullPage: true });
  });
}

for (const largura of [1440, 390]) for (const [arquivo, opcoes] of [
  ['sem-agentes', { agentes: {} }], ['colaborador', { dono: false }],
  ['erro', { rotas: (ctx) => ctx.route((u) => u.pathname === '/api/agentes', r => r.fulfill({ status: 500, json: { erro: 'x' } })) }],
  ['carregando', { esperar: '.osso-tela', rotas: (ctx) => ctx.route((u) => u.pathname === '/api/agentes', () => {}) }],
]) test(`foto ${arquivo}-${largura}`, { skip: !CHROME || !process.env.FOTOS, timeout: 60000 }, async t => {
  const p = await subir(t, { ...opcoes, largura }); await p.waitForTimeout(900);
  await p.screenshot({ path: join(process.env.FOTOS, `${arquivo}-${largura}.png`), fullPage: true });
});

// As linhas: uma altura e uma largura só, rosto, texto e hora nas mesmas réguas, nada um sobre o outro nem fora da tela.
for (const largura of [1440, 1920, 1024, 768, 390]) for (const cheia of [false, true]) test(`linhas a ${largura}, ${cheia ? 'muitas' : 'duas'}: mesma altura, mesmas réguas, sem rolagem lateral`, { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, { ...daCena({ cheia, pedidos: 1 }), largura });
  const c = await p.evaluate(() => {
    const caixa = (e) => { const r = e.getBoundingClientRect(); return { x: Math.round(r.left), d: Math.round(r.right), y: Math.round(r.top), p: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height) }; };
    return { rolagem: document.documentElement.scrollWidth - innerWidth, linhas: [...document.querySelectorAll('#equipe .eq-item')].map((e) => ({ ...caixa(e), pecas: Object.fromEntries(['.ag-av', '.eq-nome b', '.eq-previa', '.eq-estado', '.eq-hora', '.eq-config'].map((s) => [s, e.querySelector(s)]).filter(([, x]) => x).map(([s, x]) => [s, caixa(x)])) })) };
  });
  assert.ok(c.rolagem <= 0, `sem rolagem lateral (${c.rolagem})`);
  assert.equal(c.linhas.length, cheia ? 22 : 2);
  const uma = (f, que) => { const v = new Set(c.linhas.map(f).filter((x) => x !== undefined)); assert.equal(v.size, 1, `${que}: ${[...v]}`); };
  uma((l) => l.h, 'altura'); uma((l) => l.w, 'largura'); uma((l) => l.x, 'começo');
  uma((l) => l.pecas['.ag-av'].x, 'rosto'); uma((l) => l.pecas['.eq-nome b'].x, 'nome'); uma((l) => l.pecas['.eq-previa'].x, 'mensagem'); uma((l) => l.pecas['.eq-hora']?.d, 'fim da hora'); uma((l) => l.pecas['.eq-config'].x, 'engrenagem');
  assert.ok(c.linhas[0].h >= 60 && c.linhas[0].h <= 82, `altura ${c.linhas[0].h}`);
  for (const l of c.linhas) for (const [s, a] of Object.entries(l.pecas)) {
    assert.ok(a.x >= l.x && a.d <= l.d && a.y >= l.y && a.p <= l.p, `${s} dentro da linha`);
    for (const [s2, b] of Object.entries(l.pecas)) if (s < s2) assert.ok(Math.min(a.d, b.d) - Math.max(a.x, b.x) <= 1 || Math.min(a.p, b.p) - Math.max(a.y, b.y) <= 2, `${s} e ${s2} não se encostam`);
  }
});

// Com modelo conectado (sem o aviso do topo), como na instalação em uso.
const comModelo = (ctx) => ctx.route((u) => u.pathname === '/api/agente', r => r.fulfill({ json: { agente: {} } }));
test('o time cabe na janela: com oito agentes a 1440x900 a página não rola', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, { agentes: REGISTRO.agentes, largura: 1440, altura: 900, rotas: comModelo });
  assert.ok(await p.evaluate(() => document.documentElement.scrollHeight - innerHeight) <= 0);
});

test('trabalhando: a linha diz "Trabalhando" e a última mensagem fica; pedido esperando vence', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, daCena({ cheia: true, pedidos: 0 }));
  const dev = p.locator('.eq-item', { hasText: 'Desenvolvedor' });
  await dev.locator('.eq-trabalha').waitFor();
  assert.equal(await dev.locator('.eq-trabalha').textContent(), 'Trabalhando');
  assert.equal(await dev.locator('.eq-previa').isVisible(), true);
  assert.equal(await p.locator('.eq-trabalha:visible').count(), 1);
  const q = await subir(t, { ...daCena({ cheia: true, pedidos: 1 }), rotas: async ctx => {
    await ctx.route('**/api/aprovacoes/pendentes', r => r.fulfill({ json: { aprovacoes: [{ ...PEDIDOS[0], agente: 'a2' }] } }));
    await ctx.route('**/api/agente/andamento', r => r.fulfill({ json: { andamento: [{ conversa: 'x', agente: 'a2' }], falhas: [] } }));
  } });
  await q.locator('.eq-item.trabalhando').waitFor();
  assert.equal(await q.locator('.eq-trabalha:visible').count(), 0);
  assert.match(await q.locator('.eq-item.trabalhando .eq-estado').textContent(), /1 pedido esperando você/);
});

test('muito pedido rola dentro do painel, e o último botão se alcança pelo teclado', { skip: !CHROME, timeout: 60000 }, async t => {
  const pedidos = Array.from({ length: 8 }, (_, i) => ({ ...PEDIDOS[0], id: `p${i}`, agente: 'financas' }));
  const p = await subir(t, { largura: 1440, rotas: async ctx => { await comModelo(ctx); await ctx.route('**/api/aprovacoes/pendentes', r => r.fulfill({ json: { aprovacoes: pedidos } })); } });
  const caixa = await p.locator('.lado-espera').boundingBox();
  assert.ok(caixa.y + caixa.height <= 900, 'o painel não passa da janela');
  const ultimo = p.locator('#espera button').last(); await ultimo.focus();
  const [b, painel] = [await ultimo.boundingBox(), await p.locator('.lado-espera').boundingBox()];
  assert.ok(b.y >= painel.y && b.y + b.height <= painel.y + painel.height, 'o foco traz o botão para a vista');
});

// Equipe e Conexões usam a mesma largura: mesma borda esquerda e direita. Na Conexões o conteúdo é o #tela (87169a8 tirou o .duas).
test('A 1920 a Equipe usa a largura toda, igual a Conexões', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, { largura: 1920, altura: 1000 });
  const bordas = (s) => p.evaluate((x) => { const r = document.querySelector(x).getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right)]; }, s);
  const equipe = await bordas('.equipe');
  // Sem Composio no teste, a tela guarda as colunas: espera ela decidir (o passo aparece) e as mostra.
  await p.goto(new URL('/conexoes', p.url()).href); await p.waitForSelector('#passo:not([hidden])'); await p.evaluate(() => { document.getElementById('tela').hidden = false; });
  assert.deepEqual(equipe, await bordas('#tela'));
});

test('Esperando você vazio é uma frase só, e o título aparece quando há pedido', { skip: !CHROME, timeout: 60000 }, async t => {
  for (const largura of [1280, 390]) {
    const vazio = await subir(t, { largura, altura: 844 });
    await vazio.locator('#espera .vazio').waitFor();
    const v = await vazio.evaluate(() => ({ titulo: document.querySelector('#t-espera').getBoundingClientRect().width, altura: document.querySelector('aside.lado-espera').getBoundingClientRect().height }));
    assert.ok(v.titulo <= 1, `a ${largura}, sem pedido o título sai da vista (fica para leitor de tela)`);
    assert.equal(v.altura, largura === 390 ? 64 : 100, 'a altura da Revy; no celular, uma faixa');
    assert.equal(await vazio.locator('aside.lado-espera').getAttribute('aria-labelledby'), 't-espera');
  }
  const pedido = { id: 'ap1', agente: 'financas', caminho: 'telegram', titulo: 'Pagar?', criado: Date.now() - 60000, expira: Date.now() + 3600000 };
  const p = await subir(t, { rotas: async ctx => { await ctx.route('**/api/aprovacoes/pendentes', r => r.fulfill({ json: { aprovacoes: [pedido] } })); } });
  await p.locator('#espera .aviso').waitFor();
  assert.equal(await p.locator('#t-espera').isVisible(), true);
  assert.ok((await p.locator('#t-espera').boundingBox()).width > 40);
  assert.equal(await p.locator('#espera-n').textContent(), '1');
  // O pedido carrega a cor de quem pediu, no círculo do rosto.
  assert.notEqual(await p.locator('#espera .aviso .ag-av').evaluate(e => getComputedStyle(e).backgroundColor), 'rgba(0, 0, 0, 0)');
});

test('cards do Desenvolvedor contam no crachá dele e levam o rosto dele', { skip: !CHROME, timeout: 60000 }, async t => {
  const conversa = '00000000-0000-4000-8000-000000000007';
  const agentes = { dev: reg('Desenvolvedor', 'trabalho', { grupo: 'pessoal', esteira: { etapas: { grill: true, produto: true, design: true, dev: true, qa: true, review: true, seguranca: false }, freios: { voltas: 5, semProgresso: 2, mesmaFalha: 3, processos: 2 } } }) };
  const p = await subir(t, { agentes, modulos: { desenvolvedor: true }, rotas: async ctx => {
    await ctx.route('**/api/esteira/esperando', r => r.fulfill({ json: { itens: [{ numero: 7, titulo: 'Tela', tipo: 'aprovar', conversa }, { numero: 8, titulo: 'Repo?', tipo: 'pergunta', conversa }] } }));
  } });
  await p.locator('#espera a.card-esperando').first().waitFor();
  const dev = p.locator('.eq-item', { hasText: 'Desenvolvedor' });
  assert.equal(await dev.locator('.eq-cracha > [aria-hidden]').textContent(), '2');
  assert.equal(await dev.locator('.eq-cracha .so-leitor').textContent(), '2 pedidos esperando você');
  assert.equal(await p.locator('#espera a.card-esperando .ag-av').count(), 2);
});

test('dono sem outros agentes: a lista convida a criar o primeiro', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, { agentes: {}, largura: 390, altura: 844 });
  const criar = p.locator('#equipe a.eq-criar');
  await criar.waitFor();
  assert.equal(await criar.getAttribute('href'), '/agentes/novo');
  assert.match(await criar.textContent(), /Criar um agente/);
  assert.equal(await p.locator('#novo-agente').isHidden(), true, 'um botão só para a mesma coisa');
  assert.equal(await p.locator('#equipe .eq-item').count(), 0);
  assert.ok((await criar.boundingBox()).height >= 52);
});

test('colaborador: sem convite para criar agente', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, { dono: false });
  assert.equal(await p.locator('.eq-criar').count(), 0);
});

test('erro ao ler a equipe: a Revy fica, a lista diz o que houve e oferece tentar de novo', { skip: !CHROME, timeout: 60000 }, async t => {
  let falhar = true;
  const p = await subir(t, { rotas: async ctx => { await ctx.route((u) => u.pathname === '/api/agentes', r => falhar ? r.fulfill({ status: 500, json: { erro: 'x' } }) : r.fallback()); } });
  await p.locator('#equipe .eq-erro').waitFor();
  assert.match(await p.locator('#equipe .eq-erro').textContent(), /Não deu para carregar a equipe/);
  assert.equal(await p.locator('#revy .eq-revy').count(), 1);
  assert.equal(await p.locator('#novo-agente').isHidden(), true);
  falhar = false;
  await p.getByRole('button', { name: 'Tentar de novo' }).click();
  await p.locator('.eq-item', { hasText: 'Finanças' }).waitFor();
  assert.equal(await p.locator('#equipe .eq-erro').count(), 0);
});

test('esqueleto no formato da tela: a linha da Revy e as dos agentes, sem vazar a 390 nem mudar de lugar', { skip: !CHROME, timeout: 60000 }, async t => {
  let soltar; const segura = new Promise((r) => { soltar = r; });
  const p = await subir(t, { largura: 390, altura: 844, esperar: null, rotas: async ctx => { await ctx.route((u) => u.pathname === '/api/agentes', async r => { await segura; await r.fallback(); }); } });
  await p.locator('#equipe[aria-busy=true] > .osso-tela').waitFor();
  assert.ok(await p.locator('#equipe .osso-tela .osso').count() >= 3);
  const onde = () => p.evaluate(() => ['#revy > :not([hidden])', '.lado-espera', '#equipe'].map((s) => { const r = [...document.querySelectorAll(s)].find((e) => e.getClientRects().length).getBoundingClientRect(); return [Math.round(r.top), s === '#equipe' ? 0 : Math.round(r.height)]; }));
  const antes = await onde();
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0);
  soltar();
  await p.locator('.eq-item', { hasText: 'Finanças' }).waitFor();
  assert.equal(await p.locator('.osso-tela:visible').count(), 0);
  assert.deepEqual(await onde(), antes, 'nada pula quando os dados chegam');
});
