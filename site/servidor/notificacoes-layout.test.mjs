import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { chromium } from 'playwright';
import { encontrarChrome } from '../../ops/arquivos/arquivos.mjs';

const CHROME = encontrarChrome();
const SITE = join(import.meta.dirname, '../publico');
// Rodam nos dois lados e moram em ops/comum; o server.mjs os serve pela mesma rota.
const COMUM = new Set(['diff.mjs', 'fila-modelo.mjs']);
const TIPOS = { '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript', '.svg': 'image/svg+xml' };

// `multipessoa` é um booleano ou uma função lida a cada pedido (o servidor real lê o predicado a cada pedido).
async function pagina(t, { pendentes = [], contexto = 'editor', multipessoa = false, aprovacoes = [], decididos = [], prospeccao = null } = {}) {
  const multi = () => typeof multipessoa === 'function' ? multipessoa() : multipessoa;
  const servidor = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://local'), caminho = url.pathname;
    if (caminho === '/') {
      res.setHeader('content-type', 'text/html; charset=utf-8');
      const painel = url.searchParams.has('painel') ? '<link rel="stylesheet" href="/painel.css">' : '';
      const classe = url.searchParams.has('painel') ? '' : ' class="editor-page"';
      return res.end(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/casca.css">${painel}<link rel="stylesheet" href="/fila.css"><link rel="stylesheet" href="/notificacoes.css"></head><body${classe}><nav id="trilho"><a href="/?fila" data-s="fila">Propostas</a></nav><button id="notif-botao" class="notif-sino vidro" type="button"><span id="notif-n"></span>Notificações</button><script type="module" src="/notificacoes.js"></script></body></html>`);
    }
    if (caminho === '/api/agente') return json(res, { csrf: 'teste' });
    if (caminho === '/api/fila/aprovar' || caminho === '/api/fila/recusar') {
      let dados = ''; for await (const pedaco of req) dados += pedaco;
      const i = pendentes.findIndex(x => x.id === JSON.parse(dados).id); if (i >= 0) pendentes.splice(i, 1);
      return json(res, { ok: true });
    }
    if (caminho === '/api/fila') return json(res, { pendentes, ...(multi() ? { multipessoa: true } : {}) });
    if (caminho === '/api/avisos') return json(res, { avisos: [{ id: 'a1', tipo: 'rotina', titulo: 'Resumo das horas', texto: '42 horas', quando: Date.now() }], novos: 1 });
    if (caminho === '/api/aprovacoes/decidir') {
      let dados = ''; for await (const pedaco of req) dados += pedaco;
      const corpo = JSON.parse(dados); decididos.push(corpo); const i = aprovacoes.findIndex(x => x.id === corpo.id); if (i >= 0) aprovacoes.splice(i, 1);
      return json(res, { ok: true });
    }
    if (caminho === '/api/aprovacoes/pendentes') return json(res, { aprovacoes });
    if (caminho === '/api/fila/colheita') return json(res, { texto: Array.from({ length: 35 }, (_, i) => `${i + 1}. Item longo da colheita semanal`).join('\n') });
    // Prospecção só quando o teste a liga; sem ela, 404 como o módulo desligado.
    if (prospeccao && caminho === '/api/prospeccao/pendencias') return json(res, { pendencias: prospeccao });
    if (prospeccao && caminho === '/api/prospeccao/avisos') return json(res, { avisos: [] });
    if (prospeccao && caminho === '/api/prospeccao/pendencias/decidir') {
      let dados = ''; for await (const pedaco of req) dados += pedaco;
      const corpo = JSON.parse(dados); decididos.push(corpo); const i = prospeccao.findIndex(x => x.id === corpo.id); if (i >= 0) prospeccao.splice(i, 1);
      return json(res, { estado: corpo.decisao === 'aprovar' ? 'aprovada' : 'recusada' });
    }
    if (caminho.startsWith('/api/push/')) return json(res, {});
    const relativo = normalize(caminho.slice(1));
    if (!relativo || relativo.startsWith('..')) { res.statusCode = 404; return res.end(); }
    try {
      const bytes = await readFile(COMUM.has(relativo) ? join(import.meta.dirname, '../../ops/comum', relativo) : join(SITE, relativo));
      res.setHeader('content-type', TIPOS[extname(relativo)] ?? 'application/octet-stream');
      res.end(bytes);
    } catch { res.statusCode = 404; res.end(); }
  });
  await new Promise(ok => servidor.listen(0, '127.0.0.1', ok));
  const navegador = await chromium.launch({ executablePath: CHROME, headless: true });
  t.after(async () => { await navegador.close(); servidor.closeAllConnections(); await new Promise(ok => servidor.close(ok)); });
  const p = await navegador.newPage();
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

