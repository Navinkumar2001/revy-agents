import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { chromium } from 'playwright';
import { encontrarChrome } from '../../ops/arquivos/arquivos.mjs';

const CHROME = encontrarChrome();
const SITE = join(import.meta.dirname, '../publico');
const TIPOS = { '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript', '.svg': 'image/svg+xml' };

test('o foco do teclado fica no mesmo controle depois de escolher', { skip: !CHROME }, async t => {
  const servidor = createServer(async (req, res) => {
    const caminho = new URL(req.url, 'http://local').pathname;
    if (caminho === '/') {
      res.setHeader('content-type', 'text/html; charset=utf-8');
      return res.end(`<!doctype html><body><div id="f"></div><script type="module">
import { montarFormulario } from '/agente-form.mjs';
montarFormulario({ raiz: document.getElementById('f'), inicial: null, opcoes: { personagens: ['ideias', 'agenda'], contas: [{ id: 'c1', toolkit: 'gmail' }] } });
</script></body>`);
    }
    const relativo = normalize(caminho.slice(1));
    if (relativo.startsWith('..')) { res.statusCode = 404; return res.end(); }
    try { const b = await readFile(join(SITE, relativo)); res.setHeader('content-type', TIPOS[extname(relativo)] ?? 'application/octet-stream'); res.end(b); } catch { res.statusCode = 404; res.end(); }
  });
  await new Promise(ok => servidor.listen(0, '127.0.0.1', ok));
  const navegador = await chromium.launch({ executablePath: CHROME, headless: true });
  t.after(async () => { await navegador.close(); await new Promise(ok => servidor.close(ok)); });
  const p = await navegador.newPage();
  await p.goto(`http://127.0.0.1:${servidor.address().port}/`);
  await p.focus('[data-p="agenda"]');
  await p.keyboard.press('Space');
  assert.equal(await p.locator('[data-p="agenda"]').getAttribute('aria-checked'), 'true');
  assert.equal(await p.evaluate(() => document.activeElement.dataset.p), 'agenda');
  assert.equal(await p.locator('[data-m]').count(), 0);
  await p.focus('[data-c="c1"]');
  await p.keyboard.press('Enter');
  assert.equal(await p.evaluate(() => document.activeElement.dataset.c), 'c1');
});

test('formulário da Revy tem o bloco de contas', { skip: !CHROME }, async t => {
  const servidor = createServer(async (req, res) => {
    const caminho = new URL(req.url, 'http://local').pathname;
    if (caminho === '/') {
      res.setHeader('content-type', 'text/html; charset=utf-8');
      return res.end(`<!doctype html><body><div id="f"></div><script type="module">
import { montarFormulario } from '/agente-form.mjs';
window.f = montarFormulario({ raiz: document.getElementById('f'), inicial: { id: 'revy', nome: 'Revy', faz: '', instrucoes: '', personagem: 'revy', contas: ['c1'] }, opcoes: { personagens: ['revy'], contas: [{ id: 'c1', toolkit: 'gmail' }, { id: 'c2', toolkit: 'notion' }] } });
</script></body>`);
    }
    const relativo = normalize(caminho.slice(1));
    if (relativo.startsWith('..')) { res.statusCode = 404; return res.end(); }
    try { const b = await readFile(join(SITE, relativo)); res.setHeader('content-type', TIPOS[extname(relativo)] ?? 'application/octet-stream'); res.end(b); } catch { res.statusCode = 404; res.end(); }
  });
  await new Promise(ok => servidor.listen(0, '127.0.0.1', ok));
  const navegador = await chromium.launch({ executablePath: CHROME, headless: true });
  t.after(async () => { await navegador.close(); await new Promise(ok => servidor.close(ok)); });
  const p = await navegador.newPage();
  await p.goto(`http://127.0.0.1:${servidor.address().port}/`);
  assert.equal(await p.locator('[data-af="contas"] [data-c]').count(), 2);
  assert.equal(await p.locator('[data-c="c1"]').getAttribute('aria-checked'), 'true');
  await p.click('[data-c="c2"]');
  assert.deepEqual(await p.evaluate(() => window.f.estado().contas), ['c1', 'c2']);
});
