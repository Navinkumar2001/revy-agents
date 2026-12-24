import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { chromium } from 'playwright';
import { encontrarChrome } from '../../ops/arquivos/arquivos.mjs';

const CHROME = encontrarChrome();
// Fotos do item da configuração: FOTOS_CONFIG=<pasta> (claro e escuro, 1440 e 390).
const FOTOS_CONFIG = process.env.FOTOS_CONFIG;
async function foto(p, nome) {
  if (!FOTOS_CONFIG) return;
  const { mkdirSync } = await import('node:fs'); mkdirSync(FOTOS_CONFIG, { recursive: true });
  for (const tema of ['light', 'dark']) for (const largura of [1440, 390]) {
    await p.emulateMedia({ colorScheme: tema, reducedMotion: 'reduce' });
    await p.evaluate(x => { if (x === 'light') document.documentElement.dataset.theme = 'light'; else delete document.documentElement.dataset.theme; }, tema);
    await p.setViewportSize({ width: largura, height: largura > 500 ? 900 : 844 });
    await p.waitForTimeout(200);
    await p.screenshot({ path: join(FOTOS_CONFIG, `${nome}-${tema}-${largura}.png`) });
  }
}
// Um Chrome por arquivo e um contexto por teste: abrir o Chrome a cada teste era boa parte do tempo da checagem.
let navegador;
test.after(async () => { await navegador?.close(); });
const SITE = join(import.meta.dirname, '../publico');
// Rodam nos dois lados e moram em ops/comum; o server.mjs os serve pela mesma rota.
const COMUM = new Set(['diff.mjs', 'fila-modelo.mjs']);
const TIPOS = { '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript', '.svg': 'image/svg+xml' };

// `multipessoa` é um booleano ou uma função lida a cada pedido (o servidor real lê o predicado a cada pedido).
// `sino`: Map chave -> versão (o registro do servidor); sem ele, /api/sino/* é 404 como servidor sem a rota.
async function pagina(t, { pendentes = [], contexto = 'editor', multipessoa = false, aprovacoes = [], decididos = [], prospeccao = null, sino = null, postsDoSino = [], configuracoes = null, avisos = null, agentes = null, cards = null, colheita = null, pedidos = [] } = {}) {
  const multi = () => typeof multipessoa === 'function' ? multipessoa() : multipessoa;
  const servidor = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://local'), caminho = url.pathname;
    pedidos.push(caminho);
    if (caminho === '/') {
      res.setHeader('content-type', 'text/html; charset=utf-8');
      const painel = url.searchParams.has('painel') ? '<link rel="stylesheet" href="/painel.css">' : '';
      const classe = url.searchParams.has('painel') ? '' : ' class="editor-page"';
      return res.end(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/casca.css">${painel}<link rel="stylesheet" href="/fila.css"><link rel="stylesheet" href="/notificacoes.css"></head><body${classe}><nav id="trilho"><a href="/?fila" data-s="fila">Propostas</a></nav><button id="notif-botao" class="notif-sino vidro" type="button"><span id="notif-n"></span>Notificações</button><script type="module" src="/notificacoes.js"></script></body></html>`);
    }
    if (caminho === '/configuracoes') { res.setHeader('content-type', 'text/html; charset=utf-8'); return res.end('<!doctype html><title>Configurações</title>'); }
    if (caminho === '/api/agente') return json(res, { csrf: 'teste' });
    if (caminho === '/api/fila/aprovar' || caminho === '/api/fila/recusar') {
      let dados = ''; for await (const pedaco of req) dados += pedaco;
      const i = pendentes.findIndex(x => x.id === JSON.parse(dados).id); if (i >= 0) pendentes.splice(i, 1);
      return json(res, { ok: true });
    }
    if (caminho === '/api/fila') return json(res, { pendentes, ...(multi() ? { multipessoa: true } : {}) });
    if (caminho === '/api/avisos') return json(res, avisos ?? { avisos: [{ id: 'a1', tipo: 'rotina', titulo: 'Resumo das horas', texto: '42 horas', quando: Date.now() }], novos: 1 });
    if (agentes && caminho === '/api/agentes') return json(res, { agentes });
    // Cards esperando o dono (GET /api/esteira/esperando): só quando o teste os passa; sem eles, 404 como sem esteira.
    if (cards && caminho === '/api/esteira/esperando') return json(res, { itens: typeof cards === 'function' ? cards() : cards });
    if (caminho === '/api/aprovacoes/decidir') {
      let dados = ''; for await (const pedaco of req) dados += pedaco;
      const corpo = JSON.parse(dados); decididos.push(corpo); const i = aprovacoes.findIndex(x => x.id === corpo.id); if (i >= 0) aprovacoes.splice(i, 1);
      return json(res, { ok: true });
    }
    if (caminho === '/api/aprovacoes/pendentes') return json(res, { aprovacoes });
    if (colheita && caminho === '/api/fila/colheita') return json(res, colheita);
    if (caminho === '/api/fila/colheita') return json(res, { texto: Array.from({ length: 35 }, (_, i) => `${i + 1}. Item longo da colheita semanal`).join('\n') });
    // Prospecção só quando o teste a liga; sem ela, 404 como o módulo desligado.
    if (prospeccao && caminho === '/api/prospeccao/pendencias') return json(res, { pendencias: prospeccao });
    if (prospeccao && caminho === '/api/prospeccao/avisos') return json(res, { avisos: [] });
    if (prospeccao && caminho === '/api/prospeccao/pendencias/decidir') {
      let dados = ''; for await (const pedaco of req) dados += pedaco;
      const corpo = JSON.parse(dados); decididos.push(corpo); const i = prospeccao.findIndex(x => x.id === corpo.id); if (i >= 0) prospeccao.splice(i, 1);
      return json(res, { estado: corpo.decisao === 'aprovar' ? 'aprovada' : 'recusada' });
    }
    if (sino && caminho === '/api/sino/dispensados') return json(res, { dispensados: [...sino].map(([chave, versao]) => ({ chave, versao })) });
    if (sino && (caminho === '/api/sino/dispensar' || caminho === '/api/sino/desfazer')) {
      let dados = ''; for await (const pedaco of req) dados += pedaco;
      const corpo = JSON.parse(dados); postsDoSino.push({ caminho, ...corpo, csrf: req.headers['x-painel-csrf'] });
      if (corpo.itens) for (const i of corpo.itens) sino.set(i.chave, i.versao); else for (const c of corpo.chaves) sino.delete(c);
      return json(res, { ok: true });
    }
    if (caminho.startsWith('/api/push/')) return json(res, {});
    // GET /api/configuracoes (só o dono): objeto, função lida a cada pedido, ou um número de status (403 = não é o dono).
    if (configuracoes !== null && caminho === '/api/configuracoes') {
      const c = typeof configuracoes === 'function' ? configuracoes() : configuracoes;
      if (typeof c === 'number') { res.statusCode = c; return json(res, { erro: 'Só o dono.' }); }
      return json(res, c);
    }
    const relativo = normalize(caminho.slice(1));
    if (!relativo || relativo.startsWith('..')) { res.statusCode = 404; return res.end(); }
    try {
      const bytes = await readFile(COMUM.has(relativo) ? join(import.meta.dirname, '../../ops/comum', relativo) : join(SITE, relativo));
      res.setHeader('content-type', TIPOS[extname(relativo)] ?? 'application/octet-stream');
      res.end(bytes);
    } catch { res.statusCode = 404; res.end(); }
  });
  await new Promise(ok => servidor.listen(0, '127.0.0.1', ok));
  navegador ??= await chromium.launch({ executablePath: CHROME, headless: true });
  const p = await navegador.newPage();
  t.after(async () => { await p.context().close(); servidor.closeAllConnections(); await new Promise(ok => servidor.close(ok)); });
  await p.emulateMedia({ reducedMotion: 'reduce' });
  await p.goto(`http://127.0.0.1:${servidor.address().port}/${contexto === 'painel' ? '?painel' : ''}`);
  return p;
}

