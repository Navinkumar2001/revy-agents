// Os cabeçalhos que valem para o painel inteiro: quem pode segurar a janela dele, quem pode carregar o que ele serve e quando o navegador deve exigir https.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { criarServidor } from './server.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';
import { arquivoPessoas } from '../../ops/comum/caminhos.mjs';
import { encontrarChrome } from '../../ops/arquivos/arquivos.mjs';

const CHROME = encontrarChrome();
const HSTS = 'max-age=15552000';

async function subir(t) {
  const raiz = await mkdtemp(join(tmpdir(), 'cabecalhos-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
  await writeFile(join(raiz, 'MEMORY.md'), '# Memória\n\n- um fato\n');
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true } })); definirSenha(raiz, 'ana', 'senha-da-ana-123');
  const s = criarServidor({ raiz, senha: 'x', env: { PAINEL_DOMINIO: 'painel.exemplo.com' }, sincronizar: () => ({ status: 'ok' }), pausaSync: 0, buscar: async () => ({ json: async () => ({}) }) });
  await new Promise((r) => s.listen(0, '127.0.0.1', r)); t.after(() => { s.closeAllConnections(); return new Promise((r) => s.close(r)); });
  const url = `http://127.0.0.1:${s.address().port}`;
  const e = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'ana', senha: 'senha-da-ana-123' }) });
  const cookie = e.headers.get('set-cookie').split(';')[0];
  return { url, cookie, ler: (rota, headers = {}) => fetch(url + rota, { headers: { cookie, ...headers }, redirect: 'manual' }) };
}

test('toda resposta fecha a janela e os arquivos do painel para outros sites', async (t) => {
  const { url, ler } = await subir(t);
  for (const r of [await fetch(url + '/entrar'), await ler('/'), await ler('/conversa'), await ler('/api/perfil'), await ler('/casca.css'), await ler('/nao-existe'), await fetch(url + '/api/perfil')]) {
    assert.equal(r.headers.get('cross-origin-opener-policy'), 'same-origin-allow-popups', r.url);
    assert.equal(r.headers.get('cross-origin-resource-policy'), 'same-origin', r.url);
  }
  // A norma manda recusar numa aba a resposta com `sandbox` e COOP juntos.
  const solto = await ler('/api/empresa?caminho=MEMORY.md');
  assert.equal(solto.status, 200); assert.match(solto.headers.get('content-security-policy'), /sandbox/);
  assert.equal(solto.headers.get('cross-origin-opener-policy'), null);
  assert.equal(solto.headers.get('cross-origin-resource-policy'), 'same-origin');
});

test('HSTS de 180 dias, sem os subdomínios, só para quem chegou por https', async (t) => {
  const { ler } = await subir(t);
  const hsts = async (headers) => (await ler('/entrar', headers)).headers.get('strict-transport-security');
  assert.equal(await hsts({}), null, 'na máquina, por http');
  assert.equal(await hsts({ 'cf-connecting-ip': '203.0.113.9' }), HSTS, 'pelo túnel');
  assert.equal(await hsts({ 'cf-connecting-ip': '203.0.113.9', 'x-forwarded-proto': 'https' }), HSTS, 'pelo Caddy');
  assert.equal(await hsts({ 'cf-connecting-ip': '203.0.113.9', 'x-forwarded-proto': 'http' }), null, 'túnel aberto por http');
  // Quem manda é o painel: com a linha também no Caddy sairiam dois prazos.
  assert.doesNotMatch(readFileSync(new URL('../../ops/docker/Caddyfile', import.meta.url), 'utf8'), /Strict-Transport-Security/i);
});

test('no navegador: a aba do login de fora continua ao alcance do painel e o arquivo com sandbox abre', { skip: !CHROME, timeout: 60000 }, async (t) => {
  const { url, cookie } = await subir(t);
  const fora = createServer((_, r) => { r.setHeader('Content-Type', 'text/html'); r.end('<title>login de fora</title>'); });
  await new Promise((r) => fora.listen(0, '127.0.0.1', r)); t.after(() => { fora.closeAllConnections(); return new Promise((r) => fora.close(r)); });
  const login = `http://localhost:${fora.address().port}/`;
  const navegador = await chromium.launch({ executablePath: CHROME, headless: true }); t.after(() => navegador.close());
  const ctx = await navegador.newContext(), [name, value] = cookie.split('='); await ctx.addCookies([{ name, value, url }]);
  const p = await ctx.newPage(); await p.goto(url + '/mapa');
  // Como o "Conectar": a aba abre vazia, perde o caminho de volta e vai para o login de outro site.
  const [aba] = await Promise.all([ctx.waitForEvent('page'), p.evaluate((l) => { window.aba = window.open('', '_blank'); window.aba.opener = null; window.aba.location = l; }, login)]);
  await aba.waitForURL(login); assert.equal(await aba.title(), 'login de fora');
  assert.equal(await p.evaluate(() => window.aba.closed), false);
  const [arquivo] = await Promise.all([ctx.waitForEvent('page'), p.evaluate(() => { window.open('/api/empresa?caminho=MEMORY.md', '_blank', 'noopener'); })]);
  await arquivo.waitForLoadState();
  assert.match(await arquivo.locator('body').innerText(), /um fato/);
});