test('cartão pendente mantém leitura vertical e largura útil no painel estreito', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await pagina(t, {
    contexto: 'painel',
    pendentes: [{ ...proposta, linha: '- 2026-10-20: demonstração com uma linha longa para revisar antes de aprovar' }],
  });
  await p.setViewportSize({ width: 567, height: 748 });
  await p.click('#notif-botao');
  await p.waitForSelector('.fila-card');
  const medir = () => p.locator('.fila-card').evaluate(card => {
    const caixa = card.getBoundingClientRect();
    const blocos = [...card.children].slice(0, 4).map(n => {
      const r = n.getBoundingClientRect();
      return { classe: n.className, x: r.x, y: r.y, largura: r.width, altura: r.height };
    });
    const botoes = [...card.querySelectorAll('footer button')].map(n => n.getBoundingClientRect().height);
    return { altura: caixa.height, largura: caixa.width, display: getComputedStyle(card).display, blocos, botoes };
  });
  const conferir = layout => {
    assert.ok(layout.altura < 360, JSON.stringify(layout));
    assert.ok(layout.blocos.every(b => b.largura >= layout.largura - 40), JSON.stringify(layout));
    assert.ok(layout.blocos.every((b, i) => i === 0 || b.y >= layout.blocos[i - 1].y + layout.blocos[i - 1].altura), JSON.stringify(layout));
    assert.ok(layout.botoes.every(altura => altura >= 44), JSON.stringify(layout));
  };
  conferir(await medir());
  await p.setViewportSize({ width: 390, height: 844 });
  conferir(await medir());
});

test('gaveta usa um único scroller e ocupa a área útil em desktop e celular', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await pagina(t, { pendentes: [proposta] });
  await p.setViewportSize({ width: 1024, height: 768 });
  await p.click('#notif-botao');
  await p.click('.notif-colheita summary');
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

test('Tab sai do botão fechar e alcança a colheita quando não há propostas', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await pagina(t);
  await p.click('#notif-botao');
  await p.waitForFunction(() => document.activeElement?.classList.contains('notif-x'));
  assert.equal(await p.evaluate(() => document.activeElement?.className), 'notif-x');
  await p.keyboard.press('Tab');
  // Com push possível e sem permissão, o botão de ativar avisos vem antes da colheita.
  while (await p.evaluate(() => document.activeElement?.closest('.notif-push') !== null)) await p.keyboard.press('Tab');
  assert.equal(await p.evaluate(() => document.activeElement?.tagName), 'SUMMARY');
});

test('a gaveta se chama Notificações: a fila deixou de ser o assunto do sino', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await pagina(t, { pendentes: [] });
  await p.click('#notif-botao');
  assert.equal(await p.locator('#notif-titulo').textContent(), 'Notificações');
});

test('o sino conta e mostra o aviso de rotina; abrir a gaveta zera o contador', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await pagina(t, { pendentes: [] });
  await p.waitForFunction(() => document.querySelector('#notif-n')?.textContent === '1');
  await p.click('#notif-botao');
  await p.waitForSelector('.notif-aviso');
  assert.match(await p.locator('.notif-aviso').first().textContent(), /Resumo das horas.*Rotina/);
  await p.waitForFunction(() => document.querySelector('#notif-n')?.hidden === true || document.querySelector('#notif-n')?.textContent === '');
});

const FOTOS = process.env.FOTOS_NOTIF;
const fatoColeta = (id, texto, tags) => ({ id, pessoa: 'coleta', caminho: 'Projects/assuntos-dos-donos/MEMORY.md', linha: '- 2026-11-01 [' + tags + ']: ' + texto + ' (via coleta)', criadaEm: '2026-11-01T23:45:00Z', estado: 'pendente' });