function json(res, corpo) {
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify(corpo));
}

const proposta = {
  id: 'p1', pessoa: 'gustavo', caminho: 'MEMORY.md', linha: '- 2026-10-20: exemplo', criadaEm: '2026-10-20T22:07:00Z', estado: 'pendente',
};

test('item da proposta no sino: rosto ao lado, texto em coluna, botões de 40px e nada sai da largura no painel estreito', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await pagina(t, {
    contexto: 'painel',
    pendentes: [{ ...proposta, linha: '- 2026-10-20: demonstração com uma linha longa para revisar antes de aprovar' }],
  });
  await p.setViewportSize({ width: 567, height: 748 });
  await p.click('#notif-botao');
  await p.waitForSelector('.fila-card');
  const medir = () => p.locator('.fila-card').evaluate(card => {
    const caixa = card.getBoundingClientRect(), r = s => card.querySelector(s).getBoundingClientRect();
    const rosto = r('.notif-rosto'), titulo = r('.notif-titulo'), pe = r('.notif-pe');
    const botoes = [...card.querySelectorAll('.notif-pe button')].map(n => n.getBoundingClientRect().height);
    return { altura: caixa.height, direita: caixa.right, rosto: rosto.right, titulo: { x: titulo.x, y: titulo.y, direita: titulo.right }, pe: pe.y, botoes, cabe: card.scrollWidth <= card.clientWidth };
  });
  const conferir = l => {
    assert.ok(l.altura < 360, JSON.stringify(l));
    assert.ok(l.titulo.x >= l.rosto && l.titulo.direita <= l.direita && l.pe > l.titulo.y && l.cabe, JSON.stringify(l));
    assert.ok(l.botoes.length === 2 && l.botoes.every(a => a >= 40), JSON.stringify(l));
  };
  conferir(await medir());
  await p.setViewportSize({ width: 390, height: 844 });
  conferir(await medir());
});

test('gaveta usa um único scroller e ocupa a área útil em desktop e celular', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await pagina(t, { pendentes: [proposta] });
  await p.setViewportSize({ width: 1024, height: 768 });
  await p.click('#notif-botao');
  await p.click('.notif-colheita .notif-sec');
  await p.waitForFunction(() => document.querySelector('.notif-colheita pre')?.textContent.includes('Item longo'));
  const desktop = await p.evaluate(() => {
    const painel = document.querySelector('.notif'), scroll = document.querySelector('.notif-scroll'), r = painel.getBoundingClientRect();
    const aninhados = [...painel.querySelectorAll('*')].filter(n => n !== scroll && ['auto', 'scroll'].includes(getComputedStyle(n).overflowY) && n.scrollHeight > n.clientHeight).map(n => n.className);
    return { largura: r.width, direita: innerWidth - r.right, fundo: innerHeight - r.bottom, scroller: Boolean(scroll), overflow: scroll && getComputedStyle(scroll).overflowY, aninhados };
  });
  assert.equal(desktop.scroller, true);
  assert.ok(desktop.largura >= 480 && desktop.largura <= 520, JSON.stringify(desktop));
  assert.ok(desktop.direita <= 17 && desktop.fundo <= 17, JSON.stringify(desktop));
  assert.equal(desktop.overflow, 'auto');
  assert.deepEqual(desktop.aninhados, []);

  await p.setViewportSize({ width: 390, height: 844 });
  const celular = await p.locator('.notif').evaluate(n => { const r = n.getBoundingClientRect(); return { esquerda: r.left, direita: innerWidth - r.right, topo: r.top, fundo: innerHeight - r.bottom }; });
  assert.ok(celular.esquerda <= 9 && celular.direita <= 9, JSON.stringify(celular));
  assert.ok(celular.topo <= 57 && celular.fundo <= 13, JSON.stringify(celular));
});

test('Tab sai do botão fechar e alcança Ver colheita quando nada espera por você', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await pagina(t);
  await p.click('#notif-botao');
  await p.waitForFunction(() => document.activeElement?.classList.contains('notif-x'));
  await p.waitForSelector('.notif-colheita .notif-sec');
  assert.equal(await p.locator('.notif-vazio').innerText(), 'Nada esperando por você.');
  await p.keyboard.press('Tab');
  assert.equal(await p.evaluate(() => document.activeElement?.textContent), 'Ver colheita');
  await p.keyboard.press('Enter');
  assert.equal(await p.locator('.notif-colheita .notif-sec').getAttribute('aria-expanded'), 'true');
});

test('a gaveta se chama Notificações: a fila deixou de ser o assunto do sino', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await pagina(t, { pendentes: [] });
  await p.click('#notif-botao');
  assert.equal(await p.locator('#notif-titulo').textContent(), 'Notificações');
});

test('aviso de rotina acende só o ponto, sem número; fica em Para saber; abrir a gaveta apaga o ponto', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await pagina(t, { pendentes: [] });
  await p.waitForFunction(() => document.querySelector('#notif-botao')?.getAttribute('aria-label') === 'Notificações: 1 aviso novo');
  assert.equal(await p.locator('#notif-n').textContent(), '');
  assert.equal(await p.locator('#notif-n').evaluate(n => !n.hidden && !n.classList.contains('n') && n.classList.contains('ponto')), true);
  await p.click('#notif-botao');
  await p.waitForSelector('.saber .notif-item');
  assert.match(await p.locator('.saber .notif-item').first().innerText(), /A rotina Resumo das horas terminou\.[\s\S]*42 horas/);
  assert.equal(await p.locator('.saber .notif-item.novo').count(), 1, 'o aviso novo leva o ponto aceso');
  assert.equal(await p.locator('.voce .notif-item').count(), 0, 'aviso não entra em Precisa de você');
  await p.waitForFunction(() => document.querySelector('#notif-n')?.hidden === true);
});

