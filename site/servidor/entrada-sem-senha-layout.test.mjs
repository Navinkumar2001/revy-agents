// A instalação sem senha no navegador: o endereço com bilhete, a tela de criar conta e a senha criada na hora de confirmar algo.
// FOTOS_ENTRADA=<pasta> grava o que o teste viu.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { criarServidor } from './server.mjs';
import { emMemoria } from '../../ops/aprovacao/autonomia-banco.mjs';
import { arquivoPessoas } from '../../ops/comum/caminhos.mjs';
import { hashDaProva, normalizarCodigo, novoBilhete, novoCodigo } from '../../ops/docker/entrar.mjs';
import { definirSenha, lerSenhas, quemEntra } from '../../ops/pessoas/senha.mjs';
import { deixarParaDepois } from '../../ops/pessoas/conta.mjs';
import { encontrarChrome } from '../../ops/arquivos/arquivos.mjs';

const CHROME = encontrarChrome(), sem = { skip: !CHROME, timeout: 60000 }, UID = process.getuid?.() ?? 0;
const TELAS = [[1440, 800], [390, 844], [320, 640]];
let navegador;
test.after(async () => { await navegador?.close(); });

async function abrir(t, { supervisor = 'desktop', largura = 1440, altura = 800, idioma = 'pt', tema = 'claro', senha } = {}) {
  const raiz = await mkdtemp(join(tmpdir(), 'sem-senha-tela-')), doRoot = await mkdtemp(join(tmpdir(), 'root-'));
  t.after(() => Promise.all([raiz, doRoot].map((p) => rm(p, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }))));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true } })); if (senha) definirSenha(raiz, 'ana', senha);
  const relogio = { mais: 0 }, agora = () => Date.now() + relogio.mais;
  const s = criarServidor({ raiz, env: { BRAIN_SUPERVISOR: supervisor, REVY_GOOGLE_CLIENTE: 'desligado' }, agora, autonomia: emMemoria(), doRoot: { pasta: doRoot, uid: UID }, sincronizar: () => ({ status: 'ok' }), pausaSync: 0, conversas: { listar: async () => [], ultima: async () => null, semana: async () => [] } });
  await new Promise((r) => s.listen(0, '127.0.0.1', r)); t.after(() => { s.closeAllConnections(); return new Promise((r) => s.close(r)); });
  navegador ??= await chromium.launch({ executablePath: CHROME, headless: true });
  const url = `http://127.0.0.1:${s.address().port}`, ctx = await navegador.newContext({ viewport: { width: largura, height: altura }, reducedMotion: 'reduce' }); t.after(() => ctx.close());
  await ctx.addCookies([{ name: 'painel_idioma', value: idioma, url }]);
  await ctx.route((u) => u.pathname === '/', (r) => r.fulfill({ contentType: 'text/html', body: '<title>Painel</title>' }));
  await ctx.addInitScript((v) => { try { localStorage.setItem('revy-tema', v); } catch { /* página em branco */ } }, tema === 'escuro' ? 'dark' : 'light');
  const p = await ctx.newPage(), falhas = []; p.on('pageerror', (e) => falhas.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') falhas.push(m.text()); });
  t.after(() => assert.deepEqual(falhas.filter((f) => !/^Failed to load resource/.test(f)), []));
  const bilhete = () => { const b = novoBilhete(); s.guardarBilhete(hashDaProva(b)); return b; };
  const codigo = async () => { const c = novoCodigo(), f = join(doRoot, 'codigo'); await writeFile(f, hashDaProva(normalizarCodigo(c))); await utimes(f, agora() / 1000, agora() / 1000); return c; };
  const foto = async (nome) => { if (process.env.FOTOS_ENTRADA) { await p.evaluate(() => document.fonts.ready); await p.screenshot({ path: join(process.env.FOTOS_ENTRADA, `${nome}.png`) }); } };
  return { p, url, raiz, ctx, relogio, bilhete, codigo, foto };
}
const sobra = (p) => p.evaluate(() => document.documentElement.scrollWidth - innerWidth);