test('fato da coleta: cartão sem linha crua, Ver mais abre o pop-up, Esc fecha só ele e decidir segue para a próxima', { skip: !CHROME, timeout: 60000 }, async t => {
  const pendentes = [
    fatoColeta('f1', 'Falta regra para quem usa a Transferência de Potencial Construtivo e depois quer construir com potencial adicional no mesmo imóvel.', 'regra · Gmail "Re: 25.0.000170050-5 — dúvidas sobre a complementação" · link https://mail.google.com/mail/u/0/#inbox/1a18'),
    fatoColeta('f2', 'Ana precisa autorizar o acesso à pasta 10.6 Incorporação.', 'pendência · até 2026-11-20 · Gmail "Solicitação de compartilhamento" · link https://mail.google.com/mail/u/0/#inbox/1a19 · não conferido'),
  ];
  const p = await pagina(t, { contexto: 'painel', pendentes, multipessoa: true });
  await p.setViewportSize({ width: 1280, height: 860 });
  await p.click('#notif-botao');
  await p.waitForSelector('.fila-card .fila-titulo');
  const cartao = p.locator('.fila-card').first();
  const texto = await cartao.innerText();
  assert.doesNotMatch(texto, /https:|MEMORY\.md|\[regra|via coleta/);
  assert.match(texto, /Fonte: Gmail: Re: 25/);
  assert.equal(await cartao.locator('a.fila-fonte').getAttribute('href'), 'https://mail.google.com/mail/u/0/#inbox/1a18');
  assert.equal(await p.evaluate(() => document.querySelector('.notif-scroll').scrollWidth <= document.querySelector('.notif-scroll').clientWidth), true);
  if (FOTOS) await p.screenshot({ path: FOTOS + '/1-gaveta.png' });

  assert.equal(await cartao.getByRole('button', { name: /Ver mais/ }).count(), 0);
  await cartao.locator('.fila-itens').click();
  const dlg = p.locator('dialog.fila-det');
  await dlg.waitFor();
  assert.match(await dlg.locator('.fila-det-pos').innerText(), /1 de 2/);
  assert.equal(await dlg.locator('a.fila-fonte').getAttribute('target'), '_blank');
  if (FOTOS) await p.screenshot({ path: FOTOS + '/2-popup.png' });

  await p.keyboard.press('Escape');
  await dlg.waitFor({ state: 'hidden' });
  assert.equal(await p.locator('.notif.aberta').count(), 1);

  await cartao.focus();
  await p.keyboard.press('Enter');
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
  const rotulos = await p.locator('.fila-fatos dt').allInnerTexts();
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
  await p.click('#notif-botao'); await p.waitForSelector('.fila-card .fila-linha');
  multi = true; await p.evaluate(() => window.dispatchEvent(new Event('focus')));
  await p.waitForSelector('.fila-card .fila-titulo');
  multi = false; await p.evaluate(() => window.dispatchEvent(new Event('focus')));
  await p.waitForSelector('.fila-card .fila-linha');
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
  await p.locator('.fila-card footer button[data-acao=aprovar]').click();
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

test('pedido de colaborador no sino: "Ana pediu pelo Financas", sem Abrir conversa, Aceitar decide por POST e a lista atualiza', { skip: !CHROME, timeout: 60000 }, async t => {
  const aprovacoes = [{ id: 'ap1', agente: 'financas', pessoa: 'ana', aprovador: 'gustavo', caminho: 'painel', sessao: 's1', titulo: 'Enviar <i>e-mail</i>?', criado: Date.now(), expira: Date.now() + 3600000 }];
  const decididos = [];
  const p = await pagina(t, { contexto: 'painel', aprovacoes, decididos });
  await p.click('#notif-botao');
  const caixa = p.locator('.notif-aprov');
  await caixa.waitFor();
  assert.equal(await caixa.locator('strong').textContent(), 'Ana pediu pelo Financas: Enviar <i>e-mail</i>?');
  assert.equal(await caixa.locator('a').count(), 0);
  await caixa.locator('.notif-aceitar').click();
  await p.waitForFunction(() => !document.querySelector('.notif-aprov'), null, { timeout: 5000 });
  assert.deepEqual(decididos, [{ id: 'ap1', decisao: 'aceitar' }]);
});

test('pedido de review no sino: Enviar, Aprovar, Pedir mudanças e Descartar, prazo em dias, texto do review como texto e Enviar decide por POST', { skip: !CHROME, timeout: 60000 }, async t => {
  const comentario = '<b>Missing</b> null check.';
  const aprovacoes = [{ id: 'rev1', tipo: 'review', agente: 'financas', caminho: 'rotina', sessao: null, titulo: 'Enviar o review da #530', onde: 'GitHub', detalhes: [['PR', '#530 de ana'], ['Comentários', '1'], ['src/a.ts:12', comentario]], criado: Date.now(), expira: Date.now() + 7 * 864e5 + 60000 }];
  const decididos = [];
  const p = await pagina(t, { contexto: 'painel', aprovacoes, decididos });
  await p.click('#notif-botao');
  const caixa = p.locator('.notif-aprov');
  await caixa.waitFor();
  assert.equal(await caixa.locator('strong').textContent(), 'Enviar o review da #530');
  assert.deepEqual(await caixa.locator('.notif-aprov-botoes button').allTextContents(), ['Enviar', 'Aprovar', 'Pedir mudanças', 'Descartar']);
  assert.match(await caixa.textContent(), /GitHub · expira em 7 dias/);
  assert.deepEqual(await caixa.locator('.pedido-linhas dd').allTextContents(), ['#530 de ana', '1', comentario]);
  assert.equal(await caixa.locator('b').count(), 0, 'texto do review não vira HTML');
  await caixa.locator('.notif-aceitar').click();
  await p.waitForFunction(() => document.querySelector('.notif-retorno')?.textContent === 'Aceito. Envio em até 1 min.');
  assert.deepEqual(decididos, [{ id: 'rev1', decisao: 'aceitar' }]);
});

test('pedido de review no sino: "Ver review" abre o pop-up com o corpo e os comentários como texto; Esc fecha só ele e o foco volta; o rodapé decide pelo cartão', { skip: !CHROME, timeout: 60000 }, async t => {
  const corpo = 'Resumo da review.\n\n<img src=x onerror="window.__xss=1"> duas linhas\nterceira';
  const review = { numero: 530, url: 'https://github.com/acme/app/pull/530', corpo, comentarios: [{ caminho: 'src/a.ts', linha: 12, texto: '<b>Missing</b> null check.\nSegunda linha.' }, { caminho: 'src/b.ts', linha: null, texto: 'Sem linha.' }] };
  const aprovacoes = [{ id: 'rev1', tipo: 'review', agente: 'financas', caminho: 'rotina', sessao: null, titulo: 'Enviar o review da #530', onde: 'GitHub', detalhes: [['PR', '#530 de ana']], criado: Date.now(), expira: Date.now() + 7 * 864e5, texto: 'aviso', review }];
  const decididos = [];
  const p = await pagina(t, { contexto: 'painel', aprovacoes, decididos });
  await p.click('#notif-botao');
  const caixa = p.locator('.notif-aprov');
  await caixa.waitFor();
  assert.deepEqual(await caixa.locator('.notif-aprov-botoes button').allTextContents(), ['Enviar', 'Aprovar', 'Pedir mudanças', 'Descartar'], 'Ver review fica fora dos botões de decisão');
  const ver = caixa.getByRole('button', { name: 'Ver review' });
  await ver.click();
  const d = p.locator('dialog.rev-pop[open]');
  await d.waitFor();
  assert.equal(await d.locator('h2').textContent(), 'Review da #530');
  assert.equal(await d.getByRole('link', { name: 'Abrir a PR no GitHub' }).getAttribute('href'), review.url);
  assert.equal(await d.locator('.rev-pop-corpo').textContent(), corpo);
  assert.equal(await d.locator('.rev-pop-corpo').evaluate(n => getComputedStyle(n).whiteSpace), 'pre-wrap');
  assert.deepEqual(await d.locator('.rev-pop-com code').allTextContents(), ['src/a.ts:12', 'src/b.ts']);
  assert.deepEqual(await d.locator('.rev-pop-com p').allTextContents(), ['<b>Missing</b> null check.\nSegunda linha.', 'Sem linha.']);
  assert.equal(await d.locator('img, b').count(), 0, 'texto da review não vira HTML');
  assert.equal(await p.evaluate(() => window.__xss), undefined);
  assert.deepEqual(await d.locator('footer button').allTextContents(), ['Enviar', 'Aprovar', 'Pedir mudanças', 'Descartar']);
  assert.ok(await p.evaluate(() => document.querySelector('dialog.rev-pop').contains(document.activeElement)), 'o foco entra no pop-up');
  await p.keyboard.press('Escape');
  await p.waitForFunction(() => !document.querySelector('dialog.rev-pop[open]'));
  assert.ok(await p.locator('.notif.aberta').isVisible(), 'a gaveta segue aberta');
  assert.equal(await p.evaluate(() => document.activeElement?.textContent), 'Ver review');
  // Aprovar no rodapé: fecha o pop-up e decide como o botão do cartão
  await ver.click(); await d.waitFor();
  await d.getByRole('button', { name: 'Aprovar', exact: true }).click();
  await p.waitForFunction(() => document.querySelector('.notif-retorno')?.textContent === 'Aceito. Aprovo a PR em até 1 min.');
  assert.equal(await p.locator('dialog.rev-pop[open]').count(), 0);
  assert.deepEqual(decididos, [{ id: 'rev1', decisao: 'aceitar', evento: 'APPROVE' }]);
});

test('pedido de review antigo, sem o corpo guardado: o pop-up mostra o texto do aviso; pedido comum não tem "Ver review"', { skip: !CHROME, timeout: 60000 }, async t => {
  const texto = 'PR #529 de ana: 1 comentário\nResumo: <i>ok</i>';
  const aprovacoes = [
    { id: 'rev0', tipo: 'review', agente: 'financas', caminho: 'rotina', sessao: null, titulo: 'Enviar o review da #529', onde: 'GitHub', detalhes: [], criado: Date.now(), expira: Date.now() + 864e5, texto, review: { numero: 529, url: 'javascript:alert(1)', corpo: null, comentarios: [] } },
    { id: 'ap1', agente: 'financas', caminho: 'rotina', titulo: 'Pagar?', criado: Date.now(), expira: Date.now() + 3600000 },
  ];
  const p = await pagina(t, { contexto: 'painel', aprovacoes, decididos: [] });
  await p.click('#notif-botao');
  await p.locator('.notif-aprov').first().waitFor();
  assert.equal(await p.getByRole('button', { name: 'Ver review' }).count(), 1);
  await p.getByRole('button', { name: 'Ver review' }).click();
  const d = p.locator('dialog.rev-pop[open]');
  await d.waitFor();
  assert.equal(await d.locator('h2').textContent(), 'Review da #529');
  assert.equal(await d.locator('.rev-pop-corpo').textContent(), texto);
  assert.equal(await d.locator('i').count(), 0);
  assert.equal(await d.locator('a').count(), 0, 'url que não é https não vira link');
});

test('pedido de review no sino: Aprovar e Pedir mudanças decidem aceitar com o evento; Descartar e pedido comum não mandam evento', { skip: !CHROME, timeout: 60000 }, async t => {
  for (const [rotulo, evento, aviso] of [['Aprovar', 'APPROVE', 'Aceito. Aprovo a PR em até 1 min.'], ['Pedir mudanças', 'REQUEST_CHANGES', 'Aceito. Peço as mudanças em até 1 min.']]) {
    const aprovacoes = [{ id: 'rev1', tipo: 'review', agente: 'financas', caminho: 'rotina', sessao: null, titulo: 'Enviar o review da #530', onde: 'GitHub', detalhes: [['PR', '#530 de ana']], criado: Date.now(), expira: Date.now() + 7 * 864e5 }];
    const decididos = [];
    const p = await pagina(t, { contexto: 'painel', aprovacoes, decididos });
    await p.click('#notif-botao');
    const caixa = p.locator('.notif-aprov');
    await caixa.waitFor();
    await caixa.getByRole('button', { name: rotulo, exact: true }).click();
    await p.waitForFunction((x) => document.querySelector('.notif-retorno')?.textContent === x, aviso);
    assert.deepEqual(decididos, [{ id: 'rev1', decisao: 'aceitar', evento }]);
  }
  // Descartar não leva evento
  const aprovacoes = [{ id: 'rev2', tipo: 'review', agente: 'financas', caminho: 'rotina', sessao: null, titulo: 'Enviar o review da #531', onde: 'GitHub', detalhes: [], criado: Date.now(), expira: Date.now() + 7 * 864e5 }];
  const decididos = [];
  const p = await pagina(t, { contexto: 'painel', aprovacoes, decididos });
  await p.click('#notif-botao');
  await p.locator('.notif-recusar', { hasText: 'Descartar' }).click();
  await p.waitForFunction(() => document.querySelector('.notif-retorno')?.textContent === 'Recusado.');
  assert.deepEqual(decididos, [{ id: 'rev2', decisao: 'recusar' }]);
  // pedido comum: sem Aprovar nem Pedir mudanças
  const comum = [{ id: 'ap1', agente: 'financas', caminho: 'rotina', titulo: 'Pagar?', criado: Date.now(), expira: Date.now() + 3600000 }];
  const p2 = await pagina(t, { contexto: 'painel', aprovacoes: comum, decididos: [] });
  await p2.click('#notif-botao');
  await p2.locator('.notif-aprov').waitFor();
  assert.deepEqual(await p2.locator('.notif-aprov-botoes button').allTextContents(), ['Aceitar', 'Recusar']);
});

test('Prospecção no sino: texto e nicho viram aviso sem botões com link para o chat do agente; envio segue com Aprovar e Recusar; decidido some na releitura', { skip: !CHROME, timeout: 60000 }, async t => {
  const prospeccao = [
    { id: 1, agente: 'vendas', nomeDoAgente: 'Vendas', tipo: 'texto', criada: new Date().toISOString(), texto: { chave: 'abertura', atual: 'Oi', nova: '<b>Oi</b>' }, aviso: 'Vendas propôs um texto: abertura', link: '/conversa?agente=vendas' },
    { id: 2, agente: 'vendas', nomeDoAgente: 'Vendas', tipo: 'nicho', criada: new Date().toISOString(), nicho: { nome: 'Pet shop' }, aviso: 'Vendas propôs um nicho: <img src=x onerror=alert(1)>', link: '/conversa?agente=vendas' },
    { id: 3, agente: 'vendas', nomeDoAgente: 'Vendas', tipo: 'envio', criada: new Date().toISOString(), envio: { tipo: 'abertura', texto: 'Oi, tudo bem?', comImagem: false, lead: 9, nomeExibicao: 'Loja' } },
  ];
  const decididos = [];
  const p = await pagina(t, { prospeccao, decididos });
  await p.setViewportSize({ width: 1440, height: 900 });
  // 3 da Prospecção + o aviso de rotina do servidor falso.
  await p.waitForFunction(() => document.querySelector('#notif-n')?.textContent === '4');
  assert.match(await p.locator('#notif-botao').getAttribute('aria-label'), /1 aprovação de Prospecção e 2 propostas de Prospecção/);
  await p.click('#notif-botao');
  const avisos = p.locator('.notif-proposta');
  await avisos.first().waitFor();
  assert.deepEqual(await avisos.locator('span').allTextContents(), ['Vendas propôs um texto: abertura', 'Vendas propôs um nicho: <img src=x onerror=alert(1)>']);
  assert.equal(await p.locator('.notif-proposta img').count(), 0, 'o aviso entra como texto');
  assert.equal(await avisos.locator('button').count(), 0, 'sem Aprovar nem Recusar no aviso');
  assert.deepEqual(await avisos.getByRole('link', { name: 'Decidir no chat' }).evaluateAll(as => as.map(a => a.getAttribute('href'))), ['/conversa?agente=vendas', '/conversa?agente=vendas']);
  assert.equal(await p.getByText('mudança de texto').count(), 0);
  if (FOTOS) await p.screenshot({ path: FOTOS + '/sino-proposta.png' });
  // O envio continua decidido no sino.
  await p.locator('.notif-envios summary').click();
  const envio = p.locator('.notif-envios .notif-prosp');
  assert.ok(await envio.getByRole('button', { name: 'Aprovar' }).isVisible());
  assert.ok(await envio.getByRole('button', { name: 'Recusar' }).isVisible());
  // Decidido no chat (outra aba): some na releitura seguinte, e o número cai.
  prospeccao.splice(0, 2);
  await p.evaluate(() => window.dispatchEvent(new Event('focus')));
  await p.waitForFunction(() => document.querySelectorAll('.notif-proposta').length === 0);
  assert.deepEqual(decididos, []);
});