// Aviso de agente (ops/operacao/aviso-de-agente.mjs): o rosto do personagem, o nome do agente, os avisos de antes da mesma conversa
// numa linha e o botão para a conversa. Agente de id inventado. Prints: PRINTS_AVISOS=<pasta>.
test('aviso de agente no sino: o que espera ação em Precisa de você (conta no número e sai quando o card anda), o resto em Para saber', { skip: !CHROME, timeout: 60000 }, async t => {
  const conversa = '00000000-0000-4000-8000-000000000042', outra = '00000000-0000-4000-8000-000000000043';
  const agentes = [{ id: 'zq-inventado-77', nome: 'Faísca', personagem: 'ideias', esteira: {} }];
  const quando = new Date(Date.now() - 4 * 60_000).toISOString();
  let cards = [
    { numero: 42, titulo: 'Botão de exportar', tipo: 'pr-pronta', conversa, agente: 'zq-inventado-77', atualizado: quando },
    { numero: 43, titulo: 'Filtro por data', tipo: 'pergunta', conversa: outra, agente: 'zq-inventado-77', atualizado: quando },
    { numero: 44, titulo: 'Tela de login', tipo: 'travou', conversa: outra, agente: 'zq-inventado-77', atualizado: quando },
    { numero: 45, titulo: 'Busca na lista', tipo: 'travou', parado: true, conversa: outra, agente: 'zq-inventado-77', atualizado: quando },
  ];
  const p = await pagina(t, { agentes, cards: () => cards, avisos: { novos: 1, avisos: [
    { id: 'b2', tipo: 'agente', agente: 'zq-inventado-77', titulo: 'Está no ar: Relatório mensal', rotulo: 'No ar', texto: '', quando: Date.now(), link: `/conversa?abrir=${conversa}`, chave: `agente-${conversa}`, antes: ['Conferir no ar', 'Deploy falhou'] },
  ] } });
  // O número do sino conta os três cards que esperam ação, o travado também; o que o dono mesmo parou não conta.
  await p.waitForFunction(() => document.querySelector('#notif-n')?.textContent === '3');
  await p.click('#notif-botao');
  const voce = p.locator('.voce .notif-item');
  await voce.first().waitFor();
  await p.waitForFunction(() => [...document.querySelectorAll('.notif-item .notif-rosto img')].every(i => i.complete));
  assert.deepEqual(await voce.locator('.notif-titulo').allInnerTexts(), ['PR pronta: Botão de exportar.', 'Tem uma pergunta: Filtro por data.', 'Travou: Tela de login.']);
  assert.equal(await voce.first().locator('.notif-rosto img').getAttribute('src'), '/personagens/ideias-rosto.png');
  assert.equal(await voce.first().locator('a.notif-pri').getAttribute('href'), `/conversa?abrir=${conversa}`);
  assert.match(await voce.first().locator('.notif-meta').innerText(), /^Faísca · há \d+ min$/);
  const item = p.locator('.saber .notif-item').first();
  assert.equal(await item.locator('.notif-titulo').innerText(), 'Está no ar: Relatório mensal.');
  assert.equal(await item.locator('.notif-fazer').innerText(), 'Antes: Deploy falhou · Conferir no ar.', 'o título do card uma vez só');
  assert.match(await item.locator('.notif-meta').innerText(), /^Faísca · \d\d:\d\d$/);
  assert.equal(await item.locator('a.notif-pri').innerText(), 'Abrir conversa');
  assert.equal(await item.evaluate(n => n.classList.contains('falhou')), false, 'aviso de agente não é alerta vermelho');
  if (process.env.PRINTS_AVISOS) {
    const { mkdirSync } = await import('node:fs'); mkdirSync(process.env.PRINTS_AVISOS, { recursive: true });
    for (const tema of ['light', 'dark']) for (const largura of [1440, 390]) {
      await p.emulateMedia({ colorScheme: tema, reducedMotion: 'reduce' });
      await p.evaluate(x => { if (x === 'light') document.documentElement.dataset.theme = 'light'; else delete document.documentElement.dataset.theme; }, tema);
      await p.setViewportSize({ width: largura, height: largura > 500 ? 900 : 844 });
      await p.waitForTimeout(200);
      await p.screenshot({ path: join(process.env.PRINTS_AVISOS, `sino-${largura}-${tema === 'light' ? 'claro' : 'escuro'}.png`) });
    }
  }
  // A pergunta foi respondida, a PR foi para a main e o card travado retomou: na próxima leitura os três saem e o número some.
  cards = cards.filter(c => c.parado);
  await p.evaluate(() => window.dispatchEvent(new Event('focus')));
  await p.waitForFunction(() => document.querySelectorAll('.voce .notif-item').length === 0, null, { timeout: 15000 });
  assert.equal(await p.locator('#notif-n').innerText(), '');
});

test('card que a página viu mudar (painel-sino): o sino relê na hora, sem foco nem os 45 s; e a fila de propostas fora não segura os cards', { skip: !CHROME, timeout: 60000 }, async t => {
  const conversa = '00000000-0000-4000-8000-000000000052';
  const agentes = [{ id: 'zq-inventado-52', nome: 'Brasa', personagem: 'ideias', esteira: {} }];
  let cards = [{ numero: 52, titulo: 'Tela de busca', tipo: 'travou', conversa, agente: 'zq-inventado-52', atualizado: new Date().toISOString() }];
  const p = await pagina(t, { agentes, cards: () => cards });
  await p.waitForFunction(() => document.querySelector('#notif-n')?.textContent === '1');
  // O card foi cancelado; a conversa dele avisa o sino.
  cards = [];
  await p.evaluate(() => document.dispatchEvent(new Event('painel-sino')));
  await p.waitForFunction(() => document.querySelector('#notif-n')?.textContent === '', null, { timeout: 3000 });
  // A fila de propostas sai do ar (painel reiniciando): o card novo entra mesmo assim.
  await p.route('**/api/fila', (r) => r.fulfill({ status: 503, json: { erro: 'fora' } }));
  cards = [{ numero: 53, titulo: 'Filtro', tipo: 'pergunta', conversa, agente: 'zq-inventado-52', atualizado: new Date().toISOString() }];
  await p.evaluate(() => document.dispatchEvent(new Event('painel-sino')));
  await p.waitForFunction(() => document.querySelector('#notif-n')?.textContent === '1', null, { timeout: 3000 });
});

const FOTOS = process.env.FOTOS_NOTIF;
const fatoColeta = (id, texto, tags) => ({ id, pessoa: 'coleta', caminho: 'Projects/assuntos-dos-donos/MEMORY.md', linha: '- 2026-11-01 [' + tags + ']: ' + texto + ' (via coleta)', criadaEm: '2026-11-01T23:45:00Z', estado: 'pendente' });

