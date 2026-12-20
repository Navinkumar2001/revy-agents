// Tela Equipe no servidor de verdade: a lista (Revy em cima, uma linha por agente), "Esperando você" e colaborador só com a Revy.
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
  const p = await subir(t, { largura: 390, altura: 844 });
  const c = await p.evaluate(() => ({ rolagem: document.documentElement.scrollWidth - innerWidth, revy: document.querySelector('.eq-revy').getBoundingClientRect().bottom, topo: document.querySelector('.lado-espera').getBoundingClientRect().top, fundo: document.querySelector('.lado-espera').getBoundingClientRect().bottom, estante: document.querySelector('#equipe').getBoundingClientRect().top, alturaLinha: document.querySelector('.eq-item:not(.eq-revy)').getBoundingClientRect().height }));
  assert.ok(c.rolagem <= 0, 'sem rolagem lateral');
  assert.ok(c.topo >= c.revy - 1 && c.estante > c.fundo, `Revy (${c.revy}), espera (${c.topo} a ${c.fundo}), estante (${c.estante})`);
  assert.ok(c.alturaLinha >= 56 && c.alturaLinha <= 110, `linha confortável para o dedo e ainda uma linha (${c.alturaLinha})`);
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
  assert.notEqual(await fin.locator('.eq-cracha').evaluate(e => getComputedStyle(e).backgroundColor), 'rgba(0, 0, 0, 0)', 'cor de estado');
  assert.equal(await p.locator('a.eq-link', { hasText: 'Revy' }).locator('.eq-cracha').count(), 0);
  assert.equal(await p.locator('a.eq-link', { hasText: 'Revy' }).locator('.eq-previa').textContent(), 'Seu agente do dia a dia: lembretes, anotações e qualquer pedido.');
  // O CSP bloqueia style="...": o tamanho do avatar tem de vir por CSSOM.
  assert.equal(await fin.locator('.ag-av').evaluate(e => e.getBoundingClientRect().width), 48);
  assert.equal(await p.locator('a.eq-link', { hasText: 'Revy' }).locator(".ag-av").evaluate(e => e.getBoundingClientRect().width), 88);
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

