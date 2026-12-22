// A faixa "banco fora do ar" no servidor de verdade: aparece em toda página quando o banco cai, some quando volta, e não
// existe numa instalação sem banco. FOTOS=<pasta> guarda os prints.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { encontrarChrome } from '../../ops/arquivos/arquivos.mjs';
import { arquivoPessoas } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';
import { criarServidor } from './server.mjs';

const CHROME = encontrarChrome(), sem = CHROME ? {} : { skip: 'sem Chrome' };
let navegador;
test.after(async () => { await navegador?.close(); });

async function subir(t, { banco, dono = true } = {}) {
  const raiz = await mkdtemp(join(tmpdir(), 'aviso-banco-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true, nome: 'Ana' } }));
  definirSenha(raiz, 'ana', 'senha-de-teste-123');
  const s = criarServidor({ raiz, senha: 'x', env: { BRAIN_SUPERVISOR: 'docker' }, sincronizar: () => ({ status: 'ok' }), pausaSync: 0, ...(banco && { banco }) });
  await new Promise(r => s.listen(0, '127.0.0.1', r)); t.after(async () => { s.closeAllConnections(); await new Promise(r => s.close(r)); });
  const url = `http://127.0.0.1:${s.address().port}`;
  const entrada = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'ana', senha: 'senha-de-teste-123' }) });
  if (!dono) await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { nome: 'Ana' } }));
  return { url, cookie: entrada.headers.get('set-cookie').split(';')[0] };
}
const caido = { consultar: async () => { throw Object.assign(new Error('Banco fora do ar. Avise o dono.'), { status: 503 }); } };

test('GET /api/banco: fora, ok e sem banco; o comando só para o dono; o /saude segue 200 sem esperar o banco', async (t) => {
  const ler = async ({ url, cookie }, rota = '/api/banco') => { const r = await fetch(url + rota, { headers: { cookie }, redirect: 'manual' }); return { status: r.status, corpo: r.status === 200 ? await r.json() : null }; };
  const fora = await subir(t, { banco: caido });
  assert.deepEqual((await ler(fora)).corpo, { banco: 'fora', comando: 'docker compose up -d' });
  assert.equal((await ler(fora, '/saude')).status, 200);
  assert.notEqual((await ler({ ...fora, cookie: '' })).status, 200);
  assert.deepEqual((await ler(await subir(t, { banco: caido, dono: false }))).corpo, { banco: 'fora' });
  assert.deepEqual((await ler(await subir(t, { banco: { consultar: async () => ({ rows: [] }) } }))).corpo, { banco: 'ok' });
  assert.deepEqual((await ler(await subir(t))).corpo, { banco: 'sem' });
});

for (const [largura, altura, tema] of [[1440, 900, 'light'], [390, 844, 'light'], [1440, 900, 'dark']]) test(`a faixa aparece com o banco fora e some quando ele volta (${largura} px, ${tema})`, sem, async (t) => {
  let vivo = false;
  const { url, cookie } = await subir(t, { banco: { consultar: async (...a) => { if (!vivo) return caido.consultar(...a); return { rows: [], rowCount: 0 }; } } });
  navegador ??= await chromium.launch({ executablePath: CHROME, headless: true });
  const ctx = await navegador.newContext({ viewport: { width: largura, height: altura }, reducedMotion: 'reduce' }); t.after(() => ctx.close());
  const [nome, valor] = cookie.split('='); await ctx.addCookies([{ name: nome, value: valor, url }]);
  await ctx.addInitScript((v) => { try { localStorage.setItem('revy-tema', v); } catch {} }, tema);
  const p = await ctx.newPage(), erros = []; p.on('pageerror', e => erros.push(e.message));
  for (const pagina of ['/conversa', '/configuracoes']) {
    vivo = false;
    await p.goto(url + pagina); const faixa = p.locator('#aviso-banco'); await faixa.waitFor();
    assert.match(await faixa.textContent(), /fora do ar.*docker compose up -d/s);
    const c = await faixa.boundingBox();
    assert.ok(c.x >= 0 && c.x + c.width <= largura && c.y >= 0, JSON.stringify(c));
    if (process.env.FOTOS) await p.screenshot({ path: join(process.env.FOTOS, `banco${pagina.replace('/', '-')}-${largura}-${tema}.png`) });
    vivo = true;
    await faixa.waitFor({ state: 'detached', timeout: 15_000 });
  }
  assert.deepEqual(erros, []);
});