test('fato da coleta: item sem linha crua, Ver os detalhes abre o pop-up, Esc fecha só ele e decidir segue para a próxima', { skip: !CHROME, timeout: 60000 }, async t => {
  const pendentes = [
    fatoColeta('f1', 'Falta regra para quem usa a Transferência de Potencial Construtivo e depois quer construir com potencial adicional no mesmo imóvel.', 'regra · Gmail "Re: 25.0.000170050-5 — dúvidas sobre a complementação" · link https://mail.google.com/mail/u/0/#inbox/1a18'),
    fatoColeta('f2', 'Ana precisa autorizar o acesso à pasta 10.6 Incorporação.', 'pendência · até 2026-11-20 · Gmail "Solicitação de compartilhamento" · link https://mail.google.com/mail/u/0/#inbox/1a19 · não conferido'),
  ];
  const p = await pagina(t, { contexto: 'painel', pendentes, multipessoa: true });
  await p.setViewportSize({ width: 1280, height: 860 });
  await p.click('#notif-botao');
  await p.waitForSelector('.fila-card .notif-titulo');
  const cartao = p.locator('.fila-card').first();
  const texto = await cartao.innerText();
  assert.doesNotMatch(texto, /https:|MEMORY\.md|\[regra|via coleta/);
  assert.match(texto, /A coleta achou isto para a memória\.[\s\S]*Falta regra/);
  assert.deepEqual(await cartao.locator('.notif-pe button').allTextContents(), ['Guardar', 'Não guardar']);
  assert.equal(await p.evaluate(() => document.querySelector('.notif-scroll').scrollWidth <= document.querySelector('.notif-scroll').clientWidth), true);
  if (FOTOS) await p.screenshot({ path: FOTOS + '/1-gaveta.png' });

  await cartao.getByRole('button', { name: 'Ver os detalhes' }).click();
  const dlg = p.locator('dialog.fila-det');
  await dlg.waitFor();
  assert.match(await dlg.locator('.fila-det-pos').innerText(), /1 de 2/);
  assert.equal(await dlg.locator('a.fila-fonte').getAttribute('target'), '_blank');
  assert.match(await dlg.innerText(), /Fonte: Gmail: Re: 25/);
  if (FOTOS) await p.screenshot({ path: FOTOS + '/2-popup.png' });

  await p.keyboard.press('Escape');
  await dlg.waitFor({ state: 'hidden' });
  assert.equal(await p.locator('.notif.aberta').count(), 1);

  await cartao.getByRole('button', { name: 'Ver os detalhes' }).click();
  await dlg.getByRole('button', { name: 'Aprovar' }).click();
  await p.waitForFunction(() => document.querySelector('.fila-det-titulo')?.textContent.startsWith('Ana precisa'));
  assert.match(await dlg.locator('.fila-det-pos').innerText(), /1 de 1/);
  await p.setViewportSize({ width: 390, height: 780 });
  assert.equal(await dlg.evaluate(d => d.getBoundingClientRect().right <= innerWidth && d.querySelector('footer').getBoundingClientRect().bottom <= innerHeight), true);
  if (FOTOS) await p.screenshot({ path: FOTOS + '/3-popup-celular.png' });
  await dlg.getByRole('button', { name: 'Recusar' }).click();
  await dlg.waitFor({ state: 'hidden' });
});

test('aviso novo traz negrito, bullets e Ver mais; o link ?fila=<id> abre o pop-up da proposta', { skip: !CHROME, timeout: 60000 }, async t => {
  const novo = fatoColeta('f9', 'Ana precisa autorizar o acesso à pasta 10.6 Incorporação.', 'pendência · até 2026-11-20 · Gmail "Solicitação de compartilhamento" · link https://mail.google.com/a');
  const pendentes = [];
  const p = await pagina(t, { contexto: 'painel', pendentes, multipessoa: true });
  await p.setViewportSize({ width: 1280, height: 860 });
  await p.waitForLoadState('networkidle');
  pendentes.push(novo);
  await p.evaluate(() => window.dispatchEvent(new Event('focus')));
  const aviso = p.locator('.notif-cartao');
  await aviso.waitFor();
  assert.equal(await aviso.locator('strong').innerText(), 'Ana precisa autorizar o acesso à pasta 10.6 Incorporação.');
  assert.match(await aviso.locator('ul').innerText(), /Tipo: Pendência[\s\S]*Prazo: 20\/11\/2026/);
  assert.equal(await aviso.getByRole('button', { name: 'Ver mais' }).count(), 1);
  if (FOTOS) await p.screenshot({ path: FOTOS + '/4-aviso.png', clip: { x: 800, y: 0, width: 480, height: 260 } });
  await aviso.locator('strong').click();
  await p.locator('dialog.fila-det').waitFor();
  assert.match(await p.locator('.fila-det-titulo').innerText(), /^Ana precisa/);

  const url = new URL(p.url());
  await p.goto(url.origin + '/?fila=f9');
  await p.locator('dialog.fila-det').waitFor();
  assert.equal(new URL(p.url()).search, '');
});

test('fila de uma pessoa (sem multipessoa): cartão como hoje e nada de pop-up', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await pagina(t, { contexto: 'painel', pendentes: [{ ...proposta, pessoa: 'ana' }] });
  await p.click('#notif-botao'); await p.waitForSelector('.fila-card');
  assert.equal(await p.locator('.fila-card .fila-linha').count(), 1);
  assert.equal(await p.locator('.fila-card .notif-pri').textContent(), 'Guardar');
  await p.locator('.fila-card').click({ position: { x: 10, y: 10 } });
  assert.equal(await p.locator('dialog.fila-det').count(), 0);
});

test('fila de uma pessoa: a rotina proposta mostra o horário em palavras; o personalizado guarda o cron na dica', { skip: !CHROME, timeout: 60000 }, async t => {
  const cron = (id, horario, quandoTexto, personalizado) => ({ id, tipo: 'cron', pessoa: 'ana', horario, quandoTexto, ...(personalizado && { personalizado }), pedido: 'resumir a caixa', enviaPara: [], acoes: [], criado: Date.now() });
  const p = await pagina(t, { contexto: 'painel', pendentes: [cron('c1', '25 9 * * *', 'Todo dia, às 09:25'), cron('c2', '0 8 */2 * *', 'Horário personalizado', true)] });
  await p.click('#notif-botao'); await p.waitForSelector('.fila-card');
  const horarios = await p.locator('.fila-fatos dt', { hasText: 'Horário' }).evaluateAll(dts => dts.map(dt => [dt.nextElementSibling.textContent, dt.nextElementSibling.title]));
  assert.deepEqual(horarios, [['Todo dia, às 09:25', ''], ['Horário personalizado', '0 8 */2 * *']]);
});

test('fila: rotina por evento mostra Dispara, Quem faz e Pode, sem "Horário inválido" nem "só lê e responde", e texto hostil não vira HTML', { skip: !CHROME, timeout: 60000 }, async t => {
  const hostil = '<img src=x onerror="window.__xss=1">';
  const evento = [['Dispara', 'Quando pedirem seu review numa PR de ' + hostil], ['Leitura', 'usa o login do GitHub do servidor (o do dono)'], ['Quem faz', 'Claude Code, conta trabalho, repo ' + hostil], ['Entrega', 'review pendente para o dono enviar'], ['Pode', 'ler a PR e deixar um review pendente; enviar só com o seu manda']];
  const p = await pagina(t, { contexto: 'painel', pendentes: [{ id: 'e1', tipo: 'cron', pessoa: 'dono', gatilho: { tipo: 'github' }, evento, executorTipo: 'claude-code', pedido: 'revisar a PR', enviaPara: [], acoes: [], criado: Date.now() }] });
  await p.click('#notif-botao'); await p.waitForSelector('.fila-card');
  // Os fatos ficam recolhidos em "Ver os detalhes": confere o texto, não a pintura.
  const rotulos = await p.locator('.fila-fatos dt').allTextContents();
  for (const r of ['Dispara', 'Leitura', 'Quem faz', 'Entrega', 'Pode']) assert.ok(rotulos.includes(r), r);
  assert.ok(!rotulos.includes('Horário'));
  const texto = await p.locator('.fila-card').innerText();
  assert.ok(!/Horário inválido/i.test(texto) && !/só lê e responde/.test(texto), texto);
  assert.ok(texto.includes(hostil), 'o texto hostil aparece como texto');
  assert.equal(await p.locator('.fila-card img').count(), 0);
  assert.equal(await p.evaluate(() => window.__xss), undefined);
});

test('sem multipessoa, ?fila=<id> só abre a gaveta e o aviso é o texto de hoje', { skip: !CHROME, timeout: 60000 }, async t => {
  const pendentes = [];
  const p = await pagina(t, { contexto: 'painel', pendentes });
  await p.waitForLoadState('networkidle');
  pendentes.push({ ...proposta, pessoa: 'ana' });
  await p.evaluate(() => window.dispatchEvent(new Event('focus')));
  // O aviso simples é o mesmo toast do painel, com "Ver" para abrir a gaveta.
  await p.locator('.toast').waitFor();
  assert.equal(await p.locator('.toast .toast-texto').innerText(), 'Nova proposta de @ana');
  assert.equal(await p.locator('.notif-toast').count(), 0);
  await p.locator('.toast').getByRole('button', { name: 'Ver' }).click();
  await p.locator('.notif.aberta').waitFor();
  await p.goto(new URL(p.url()).origin + '/?fila=p1');
  await p.locator('.notif.aberta').waitFor();
  await p.waitForSelector('.fila-card');
  assert.equal(await p.locator('dialog.fila-det').count(), 0);
});

test('o formato troca na leitura seguinte quando o módulo liga ou desliga', { skip: !CHROME, timeout: 60000 }, async t => {
  let multi = false;
  const p = await pagina(t, { contexto: 'painel', pendentes: [{ ...proposta, pessoa: 'ana' }], multipessoa: () => multi });
  // Uma pessoa: o conteúdo abre no lugar (details); fila compartilhada: "Ver os detalhes" abre o pop-up.
  await p.click('#notif-botao'); await p.waitForSelector('.fila-card details .fila-linha', { state: 'attached' });
  multi = true; await p.evaluate(() => window.dispatchEvent(new Event('focus')));
  await p.waitForSelector('.fila-card .notif-mais-botao');
  multi = false; await p.evaluate(() => window.dispatchEvent(new Event('focus')));
  await p.waitForSelector('.fila-card details .fila-linha', { state: 'attached' });
});

