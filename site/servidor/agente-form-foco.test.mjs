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
montarFormulario({ raiz: document.getElementById('f'), inicial: null, opcoes: { personagens: ['ideias', 'agenda'], contas: [{ id: 'c1', toolkit: 'gmail' }], modelos: [{ id: 'openclaw', disponivel: true }, { id: 'claude', disponivel: true }] } });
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
  await p.focus('[data-m="claude"]');
  await p.keyboard.press('Space');
  assert.equal(await p.locator('[data-m="claude"]').getAttribute('aria-checked'), 'true');
  assert.equal(await p.evaluate(() => document.activeElement.dataset.m), 'claude');
  await p.focus('[data-c="c1"]');
  await p.keyboard.press('Enter');
  assert.equal(await p.evaluate(() => document.activeElement.dataset.c), 'c1');
});