test('o endereço com bilhete abre o painel sozinho, e o bilhete não fica em lugar nenhum', sem, async (t) => {
  const { p, url, ctx, bilhete, foto } = await abrir(t), b = bilhete(), pedidos = [];
  p.on('request', (r) => pedidos.push(`${r.method()} ${r.url()} ${JSON.stringify(r.headers())}`));
  await p.goto(`${url}/entrar/bilhete#${b}`); await p.waitForURL(`${url}/entrar/comecar`);
  assert.ok((await ctx.cookies()).some((c) => c.name === 'painel_sessao' && c.httpOnly));
  assert.ok(!pedidos.join('\n').includes(b), 'nem no endereço nem no Referer');
  await p.goBack(); await p.waitForURL((u) => !u.href.includes(b)); assert.ok(!p.url().includes(b));
  // De novo o mesmo endereço, noutro navegador: já foi usado.
  await ctx.clearCookies({ name: 'painel_sessao' });
  await p.goto(`${url}/entrar/bilhete#${b}`); await p.getByRole('alert').getByText('Este endereço venceu ou já foi usado. Peça outro.').waitFor(); await foto('bilhete-usado');
  await p.goto(`${url}/entrar/bilhete`); await p.waitForURL(`${url}/entrar`);
});

for (const [largura, altura] of TELAS) test(`sem senha, a porta diz de onde se entra, a ${largura}`, sem, async (t) => {
  for (const supervisor of ['desktop', 'docker']) for (const idioma of ['pt', 'en']) {
    const { p, url, foto } = await abrir(t, { supervisor, largura, altura, idioma });
    await p.goto(`${url}/entrar`); assert.ok(await sobra(p) <= 0, `sobra a ${largura}`); assert.equal(await p.locator('input').count(), 0);
    assert.equal(await p.locator('#pelo-app').isVisible(), false); await foto(`sem-senha-${supervisor}-${largura}-${idioma}`);
  }
});

test('dentro do app um botão entra; enquanto isso ele espera', sem, async (t) => {
  const { p, url, foto } = await abrir(t);
  await p.addInitScript(() => { window.revyApp = { entrar: () => new Promise((ok) => { window.terminar = ok; }) }; });
  await p.goto(`${url}/entrar`); const botao = p.locator('#pelo-app'); await botao.waitFor(); await foto('sem-senha-no-app');
  await botao.click(); assert.equal(await botao.isDisabled(), true); assert.equal(await botao.innerText(), 'Entrando…');
  await p.evaluate(() => window.terminar(false)); await p.waitForFunction(() => !document.querySelector('#pelo-app').disabled); assert.equal(await botao.innerText(), 'Entrar');
  await botao.click(); await p.evaluate(() => window.terminar(true)); await p.waitForURL(`${url}/`);
});

for (const [largura, altura] of TELAS) test(`criar conta a ${largura}: o código já vem no campo, o erro fica na tela e a conta abre o painel`, sem, async (t) => {
  for (const idioma of ['en', 'pt']) {
    const { p, url, raiz, codigo, foto } = await abrir(t, { supervisor: 'docker', largura, altura, idioma }), c = await codigo();
    await p.goto(`${url}/entrar/criar#${c}`); assert.equal(await p.locator('#codigo').inputValue(), c); assert.ok(!p.url().includes(c));
    assert.equal(await p.evaluate(() => document.activeElement.id), 'usuario'); assert.ok(await sobra(p) <= 0);
    const caixas = await p.evaluate(() => ['#codigo', '#usuario', '#senha', '.acao'].map((s) => { const r = document.querySelector(s).getBoundingClientRect(); return [Math.round(r.left), Math.round(r.width), r.height >= 44].join(); }));
    assert.equal(new Set(caixas).size, 1, caixas.join(' ')); await foto(`criar-${largura}-${idioma}`);
    if (idioma === 'en') { await p.locator('.idiomas a').last().click(); await p.getByRole('heading', { name: 'Criar conta' }).waitFor(); await p.waitForFunction((v) => document.querySelector('#codigo').value === v, c); /* trocar de idioma não perde o código */ continue; }
    await p.locator('#codigo').fill('AAAA-AAAA-AAAA'); await p.locator('#usuario').fill('ana@exemplo.com'); await p.locator('#senha').fill('senha-da-ana-123'); await p.keyboard.press('Enter');
    await p.getByRole('alert').getByText('Este código não vale.').waitFor(); assert.equal(await p.locator('#usuario').inputValue(), 'ana@exemplo.com'); assert.equal(await p.locator('#senha').inputValue(), ''); await foto(`criar-erro-${largura}`);
    // Enquanto a resposta não vem, o botão trava e diz o que está acontecendo (aqui ela não vem: o envio para na página).
    await p.evaluate(() => document.querySelector('form').addEventListener('submit', (e) => e.preventDefault(), { once: true }));
    await p.locator('#codigo').fill(c.toLowerCase()); await p.locator('#senha').fill('senha-da-ana-123'); await p.locator('.acao').click();
    assert.equal(await p.locator('.acao').isDisabled(), true); assert.equal(await p.locator('.acao').innerText(), 'Criando…'); await foto(`criar-espera-${largura}`);
    await p.evaluate(() => dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))); assert.equal(await p.locator('.acao').innerText(), 'Criar conta', 'voltou pelo botão do navegador');
    await p.locator('.acao').click(); await p.waitForURL(`${url}/`); assert.equal(quemEntra(raiz, 'ana', 'senha-da-ana-123'), 'ana');
  }
});