test('proposta já resolvida por outro dono: o pop-up diz isso e a gaveta segue', { skip: !CHROME, timeout: 60000 }, async t => {
  const pendentes = [];
  const p = await pagina(t, { contexto: 'painel', pendentes, multipessoa: true });
  await p.waitForLoadState('networkidle');
  await p.goto(new URL(p.url()).origin + '/?fila=sumiu');
  await p.locator('.notif.aberta').waitFor();
  await p.waitForFunction(() => document.querySelector('.fila-status')?.textContent === 'Essa proposta já foi resolvida.');
  await p.waitForTimeout(400);
  assert.equal(await p.locator('.fila-status').innerText(), 'Essa proposta já foi resolvida.');
  assert.equal(await p.locator('dialog.fila-det[open]').count(), 0);
  // Chega uma proposta na leitura seguinte: o contador volta; aprovar pelo cartão mostra o resultado.
  pendentes.push({ ...proposta, id: 'p7', pessoa: 'ana' });
  await p.evaluate(() => window.dispatchEvent(new Event('focus')));
  await p.waitForFunction(() => document.querySelector('.fila-status')?.textContent === '1 proposta pendente');
  await p.locator('.fila-card .notif-pri[data-acao=aprovar]').click();
  await p.waitForFunction(() => /^Aprovada/.test(document.querySelector('.fila-status')?.textContent ?? ''));
  await p.click('.notif-x');
  await p.locator('.notif.aberta').waitFor({ state: 'detached' }).catch(() => {});
  assert.equal(await p.locator('.notif.aberta').count(), 0);
});

test('o item Propostas do menu abre a gaveta sem sair da página', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await pagina(t, { contexto: 'painel', pendentes: [{ ...proposta, pessoa: 'ana' }], multipessoa: true });
  const antes = p.url();
  await p.click('#trilho [data-s="fila"]');
  await p.locator('.notif.aberta').waitFor();
  assert.equal(p.url(), antes);
});

test('pedido de colaborador no sino: "Ana pediu a Financas para…", rosto da pessoa, Aprovar decide por POST e o item mostra o resultado', { skip: !CHROME, timeout: 60000 }, async t => {
  const aprovacoes = [{ id: 'ap1', agente: 'financas', pessoa: 'ana', aprovador: 'gustavo', caminho: 'painel', sessao: 's1', titulo: 'Enviar <i>e-mail</i>?', criado: Date.now(), expira: Date.now() + 3600000 }];
  const decididos = [];
  const p = await pagina(t, { contexto: 'painel', aprovacoes, decididos });
  await p.click('#notif-botao');
  const caixa = p.locator('#notif-voce .notif-item');
  await caixa.waitFor();
  assert.equal(await caixa.locator('.notif-titulo').textContent(), 'Ana pediu a Financas para enviar <i>e-mail</i>.');
  assert.equal(await caixa.locator('i').count(), 0, 'título como texto');
  assert.ok(await caixa.locator('.notif-rosto.cor-pessoa').count());
  assert.equal(await caixa.locator('a').count(), 0);
  await caixa.locator('.notif-pri').click();
  await p.waitForFunction(() => document.querySelector('.notif-feito')?.textContent === 'Aprovado. Ana fica sabendo.', null, { timeout: 5000 });
  assert.deepEqual(decididos, [{ id: 'ap1', decisao: 'aceitar' }]);
  await p.waitForFunction(() => document.querySelector('#notif-n')?.hidden === true || document.querySelector('#notif-n')?.textContent === '');
});

test('pedido de review no sino: a frase da PR, a explicação, só "Ver review" no cartão, prazo em dias e texto como texto', { skip: !CHROME, timeout: 60000 }, async t => {
  const aprovacoes = [{ id: 'rev1', tipo: 'review', agente: 'desenvolvedor', caminho: 'rotina', sessao: null, titulo: 'Enviar o review da #530', onde: 'GitHub', detalhes: [['PR', '#530 de ana'], ['Comentários', '1']], criado: Date.now(), expira: Date.now() + 7 * 864e5 + 60000,
    review: { slug: 'acme/app', numero: 530, corpo: 'ok', explicacao: 'A <b>PR</b> está boa.', comentarios: [{ caminho: 'a.ts', linha: 1, texto: 'x' }] } }];
  const p = await pagina(t, { contexto: 'painel', aprovacoes, decididos: [] });
  await p.click('#notif-botao');
  const caixa = p.locator('#notif-voce .notif-item');
  await caixa.waitFor();
  assert.equal(await caixa.locator('.notif-titulo').textContent(), 'O Desenvolvedor revisou a PR #530 de ana e achou 1 ponto.');
  assert.equal(await caixa.locator('.notif-citacao').textContent(), 'A <b>PR</b> está boa.');
  assert.equal(await caixa.locator('b').count(), 0, 'explicação não vira HTML');
  assert.deepEqual(await caixa.locator('.notif-pe button').allTextContents(), ['Ver review']);
  const ir = caixa.getByRole('link', { name: 'Abrir no GitHub' });
  assert.deepEqual([await ir.getAttribute('href'), await ir.getAttribute('target'), await ir.getAttribute('rel'), await ir.getAttribute('class')], ['https://github.com/acme/app/pull/530', '_blank', 'noopener noreferrer', 'notif-link']);
  assert.notEqual(await ir.evaluate(n => getComputedStyle(n).color), await caixa.locator('.notif-pri').evaluate(n => getComputedStyle(n).backgroundColor), 'texto, não botão cheio');
  assert.match(await caixa.locator('.notif-meta').textContent(), /GitHub · vence em 7 dias/);
});

test('pedido de review no sino: "Ver review" abre o pop-up com o corpo e os comentários como texto; Esc fecha só ele e o foco volta', { skip: !CHROME, timeout: 60000 }, async t => {
  const corpo = 'Resumo da review.\n\n<img src=x onerror="window.__xss=1"> duas linhas\nterceira';
  const review = { slug: 'acme/app', numero: 530, url: 'https://github.com/acme/app/pull/530', corpo, comentarios: [{ caminho: 'src/a.ts', linha: 12, texto: '<b>Missing</b> null check.\nSegunda linha.' }, { caminho: 'src/b.ts', linha: null, texto: 'Sem linha.' }] };
  const aprovacoes = [{ id: 'rev1', tipo: 'review', agente: 'financas', caminho: 'rotina', sessao: null, titulo: 'Enviar o review da #530', onde: 'GitHub', detalhes: [['PR', '#530 de ana']], criado: Date.now(), expira: Date.now() + 7 * 864e5, texto: 'aviso', review }];
  const p = await pagina(t, { contexto: 'painel', aprovacoes, decididos: [] });
  await p.click('#notif-botao');
  const ver = p.getByRole('button', { name: 'Ver review' });
  await ver.click();
  const d = p.locator('dialog.rev-pop[open]');
  await d.waitFor();
  assert.equal(await d.locator('h2').textContent(), 'Review da PR #530');
  const ir = d.getByRole('link', { name: 'Abrir a PR no GitHub' });
  assert.deepEqual([await ir.getAttribute('href'), await ir.getAttribute('target'), await ir.getAttribute('rel')], ['https://github.com/acme/app/pull/530', '_blank', 'noopener noreferrer']);
  assert.equal(await d.locator('.rev-pop-corpo').textContent(), corpo);
  assert.equal(await d.locator('.rev-pop-corpo').evaluate(n => getComputedStyle(n).whiteSpace), 'pre-wrap');
  assert.deepEqual(await d.locator('.rev-pop-com code').allTextContents(), ['src/a.ts:12', 'src/b.ts']);
  assert.deepEqual(await d.locator('.rev-pop-com p').allTextContents(), ['<b>Missing</b> null check.\nSegunda linha.', 'Sem linha.']);
  assert.equal(await d.locator('img, b').count(), 0, 'texto da review não vira HTML');
  assert.equal(await p.evaluate(() => window.__xss), undefined);
  assert.deepEqual(await d.locator('.rev-pop-escolha label > span').evaluateAll(ns => ns.map(n => n.firstChild.textContent)), ['Pedir mudanças', 'Aprovar a PR', 'Só comentar']);
  assert.equal(await d.locator('.rev-pop-escolha small').first().textContent(), 'ana precisa corrigir antes do merge.');
  assert.equal(await d.locator('input[type=radio]:checked').count(), 0, 'nenhuma resposta vem marcada');
  assert.equal(await d.getByRole('button', { name: 'Mandar review' }).isDisabled(), true, 'sem escolha, nada a mandar');
  assert.ok(await p.evaluate(() => document.querySelector('dialog.rev-pop').contains(document.activeElement) && document.activeElement.tagName !== 'BUTTON'), 'o foco entra no texto, nunca num botão');
  await p.keyboard.press('Escape');
  await p.waitForFunction(() => !document.querySelector('dialog.rev-pop[open]'));
  assert.ok(await p.locator('.notif.aberta').isVisible(), 'a gaveta segue aberta');
  assert.equal(await p.evaluate(() => document.activeElement?.textContent), 'Ver review');
});

