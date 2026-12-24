// Meu perfil no navegador: quem fica com a pessoa (grava por pessoa e pinta a barra), a foto enquadrada (arrastar,
// aproximar, teclado; sobe 512x512), a semana só de quem está na sessão e o que os agentes sabem (só o dono).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { criarServidor } from './server.mjs';
import { arquivoAgentes, arquivoPessoas } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';
import { encontrarChrome } from '../../ops/arquivos/arquivos.mjs';
import { PERSONAGENS } from '../../ops/agente/agentes.mjs';

const CHROME = encontrarChrome();
const sem = { skip: !CHROME, timeout: 60000 };
let navegador;
test.after(async () => { await navegador?.close(); });

async function abrir(t, { dono = true, largura = 1440, altura = 900 } = {}) {
  const raiz = await mkdtemp(join(tmpdir(), 'perfil-pessoa-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
  await writeFile(join(raiz, 'USER.md'), '# Ana\n\n- Gosta de resposta curta.\n');
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true } }));
  await writeFile(arquivoAgentes(raiz), JSON.stringify({ agentes: { financas: { nome: 'Finanças', personagem: 'financas', faz: 'Cuida do dinheiro.', instrucoes: 'Só leia.', modelo: 'openclaw', contas: [], criadoEm: '2026-12-01T00:00:00.000Z' } } }));
  definirSenha(raiz, 'ana', 'senha-da-ana-123');
  const pedidas = [];
  const conversas = { listar: async () => [], ultima: async () => null, semana: async (pessoa) => { pedidas.push(pessoa); return [{ agente: 'financas', conversas: 3, ultima: 'Notas de dezembro' }, { agente: 'apagado', conversas: 1, ultima: 'x' }]; } };
  const s = criarServidor({ raiz, senha: 'x', agora: () => Date.now(), sincronizar: () => ({ status: 'ok' }), pausaSync: 0, env: {}, conversas });
  await new Promise(r => s.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${s.address().port}`;
  navegador ??= await chromium.launch({ executablePath: CHROME, headless: true });
  const ctx = await navegador.newContext({ viewport: { width: largura, height: altura }, reducedMotion: 'reduce' });
  t.after(async () => { await ctx.close(); s.closeAllConnections(); await new Promise(r => s.close(r)); });
  const entrada = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'ana', senha: 'senha-da-ana-123' }) });
  const [nome, valor] = entrada.headers.get('set-cookie').split(';')[0].split('=');
  if (!dono) await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: {} }));
  await ctx.addCookies([{ name: nome, value: valor, url }]);
  const p = await ctx.newPage(); await p.goto(url + '/perfil');
  await p.waitForSelector('#rostos button');
  return { p, raiz, pedidas };
}

test('quem fica com você: escolher grava por pessoa, muda a cor da cena e da barra, e volta ao recarregar', sem, async t => {
  const { p, raiz } = await abrir(t);
  assert.equal(await p.locator('#rostos button').count(), PERSONAGENS.length);
  const gravou = p.waitForResponse(r => r.url().endsWith('/api/perfil/preferencias'));
  await p.click('#rostos [data-personagem=agenda]');
  assert.equal((await gravou).status(), 200);
  assert.equal(await p.locator('#cena').getAttribute('class'), 'cena tom-agenda');
  await p.waitForSelector('#eu-botao .eu-av.tom-agenda');
  assert.match(await readFile(join(raiz, 'config', 'perfis', 'ana.json'), 'utf8'), /"companheiro":\s*"agenda"/);
  await p.reload();
  await p.waitForSelector('#rostos [data-personagem=agenda][aria-pressed=true]');
});

test('a foto abre o enquadrar centralizada; arrastar, aproximar e teclado mudam o recorte; sobe um quadrado de 512', sem, async t => {
  const { p } = await abrir(t);
  const png = await p.evaluate(() => { const c = document.createElement('canvas'); c.width = 900; c.height = 600; const x = c.getContext('2d'); x.fillStyle = '#246'; x.fillRect(0, 0, 900, 600); return c.toDataURL().split(',')[1]; });
  const escolher = () => p.setInputFiles('#p-foto', { name: 'f.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  const recorte = () => p.locator('#enq-palco').evaluate(e => e.dataset.recorte.split(' ').map(Number));
  let envios = 0; p.on('request', r => { if (r.url().endsWith('/api/perfil/foto') && r.method() === 'POST') envios++; });
  await escolher();
  await p.waitForSelector('#enquadrar[open]');
  assert.deepEqual(await recorte(), [1, 450, 300]);
  await p.locator('#enq-zoom').fill('2');
  const c = await p.locator('#enq-palco').boundingBox();
  await p.mouse.move(c.x + c.width / 2, c.y + c.height / 2); await p.mouse.down(); await p.mouse.move(c.x + c.width / 2 - 64, c.y + c.height / 2, { steps: 4 }); await p.mouse.up();
  const [zoom, cx] = await recorte();
  assert.equal(zoom, 2); assert.ok(cx > 450, `arrastar para a esquerda anda o recorte para a direita (${cx})`);
  await p.locator('#enq-palco').focus(); await p.keyboard.press('ArrowRight'); await p.keyboard.press('+');
  const [depois, cx2] = await recorte();
  assert.ok(depois > 2 && cx2 < cx);
  await p.keyboard.press('Escape');
  await p.waitForSelector('#enquadrar:not([open])', { state: 'attached' });
  assert.equal(envios, 0, 'desistir não envia');
  await escolher();
  await p.click('#enq-salvar');
  await p.waitForSelector('#foto-av img');
  assert.deepEqual(await p.locator('#foto-av img').evaluate(async i => { await i.decode(); return [i.naturalWidth, i.naturalHeight]; }), [512, 512]);
  // "Ajustar" reenquadra a foto de agora.
  await p.click('#ajustar-foto');
  await p.waitForSelector('#enquadrar[open]');
  assert.deepEqual(await recorte(), [1, 256, 256]);
});

test('a semana é a de quem está na sessão, só com agente que existe; o dono vê o que sabem dele e o colaborador não', sem, async t => {
  const dono = await abrir(t);
  await dono.p.waitForSelector('#semana-lista li.tom-financas');
  assert.equal(await dono.p.locator('#semana-lista li').count(), 1);
  assert.match(await dono.p.locator('#semana-lista').textContent(), /Finanças3 conversasNotas de dezembro/);
  assert.deepEqual(dono.pedidas, ['ana']);
  await dono.p.waitForSelector('#sobre-bloco:not([hidden])');
  assert.match(await dono.p.locator('#sobre-lista').textContent(), /Gosta de resposta curta/);
  const colega = await abrir(t, { dono: false });
  await colega.p.waitForSelector('#semana:not([hidden])');
  assert.equal(await colega.p.locator('#sobre-bloco').isVisible(), false);
});

test('a página não rola para o lado, a 390 e a 1909x820', sem, async t => {
  for (const [largura, altura] of [[390, 844], [1909, 820]]) {
    const { p } = await abrir(t, { largura, altura });
    await p.waitForSelector('#semana:not([hidden])');
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${largura}`);
  }
});
