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

async function pagina(t, { pendentes = [], contexto = 'editor' } = {}) {
  const servidor = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://local'), caminho = url.pathname;
    if (caminho === '/') {
      res.setHeader('content-type', 'text/html; charset=utf-8');
      const painel = url.searchParams.has('painel') ? '<link rel="stylesheet" href="/painel.css">' : '';
      const classe = url.searchParams.has('painel') ? '' : ' class="editor-page"';
      return res.end(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/casca.css">${painel}<link rel="stylesheet" href="/fila.css"><link rel="stylesheet" href="/notificacoes.css"></head><body${classe}><button id="notif-botao" class="notif-sino vidro" type="button"><span id="notif-n"></span>Notificações</button><script type="module" src="/notificacoes.js"></script></body></html>`);
    }
    if (caminho === '/api/agente') return json(res, { csrf: 'teste' });
    if (caminho === '/api/fila') return json(res, { pendentes });
    if (caminho === '/api/avisos') return json(res, { avisos: [{ id: 'a1', tipo: 'rotina', titulo: 'Resumo das horas', texto: '42 horas', quando: Date.now() }], novos: 1 });
    if (caminho === '/api/aprovacoes/pendentes') return json(res, { aprovacoes: [] });
    if (caminho === '/api/fila/colheita') return json(res, { texto: Array.from({ length: 35 }, (_, i) => `${i + 1}. Item longo da colheita semanal`).join('\n') });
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
  t.after(async () => { await navegador.close(); await new Promise(ok => servidor.close(ok)); });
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

test('cartão pendente mantém leitura vertical e largura útil no painel estreito', { skip: !CHROME }, async t => {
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

test('gaveta usa um único scroller e ocupa a área útil em desktop e celular', { skip: !CHROME }, async t => {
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

test('Tab sai do botão fechar e alcança a colheita quando não há propostas', { skip: !CHROME }, async t => {
  const p = await pagina(t);
  await p.click('#notif-botao');
  await p.waitForFunction(() => document.activeElement?.classList.contains('notif-x'));
  assert.equal(await p.evaluate(() => document.activeElement?.className), 'notif-x');
  await p.keyboard.press('Tab');
  // Com push possível e sem permissão, o botão de ativar avisos vem antes da colheita.
  while (await p.evaluate(() => document.activeElement?.closest('.notif-push') !== null)) await p.keyboard.press('Tab');
  assert.equal(await p.evaluate(() => document.activeElement?.tagName), 'SUMMARY');
});

test('a gaveta se chama Notificações: a fila deixou de ser o assunto do sino', { skip: !CHROME }, async t => {
  const p = await pagina(t, { pendentes: [] });
  await p.click('#notif-botao');
  assert.equal(await p.locator('#notif-titulo').textContent(), 'Notificações');
});

test('o sino conta e mostra o aviso de rotina; abrir a gaveta zera o contador', { skip: !CHROME }, async t => {
  const p = await pagina(t, { pendentes: [] });
  await p.waitForFunction(() => document.querySelector('#notif-n')?.textContent === '1');
  await p.click('#notif-botao');
  await p.waitForSelector('.notif-aviso');
  assert.match(await p.locator('.notif-aviso').first().textContent(), /Resumo das horas.*Rotina/);
  await p.waitForFunction(() => document.querySelector('#notif-n')?.hidden === true || document.querySelector('#notif-n')?.textContent === '');
});