test('pedido de review antigo, sem o corpo guardado: o pop-up mostra o texto do aviso; pedido comum não tem "Ver review"', { skip: !CHROME, timeout: 60000 }, async t => {
  const texto = 'PR #529 de ana: 1 comentário\nResumo: <i>ok</i>';
  const aprovacoes = [
    { id: 'rev0', tipo: 'review', agente: 'financas', caminho: 'rotina', sessao: null, titulo: 'Enviar o review da #529', onde: 'GitHub', detalhes: [], criado: Date.now(), expira: Date.now() + 864e5, texto, review: { numero: 529, url: 'javascript:alert(1)', corpo: null, comentarios: [] } },
    { id: 'ap1', agente: 'financas', caminho: 'rotina', titulo: 'Pagar?', criado: Date.now(), expira: Date.now() + 3600000 },
  ];
  const p = await pagina(t, { contexto: 'painel', aprovacoes, decididos: [] });
  await p.click('#notif-botao');
  await p.locator('#notif-voce .notif-item').first().waitFor();
  assert.equal(await p.getByRole('button', { name: 'Ver review' }).count(), 1);
  await p.getByRole('button', { name: 'Ver review' }).click();
  const d = p.locator('dialog.rev-pop[open]');
  await d.waitFor();
  assert.equal(await d.locator('h2').textContent(), 'Review da PR #529');
  assert.equal(await d.locator('.rev-pop-corpo').textContent(), texto);
  assert.equal(await d.locator('i').count(), 0);
  assert.equal(await d.locator('a').count(), 0, 'url que não é https não vira link');
  assert.equal(await p.locator('#notif-voce').getByRole('link', { name: 'Abrir no GitHub' }).count(), 0, 'sem slug, sem link no sino');
});

test('pop-up da review: cada escolha manda o evento certo ao servidor; Descartar recusa sem evento; pedido comum segue Aprovar e Recusar', { skip: !CHROME, timeout: 90000 }, async t => {
  for (const [rotulo, evento, feito] of [
    ['Pedir mudanças', 'REQUEST_CHANGES', 'Pedido de mudanças: mando ao GitHub em até 1 min.'],
    ['Aprovar a PR', 'APPROVE', 'PR aprovada: mando ao GitHub em até 1 min.'],
    ['Só comentar', 'COMMENT', 'Comentários: mando ao GitHub em até 1 min.'],
  ]) {
    const aprovacoes = [{ id: 'rev1', tipo: 'review', agente: 'financas', caminho: 'rotina', sessao: null, titulo: 'Enviar o review da #530', onde: 'GitHub', detalhes: [['PR', '#530 de ana']], criado: Date.now(), expira: Date.now() + 7 * 864e5, review: { numero: 530, corpo: 'ok', comentarios: [] } }];
    const decididos = [];
    const p = await pagina(t, { contexto: 'painel', aprovacoes, decididos });
    await p.click('#notif-botao');
    await p.getByRole('button', { name: 'Ver review' }).click();
    const d = p.locator('dialog.rev-pop[open]');
    await d.waitFor();
    await d.getByRole('radio', { name: new RegExp('^' + rotulo) }).check();
    await d.getByRole('button', { name: 'Mandar review' }).click();
    await p.waitForFunction(x => document.querySelector('.notif-feito')?.textContent === x, feito);
    assert.equal(await p.locator('dialog.rev-pop[open]').count(), 0);
    assert.deepEqual(decididos, [{ id: 'rev1', decisao: 'aceitar', evento }], rotulo);
  }
  // Descartar review: recusa, sem evento
  const aprovacoes = [{ id: 'rev2', tipo: 'review', agente: 'financas', caminho: 'rotina', sessao: null, titulo: 'Enviar o review da #531', onde: 'GitHub', detalhes: [], criado: Date.now(), expira: Date.now() + 7 * 864e5, review: { numero: 531, corpo: 'ok', comentarios: [] } }];
  const decididos = [];
  const p = await pagina(t, { contexto: 'painel', aprovacoes, decididos });
  await p.click('#notif-botao');
  await p.getByRole('button', { name: 'Ver review' }).click();
  await p.locator('dialog.rev-pop[open]').getByRole('button', { name: 'Descartar review' }).click();
  await p.waitForFunction(() => /^Review descartada/.test(document.querySelector('.notif-feito')?.textContent ?? ''));
  assert.deepEqual(decididos, [{ id: 'rev2', decisao: 'recusar' }]);
  // pedido comum: Aprovar e Recusar, sem evento
  const comum = [{ id: 'ap1', agente: 'financas', caminho: 'rotina', titulo: 'Pagar?', criado: Date.now(), expira: Date.now() + 3600000 }];
  const d2 = [];
  const p2 = await pagina(t, { contexto: 'painel', aprovacoes: comum, decididos: d2 });
  await p2.click('#notif-botao');
  await p2.locator('#notif-voce .notif-item').waitFor();
  assert.deepEqual(await p2.locator('#notif-voce .notif-pe button').allTextContents(), ['Aprovar', 'Recusar']);
  await p2.getByRole('button', { name: 'Recusar' }).click();
  await p2.waitForFunction(() => document.querySelector('.notif-feito')?.textContent === 'Recusado.');
  assert.deepEqual(d2, [{ id: 'ap1', decisao: 'recusar' }]);
});

