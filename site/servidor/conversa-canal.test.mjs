import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { chromium } from 'playwright';
import { encontrarChrome } from '../../ops/arquivos/arquivos.mjs';

const CHROME = encontrarChrome();
const SITE = join(import.meta.dirname, '../publico');
const COMUM = join(import.meta.dirname, '../../ops/comum');
const TIPOS = { '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript', '.svg': 'image/svg+xml', '.html': 'text/html; charset=utf-8' };

const conversas = [
  { id: '11111111-1111-4111-8111-111111111111', titulo: 'Pedido pelo zap', quando: '2026-10-20T10:00:00Z', canal: 'whatsapp', mensagens: [{ role: 'user', texto: 'Oi pelo zap' }, { role: 'assistant', texto: 'Olá' }] },
  { id: '22222222-2222-4222-8222-222222222222', titulo: 'Pedido pelo Telegram', quando: '2026-10-20T09:00:00Z', canal: 'telegram', mensagens: [{ role: 'user', texto: 'Oi pelo Telegram' }, { role: 'assistant', texto: 'Olá' }] },
];

function json(res, corpo) { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(corpo)); }

async function pagina(t) {
  const servidor = createServer(async (req, res) => {
    const caminho = new URL(req.url, 'http://local').pathname;
    if (caminho === '/api/agente') return json(res, { csrf: 'teste', agente: { disponivel: true, dono: 'ana' }, exemplos: [], modelos: [] });
    if (caminho === '/api/skills/lista') return json(res, { skills: [] });
    if (caminho === '/api/projetos') return json(res, { projetos: [] });
    if (caminho === '/api/conversas') return json(res, { conversas });
    if (caminho === '/api/agente/andamento') return json(res, { andamento: [] });
    if (caminho === '/api/aprovacoes') return json(res, { aprovacoes: [] });
    if (caminho.startsWith('/api/')) return json(res, {});
    const rel = caminho === '/' ? 'conversa.html' : normalize(caminho.slice(1));
    if (rel.startsWith('..')) { res.statusCode = 404; return res.end(); }
    // A página com a barra lateral encaixada, como o servidor faz (pagina() em server.mjs): as conversas moram nela.
    if (rel === 'conversa.html') { res.setHeader('content-type', TIPOS['.html']); return res.end((await readFile(join(SITE, rel), 'utf8')).replace('<!--trilho-->', await readFile(join(SITE, 'trilho.html'), 'utf8'))); }
    for (const base of [SITE, COMUM]) {
      try { const bytes = await readFile(join(base, rel)); res.setHeader('content-type', TIPOS[extname(rel)] ?? 'application/octet-stream'); return res.end(bytes); } catch { /* tenta o próximo */ }
    }
    res.statusCode = 404; res.end();
  });
  await new Promise(ok => servidor.listen(0, '127.0.0.1', ok));
  const navegador = await chromium.launch({ executablePath: CHROME, headless: true });
  t.after(async () => { await navegador.close(); await new Promise(ok => servidor.close(ok)); });
  const p = await navegador.newPage();
  await p.emulateMedia({ reducedMotion: 'reduce' });
  await p.goto(`http://127.0.0.1:${servidor.address().port}/`);
  await p.waitForSelector('.hist-abrir');
  return p;
}

// No celular a barra lateral (com as conversas) é uma gaveta: abre pelo botão do topo e fecha sozinha ao escolher a conversa.
async function abrir(p, titulo) {
  const item = p.locator('.hist-abrir', { hasText: titulo });
  if (!await item.isVisible() || await item.evaluate(n => n.getBoundingClientRect().right <= 0)) await p.click('#sb-abrir');
  await item.click();
}
const semRolagem = p => p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

test('conversa do WhatsApp abre só para leitura, com o rótulo do WhatsApp; a do Telegram segue igual', { skip: !CHROME }, async t => {
  const p = await pagina(t);
  for (const largura of [1440, 390]) {
    await p.setViewportSize({ width: largura, height: 800 });
    await abrir(p, 'Pedido pelo zap');
    await p.waitForSelector('#canal-zap:not([hidden])');
    assert.equal(await p.locator('#canal-zap').getAttribute('aria-label'), 'Conversa do WhatsApp, só leitura');
    assert.equal(await p.locator('#canal-zap').getAttribute('title'), 'WhatsApp');
    assert.match(await p.locator('#pedido').getAttribute('placeholder'), /Responda pelo WhatsApp/);
    assert.match(await p.locator('.hist-abrir', { hasText: 'Pedido pelo zap' }).getAttribute('aria-label'), /^Pedido pelo zap, WhatsApp, /);
    assert.equal(await p.locator('.hist-abrir', { hasText: 'Pedido pelo zap' }).locator('.icone-zap path').count(), 2);
    assert.ok(await semRolagem(p), `rolagem horizontal a ${largura}px`);

    await abrir(p, 'Pedido pelo Telegram');
    assert.equal(await p.locator('#canal-zap').getAttribute('aria-label'), 'Conversa do Telegram, só leitura');
    assert.equal(await p.locator('#canal-zap').getAttribute('title'), 'Telegram');
    assert.match(await p.locator('#pedido').getAttribute('placeholder'), /Conversa do Telegram: aqui é só leitura. Responda pelo Telegram./);
    assert.ok(await semRolagem(p), `rolagem horizontal a ${largura}px`);
  }
});