// A pergunta da primeira abertura já foi respondida: aqui interessa o que o painel sem senha pede depois (primeira-abertura-layout.test.mjs).
const entrar = async ({ p, url, raiz, bilhete }) => { deixarParaDepois(raiz); await p.goto(`${url}/entrar/bilhete#${bilhete()}`); await p.waitForURL(`${url}/`); };
for (const [largura, altura, tema] of [[1440, 900, 'claro'], [1440, 900, 'escuro'], [390, 844, 'claro'], [390, 844, 'escuro']]) test(`Meu perfil a ${largura}, ${tema}: sem senha, "Criar senha" não pede a atual`, sem, async (t) => {
  const c = await abrir(t, { largura, altura, tema }), { p, url, raiz, foto } = c; await entrar(c);
  await p.goto(`${url}/perfil`); await p.getByText('Criar senha', { exact: true }).first().waitFor();
  assert.equal(await p.locator('#google-abrir').isVisible(), false, 'com o Google desligado não há atalho');
  await p.locator('#senha-abrir').click(); assert.equal(await p.locator('#s-atual').isVisible(), false); assert.equal(await p.evaluate(() => document.activeElement.id), 's-nova'); await foto(`criar-senha-${largura}-${tema}`);
  await p.locator('#s-nova').fill('senha-da-ana-123'); await p.locator('#s-conf').fill('senha-da-ana-124'); await p.keyboard.press('Enter'); await p.getByText('não são iguais').waitFor();
  await p.locator('#s-conf').fill('senha-da-ana-123'); await p.keyboard.press('Enter'); await p.getByText('Senha criada. Para entrar, use o usuário ana.').waitFor();
  assert.equal(quemEntra(raiz, 'ana', 'senha-da-ana-123'), 'ana');
  await p.locator('#senha-abrir').click(); assert.equal(await p.locator('#s-atual').isVisible(), true); assert.equal(await p.locator('#senha-titulo').textContent(), 'Trocar senha');
});

test('Age sozinho sem senha: cria ali; passados 5 minutos, o app entra de novo e o pedido segue', sem, async (t) => {
  for (const [largura, tema] of [[1440, 'claro'], [390, 'escuro']]) {
    const c = await abrir(t, { largura, tema, altura: 900 }), { p, url, raiz, relogio, bilhete, foto } = c; await entrar(c); relogio.mais = 6 * 60_000;
    await p.goto(`${url}/ajustes#agentes`); await p.locator('[data-a^="sozinho:"]').first().click(); await p.locator('#cf-senha-2').waitFor();
    assert.equal(await p.locator('#f-certeza label').first().textContent(), 'Crie uma senha'); assert.ok(await sobra(p) <= 0); await foto(`sozinho-${largura}-${tema}`);
    const sim = p.locator('#dlg-certeza [data-sim]'), erro = p.locator('#dlg-certeza .cf-erro');
    await p.locator('#cf-senha').fill('senha-da-ana-123'); await p.locator('#cf-senha-2').fill('outra'); await sim.click(); await erro.getByText('As duas senhas não são iguais.').waitFor();
    await p.locator('#cf-senha-2').fill('senha-da-ana-123'); await sim.click(); await erro.getByText('entre de novo').waitFor(); assert.deepEqual(lerSenhas(raiz), {}); await foto(`sozinho-de-novo-${largura}-${tema}`);
    // No app: `revyApp.entrar` troca a sessão da janela por uma nova.
    await p.exposeFunction('novoBilhete', bilhete);
    await p.evaluate(() => { window.revyApp = { entrar: async () => (await fetch('/entrar/bilhete', { method: 'POST', body: new URLSearchParams({ bilhete: await window.novoBilhete() }), redirect: 'manual' })).type === 'opaqueredirect' }; });
    await sim.click(); await p.waitForFunction(() => !document.querySelector('#dlg-certeza[open]')); assert.equal(quemEntra(raiz, 'ana', 'senha-da-ana-123'), 'ana');
  }
});