test('Prospecção no sino: texto e nicho são aviso com Abrir conversa; os envios viram um item e o pop-up manda só as marcadas; decidido some na releitura', { skip: !CHROME, timeout: 60000 }, async t => {
  const prospeccao = [
    { id: 1, agente: 'vendas', nomeDoAgente: 'Vendas', tipo: 'texto', criada: new Date().toISOString(), texto: { chave: 'abertura', atual: 'Oi', nova: '<b>Oi</b>' }, aviso: 'Vendas propôs um texto: abertura', link: '/conversa?agente=vendas' },
    { id: 2, agente: 'vendas', nomeDoAgente: 'Vendas', tipo: 'nicho', criada: new Date().toISOString(), nicho: { nome: 'Pet <img src=x onerror=alert(1)>' }, aviso: 'x', link: '/conversa?agente=vendas' },
    { id: 3, agente: 'vendas', nomeDoAgente: 'Vendas', tipo: 'envio', criada: new Date().toISOString(), envio: { tipo: 'abertura', texto: 'Oi, tudo bem?', comImagem: false, lead: 9, nomeExibicao: 'Loja' } },
    { id: 4, agente: 'vendas', nomeDoAgente: 'Vendas', tipo: 'envio', criada: new Date().toISOString(), envio: { tipo: 'resposta', texto: 'Que bom!', comImagem: false, lead: 10, nomeExibicao: 'Pet Feliz' } },
    { id: 5, agente: 'vendas', nomeDoAgente: 'Vendas', tipo: 'pix', criada: new Date().toISOString() },
  ];
  const decididos = [];
  const p = await pagina(t, { prospeccao, decididos });
  await p.setViewportSize({ width: 1440, height: 900 });
  // 4 itens (texto, nicho, os envios juntos, pix); o aviso de rotina do servidor falso só acende o ponto.
  await p.waitForFunction(() => document.querySelector('#notif-n')?.textContent === '4');
  assert.equal(await p.locator('#notif-botao').getAttribute('aria-label'), 'Notificações: 4 coisas precisam de você e 1 aviso novo');
  await p.click('#notif-botao');
  const titulos = await p.locator('#notif-voce .notif-titulo').allTextContents();
  assert.ok(titulos.includes('Vendas propôs um texto novo para a primeira mensagem.'), titulos);
  assert.ok(titulos.includes('Vendas propôs um nicho novo: Pet <img src=x onerror=alert(1)>.'), titulos);
  assert.ok(titulos.includes('Vendas escreveu 2 mensagens e espera seu ok.'), titulos);
  assert.ok(titulos.includes('Vendas pede seu ok para um pagamento por PIX.'), titulos);
  assert.equal(await p.getByText('mudança de texto').count(), 0);
  assert.equal(await p.locator('#notif-voce img').count(), 0, 'o aviso entra como texto');
  // O painel abre animado: o papel de link só existe quando ele está visível.
  await p.getByRole('link', { name: 'Abrir conversa' }).nth(1).waitFor();
  assert.deepEqual(await p.getByRole('link', { name: 'Abrir conversa' }).evaluateAll(as => as.map(a => a.getAttribute('href'))), ['/conversa?agente=vendas', '/conversa?agente=vendas']);
  if (FOTOS) await p.screenshot({ path: FOTOS + '/sino-proposta.png' });
  // As mensagens: desmarca uma e manda a outra; a desmarcada é recusada.
  await p.getByRole('button', { name: 'Revisar mensagens' }).click();
  const d = p.locator('dialog.notif-msgs[open]');
  await d.waitFor();
  assert.equal(await d.locator('h2').textContent(), '2 mensagens de Vendas');
  assert.equal(await d.locator('.rev-pop-pri').textContent(), 'Mandar as 2');
  await d.getByRole('checkbox').nth(1).uncheck();
  assert.equal(await d.locator('.rev-pop-pri').textContent(), 'Mandar 1');
  await d.locator('.rev-pop-pri').click();
  await p.waitForFunction(() => document.querySelector('.notif-feito')?.textContent === '1 mensagem aprovada. Sai no próximo envio.');
  assert.deepEqual(decididos, [{ id: 3, decisao: 'aprovar' }, { id: 4, decisao: 'recusar' }]);
  // Decidido no chat (outra aba): some na releitura seguinte.
  prospeccao.splice(0, 2);
  await p.evaluate(() => window.dispatchEvent(new Event('focus')));
  await p.waitForFunction(() => ![...document.querySelectorAll('#notif-voce .notif-titulo')].some(n => /propôs/.test(n.textContent)));
});

test('sino: × tira um item, Limpar tira tudo sem decidir nada, Desfazer volta; vale depois de recarregar e item novo aparece', { skip: !CHROME, timeout: 60000 }, async t => {
  // As 6 propostas de texto antigas (sem rodada) e um PIX; o aviso de rotina do servidor falso fica em Para saber.
  const prospeccao = [1, 2, 3, 4, 5, 6].map(id => ({ id, agente: 'vendas', nomeDoAgente: 'Vendas', tipo: 'texto', rodada: null, criada: `2026-12-0${id}T10:00:00.000Z`, texto: { chave: 'abertura' }, link: '/conversa?agente=vendas' }));
  prospeccao.push({ id: 8, agente: 'vendas', nomeDoAgente: 'Vendas', tipo: 'pix', criada: new Date().toISOString() });
  const decididos = [], sino = new Map(), postsDoSino = [];
  const p = await pagina(t, { prospeccao, decididos, sino, postsDoSino });
  await p.setViewportSize({ width: 1440, height: 900 });
  await p.waitForFunction(() => document.querySelector('#notif-n')?.textContent === '7');
  await p.click('#notif-botao');
  const itensVoce = p.locator('#notif-voce .notif-item');
  await p.waitForFunction(() => document.querySelectorAll('#notif-voce .notif-dispensar').length === 7);
  assert.equal(await p.locator('#notif-voce [aria-label="Dispensar"]').count(), 7);
  // Para saber: o aviso de rotina e a colheita da semana.
  await p.waitForFunction(() => document.querySelectorAll('.notif-grupo.saber .notif-item').length === 2);
  // × no primeiro: some da lista e do número; o servidor guarda chave e versão (com CSRF), e nada é decidido.
  const primeira = await itensVoce.first().getAttribute('data-chave');
  await itensVoce.first().getByRole('button', { name: 'Dispensar' }).click();
  await p.waitForFunction(() => document.querySelector('#notif-n')?.textContent === '6');
  assert.equal(await p.locator(`#notif-voce [data-chave="${primeira}"]`).count(), 0);
  assert.equal(postsDoSino[0].caminho, '/api/sino/dispensar'); assert.equal(postsDoSino[0].csrf, 'teste');
  assert.equal(postsDoSino[0].itens.length, 1); assert.equal(postsDoSino[0].itens[0].chave, primeira);
  // Limpar: os dois grupos saem, sem pergunta; a linha confirma e oferece Desfazer.
  await p.getByRole('button', { name: 'Limpar' }).click();
  await p.waitForFunction(() => document.querySelector('#notif-n')?.hidden === true);
  assert.equal(await itensVoce.count(), 0);
  assert.equal(await p.locator('.notif-grupo.saber').isHidden(), true);
  assert.equal(await p.locator('.notif-vazio').isVisible(), true);
  assert.equal(await p.locator('.notif-limpo span').textContent(), 'Notificações limpas.');
  assert.equal(await p.locator('.notif-limpo').getAttribute('role'), 'status');
  assert.equal(await p.evaluate(() => document.activeElement?.textContent), 'Desfazer', 'o foco vai para o Desfazer');
  assert.equal(await p.getByRole('button', { name: 'Limpar' }).isDisabled(), true);
  assert.deepEqual(decididos, [], 'dispensar não decide nada');
  assert.equal(sino.size, 9, '7 de Precisa de você e 2 de Para saber');
  if (FOTOS) await p.screenshot({ path: FOTOS + '/sino-limpo.png' });
  // Desfazer: volta tudo o que o Limpar tirou (o primeiro, tirado antes pelo ×, continua fora).
  await p.getByRole('button', { name: 'Desfazer' }).click();
  await p.waitForFunction(() => document.querySelector('#notif-n')?.textContent === '6');
  assert.equal(await p.locator('.notif-grupo.saber .notif-item').count(), 2);
  assert.deepEqual([...sino.keys()], [primeira]);
  // Limpa de novo e recarrega (outro aparelho lê o mesmo registro): continua limpo.
  await p.getByRole('button', { name: 'Limpar' }).click();
  await p.waitForFunction(() => document.querySelector('#notif-n')?.hidden === true);
  await p.reload();
  await p.waitForTimeout(1000);
  assert.equal(await p.locator('#notif-n').textContent(), '', 'nenhum número depois de recarregar');
  // Proposta nova do mesmo alvo (outro id e data): aparece; a velha segue fora.
  prospeccao.push({ id: 9, agente: 'vendas', nomeDoAgente: 'Vendas', tipo: 'texto', criada: new Date().toISOString(), texto: { chave: 'abertura' }, link: '/conversa?agente=vendas' });
  await p.evaluate(() => window.dispatchEvent(new Event('focus')));
  await p.waitForFunction(() => document.querySelector('#notif-n')?.textContent === '1');
  await p.click('#notif-botao');
  assert.deepEqual(await p.locator('#notif-voce .notif-item').evaluateAll(l => l.map(li => li.dataset.chave)), ['prosp-9']);
});