// "Esperando você" fica ao lado da Revy (embaixo dela no celular), nos três tamanhos; o vazio e a lista cabem sem rolagem lateral.
const CONVERSA = '00000000-0000-4000-8000-000000000007';
const comItens = { rotas: async ctx => { await ctx.route('**/api/esteira/esperando', r => r.fulfill({ json: { itens: [{ numero: 7, titulo: 'Tela de contas', tipo: 'aprovar', conversa: CONVERSA }, { numero: 8, titulo: 'Qual repositório?', tipo: 'pergunta', conversa: CONVERSA.replace(/7$/, '8') }] } })); } };
for (const [largura, altura] of [[1440, 900], [1920, 1080], [390, 844]]) {
  for (const [estado, opcoes] of [['vazio', {}], ['lista', comItens]]) {
    test(`Esperando você ao lado da Revy, ${estado}, a ${largura} px`, { skip: !CHROME, timeout: 60000 }, async t => {
      const p = await subir(t, { ...opcoes, largura, altura });
      const painel = p.locator('aside.lado-espera');
      await painel.waitFor();
      if (estado === 'lista') await p.locator('#espera a.card-esperando').first().waitFor(); else await p.locator('#espera .vazio').waitFor();
      const c = await painel.evaluate(e => { const r = e.getBoundingClientRect(), revy = document.querySelector('.eq-revy').getBoundingClientRect(), cad = e.closest('.equipe').getBoundingClientRect(); return { revyDireita: revy.right, revyTopo: revy.top, revyFundo: revy.bottom, dentro: r.left >= cad.left && r.right <= cad.right, x: r.left, w: r.width, topo: r.top, rolagem: document.documentElement.scrollWidth - innerWidth }; });
      assert.ok(c.dentro, 'dentro da tela da Equipe');
      assert.ok(c.rolagem <= 0, 'sem rolagem lateral');
      assert.ok(c.x + c.w <= largura + 0.5, 'painel dentro da tela');
      if (largura >= 1440) assert.ok(c.x >= c.revyDireita && Math.abs(c.topo - c.revyTopo) <= 1, 'ao lado da Revy, na mesma altura');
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
      if (largura === 1440 && process.env.FOTOS) { await p.waitForTimeout(1200); await p.screenshot({ path: join(process.env.FOTOS, `equipe-${estado}-1440.png`) }); }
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
  // A cor do personagem fica no círculo do rosto: um tom por personagem, nunca transparente.
  const discos = await p.locator('#equipe .eq-item .ag-av').evaluateAll((l) => l.map((e) => getComputedStyle(e).backgroundColor));
  assert.equal(discos.length, 7);
  assert.ok(discos.every((c) => c !== 'rgba(0, 0, 0, 0)' && c !== 'transparent'), discos.join(' '));
  assert.equal(new Set(discos).size, 7, 'sete personagens, sete tons');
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

test('hora e prévia: hoje, ontem, dia da semana, data; "Você:" nas minhas; sem conversa vale o "faz" e sem hora', { skip: !CHROME, timeout: 60000 }, async t => {
  const ultimas = { revy: { quando: meioDia(0), texto: 'Bom dia', minha: false }, ana: { quando: meioDia(-1), texto: 'Fechado', minha: true }, vic: { quando: meioDia(-3), texto: 'Sobrou dinheiro', minha: false }, bob: { quando: meioDia(-20), texto: 'Faz tempo', minha: false } };
  const p = await subir(t, { agentes: REGISTRO.agentes, conversas: { ultimasPorAgente: async () => ultimas } });
  const linha = (nome) => p.locator('.eq-item', { hasText: nome });
  const dd = (iso) => { const d = new Date(iso); return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`; };
  assert.equal(await linha('Revy').locator('time').count(), 0, 'a Revy em cima não mostra hora, só a última conversa');
  assert.equal(await linha('Ana').locator('time').textContent(), 'ontem');
  assert.match(await linha('Vic').locator('time').textContent(), /^(dom|seg|ter|qua|qui|sex|sáb)$/);
  assert.equal(await linha('Bob').locator('time').textContent(), dd(ultimas.bob.quando));
  assert.equal(await linha('Revy').locator('.eq-previa').textContent(), 'Bom dia');
  assert.equal(await linha('Ana').locator('.eq-previa').textContent(), 'Você: Fechado');
  assert.equal(await linha('Calvin').locator('time').count(), 0, 'sem mensagem, sem hora');
  assert.equal(await linha('Calvin').locator('.eq-previa').textContent(), 'Faz coisas de Calvin.');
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

for (const [largura, altura, escuro, arquivo] of [[1440, 900, true, 'inicio-1440-escuro'], [1440, 900, false, 'inicio-1440-claro'], [1920, 1000, true, 'inicio-1920-escuro'], [390, 844, true, 'inicio-390-escuro']]) {
  test(`foto ${arquivo}`, { skip: !CHROME || !process.env.FOTOS, timeout: 60000 }, async t => {
    const ultimas = { revy: { quando: meioDia(0), texto: 'Bom dia! Hoje você tem duas reuniões e uma fatura vencendo.', minha: false }, ana: { quando: meioDia(0), texto: 'Esse corte tá certo pra eu seguir?', minha: false }, calvin: { quando: meioDia(-1), texto: 'Certo. Tudo que eu escrever vai para a revisão.', minha: true }, paty: { quando: meioDia(-3), texto: 'Agenda desta semana tá leve: só terça.', minha: false }, vic: { quando: meioDia(-9), texto: 'Recuperação Dorme 7–8h.', minha: false } };
    const pedido = { id: 'ap1', agente: 'ana', caminho: 'telegram', titulo: 'Enviar o resumo para o cliente?', criado: Date.now() - 120000, expira: Date.now() + 3600000 };
    const p = await subir(t, { agentes: REGISTRO.agentes, largura, altura, escuro, conversas: { ultimasPorAgente: async () => ultimas }, rotas: async ctx => { await ctx.route('**/api/aprovacoes/pendentes', r => r.fulfill({ json: { aprovacoes: [pedido] } })); } });
    await p.locator('#espera .aviso').waitFor(); await p.waitForTimeout(500);
    await p.screenshot({ path: join(process.env.FOTOS, `${arquivo}.png`), fullPage: true });
  });
}
test('foto inicio-so-revy (o caso de hoje)', { skip: !CHROME || !process.env.FOTOS, timeout: 60000 }, async t => {
  const p = await subir(t, { agentes: { a: reg('Finanças', 'financas', { criadoEm: '2026-12-01T00:00:01.000Z' }), b: reg('Desenvolvedor', 'trabalho', { criadoEm: '2026-12-01T00:00:02.000Z' }) }, largura: 1440, altura: 900, escuro: true, conversas: { ultimasPorAgente: async () => ({ revy: { quando: meioDia(0), texto: 'Anotado. Te lembro amanhã às 9h.', minha: false } }) } });
  await p.waitForTimeout(500);
  await p.screenshot({ path: join(process.env.FOTOS, 'inicio-so-revy.png'), fullPage: true });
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

// A lista: uma linha por agente, uma embaixo da outra, e a Revy maior em cima de todas.
for (const [largura, altura] of [[1280, 900], [390, 844]]) test(`lista a ${largura}: uma linha por agente, empilhadas, e a Revy maior em cima`, { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, { agentes: REGISTRO.agentes, largura, altura });
  const c = await p.evaluate(() => {
    const caixa = (e) => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, fim: r.bottom }; };
    return { revy: caixa(document.querySelector('.eq-revy')), linhas: [...document.querySelectorAll('#equipe .eq-item')].map(caixa), coluna: caixa(document.querySelector('#equipe')), rolagem: document.documentElement.scrollWidth - innerWidth };
  });
  assert.equal(c.linhas.length, 7);
  assert.ok(c.rolagem <= 0, 'sem rolagem lateral');
  for (const [i, l] of c.linhas.entries()) {
    assert.ok(l.h >= 56 && l.h <= 110, `linha ${i} com altura de linha (${l.h})`);
    assert.ok(Math.abs(l.x - c.linhas[0].x) <= 1 && l.w >= c.coluna.w * 0.9, `linha ${i} ocupa a coluna inteira`);
    if (i) assert.ok(l.y >= c.linhas[i - 1].fim - 1, `linha ${i} embaixo da anterior`);
  }
  assert.ok(c.revy.fim <= c.linhas[0].y, 'a Revy em cima da lista');
  assert.ok(c.revy.h >= c.linhas[0].h * 1.25, `a Revy maior que uma linha (${c.revy.h} x ${c.linhas[0].h})`);
});

test('Esperando você quase some quando vazio e aparece quando há pedido', { skip: !CHROME, timeout: 60000 }, async t => {
  for (const largura of [1280, 390]) {
    const vazio = await subir(t, { largura, altura: 844 });
    await vazio.locator('#espera .vazio').waitFor();
    const v = await vazio.evaluate(() => ({ titulo: document.querySelector('#t-espera').getBoundingClientRect().width, altura: document.querySelector('aside.lado-espera').getBoundingClientRect().height }));
    assert.ok(v.titulo <= 1, `a ${largura}, sem pedido o título sai da vista (fica para leitor de tela)`);
    assert.ok(v.altura <= 56, `a ${largura}, sem pedido é uma linha só (${v.altura})`);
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

test('esqueleto no formato da lista: a Revy em cima e linhas com o círculo do rosto, sem vazar a 390', { skip: !CHROME, timeout: 60000 }, async t => {
  let soltar; const segura = new Promise((r) => { soltar = r; });
  const p = await subir(t, { largura: 390, altura: 844, esperar: null, rotas: async ctx => { await ctx.route((u) => u.pathname === '/api/agentes', async r => { await segura; await r.fallback(); }); } });
  await p.locator('#equipe[aria-busy=true] > .osso-tela').waitFor();
  assert.ok(await p.locator('#equipe .osso-tela .osso-linha').count() >= 3);
  assert.equal(await p.locator('#revy[aria-busy=true] > .osso-tela .osso-av').count(), 1);
  const c = await p.evaluate(() => ({ rolagem: document.documentElement.scrollWidth - innerWidth, redondo: getComputedStyle(document.querySelector('#equipe .osso-av')).borderRadius }));
  assert.ok(c.rolagem <= 0);
  assert.equal(c.redondo, '50%');
  soltar();
  await p.locator('.eq-item', { hasText: 'Finanças' }).waitFor();
  assert.equal(await p.locator('.osso-tela:visible').count(), 0);
});