test('sino sem a rota de dispensar (não é o dono): nem × nem Limpar', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await pagina(t, { aprovacoes: [{ id: 'ap1', agente: 'revy', caminho: 'telegram', titulo: 'Você quer mandar um e-mail?', onde: 'Gmail', criado: Date.now(), expira: Date.now() + 3600e3 * 5, detalhes: [] }] });
  await p.waitForFunction(() => document.querySelector('#notif-n')?.textContent === '1');
  await p.click('#notif-botao');
  await p.locator('#notif-voce .notif-item').waitFor();
  assert.equal(await p.locator('.notif-dispensar').count(), 0);
  assert.equal(await p.getByRole('button', { name: 'Limpar' }).count(), 0);
});

// O que /api/configuracoes devolve: Claude logado, o resto por fazer (1 de 4).
const config = (extra = {}) => ({ claude: { disponivel: true, logado: true, contas: null }, deepseek: { via: null }, composio: { ligada: false }, github: { gh: true, logado: false, conta: null }, desktop: false, sessao: 's1', ...extra });

test('configuração pendente: o sino conta o item, mostra o placar e Continuar leva ao primeiro passo que falta', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await pagina(t, { contexto: 'painel', sino: new Map(), configuracoes: config() });
  await p.waitForFunction(() => document.querySelector('#notif-n')?.textContent === '1');
  await p.click('#notif-botao');
  const item = p.locator('.voce .notif-item[data-chave="configuracao"]');
  await item.waitFor();
  assert.equal(await item.locator('.notif-titulo').innerText(), 'Termine a configuração · 1 de 4 prontos');
  assert.match(await item.locator('.notif-fazer').innerText(), /^Faltam o OpenCode, a Composio e o GitHub\./);
  await foto(p, 'sino');
  await Promise.all([p.waitForURL('**/configuracoes?passo=deepseek', { waitUntil: 'commit' }), item.locator('a.notif-pri').click()]);
});

test('GitHub pela metade (só o Desenvolvedor): o sino ainda diz que falta o GitHub e leva ao passo dele', { skip: !CHROME, timeout: 60000 }, async t => {
  const configuracoes = config({ deepseek: { via: 'opencode-go' }, composio: { ligada: true }, github: { gh: true, logado: true, conta: 'ana', agentes: { ligado: false, conta: null } } });
  const p = await pagina(t, { contexto: 'painel', sino: new Map(), configuracoes });
  await p.waitForFunction(() => document.querySelector('#notif-n')?.textContent === '1');
  await p.click('#notif-botao');
  const item = p.locator('.voce .notif-item[data-chave="configuracao"]');
  await item.waitFor();
  assert.equal(await item.locator('.notif-titulo').innerText(), 'Termine a configuração · 3 de 4 prontos');
  assert.match(await item.locator('.notif-fazer').innerText(), /GitHub/);
  await Promise.all([p.waitForURL('**/configuracoes?passo=github', { waitUntil: 'commit' }), item.locator('a.notif-pri').click()]);
});

test('configuração dispensada: some do sino até o próximo login, e só volta se ainda faltar algo', { skip: !CHROME, timeout: 60000 }, async t => {
  let cfg = config();
  const sino = new Map();
  const p = await pagina(t, { contexto: 'painel', sino, configuracoes: () => cfg });
  await p.click('#notif-botao');
  const item = p.locator('.voce .notif-item[data-chave="configuracao"]');
  await item.waitFor();
  await item.locator('.notif-dispensar').click();
  await item.waitFor({ state: 'detached' });
  assert.equal(sino.get('configuracao'), 's1', 'a marca guarda a sessão');
  // Mesma sessão: recarregar não traz de volta.
  await p.reload(); await p.click('#notif-botao'); await p.locator('.notif-vazio').waitFor();
  await p.waitForTimeout(300);
  assert.equal(await item.count(), 0);
  assert.equal(await p.locator('#notif-n').evaluate(n => n.classList.contains('n')), false);
  // Outro login, ainda faltando: volta.
  cfg = config({ sessao: 's2' });
  await p.reload(); await p.click('#notif-botao');
  await item.waitFor();
  // Outro login com tudo pronto: nada.
  cfg = config({ sessao: 's3', deepseek: { via: 'opencode-go' }, composio: { ligada: true }, github: { gh: true, logado: true, conta: 'ana', agentes: { ligado: true, conta: '@ana' } } });
  await p.reload(); await p.click('#notif-botao'); await p.locator('.notif-vazio').waitFor();
  await p.waitForTimeout(300);
  assert.equal(await item.count(), 0);
});

test('configuração completa ou quem não é o dono: o sino não mostra o item', { skip: !CHROME, timeout: 60000 }, async t => {
  // GitHub sem o gh (fora do desktop): o acesso do Desenvolvedor não conta, o dos agentes (pela Composio) basta.
  for (const configuracoes of [config({ deepseek: { via: 'deepseek' }, composio: { ligada: true }, github: { gh: false, logado: false, conta: null, agentes: { ligado: true, conta: '@ana' } } }), 403]) {
    const p = await pagina(t, { contexto: 'painel', sino: new Map(), configuracoes });
    await p.waitForTimeout(500);
    // O aviso de rotina do stub acende só o ponto; número, nenhum.
    assert.equal(await p.locator('#notif-n').evaluate(n => n.classList.contains('n') || n.textContent !== ''), false);
    await p.click('#notif-botao'); await p.locator('.notif-vazio').waitFor();
    assert.equal(await p.locator('.notif-item[data-chave="configuracao"]').count(), 0);
  }
});

test('colheita vazia não avisa: nada de relatório pronto, e o Limpar segue apagado', { skip: !CHROME, timeout: 60000 }, async t => {
  const pedidos = [], p = await pagina(t, { avisos: { avisos: [], novos: 0 }, sino: new Map(), pedidos, colheita: { texto: 'Colheita: nada novo esta semana.', itens: 0 } });
  const lida = p.waitForResponse(r => r.url().endsWith('/api/fila/colheita'));
  await p.click('#notif-botao'); await lida; await p.waitForTimeout(300);
  assert.equal(await p.locator('.notif-colheita').count(), 0);
  assert.doesNotMatch(await p.locator('.notif').innerText(), /olheita|Para saber/);
  assert.equal(await p.locator('.notif-limpar').isDisabled(), true);
});

test('sem agente de Prospecção o sino não pede as rotas dela; com um, de qualquer id, pede', { skip: !CHROME, timeout: 60000 }, async t => {
  const agente = { id: 'zq-inventado', nome: 'Inventado', personagem: 'agenda', tipo: 'comum' };
  const sem = [], com = [];
  const a = await pagina(t, { agentes: [agente], pedidos: sem });
  await a.waitForTimeout(600);
  assert.ok(sem.includes('/api/fila'), 'o sino leu');
  assert.deepEqual(sem.filter(c => c.startsWith('/api/prospeccao/')), []);
  const b = await pagina(t, { agentes: [{ ...agente, tipo: 'prospeccao' }], prospeccao: [], pedidos: com });
  await b.waitForTimeout(600);
  assert.ok(com.includes('/api/prospeccao/pendencias') && com.includes('/api/prospeccao/avisos'));
});
