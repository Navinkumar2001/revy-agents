// As telas da porta no navegador: entrar, senha esquecida e a janela do Google no Meu perfil. Cabem na tela, os campos e botões
// ficam alinhados, e o olho mostra e esconde a senha. FOTOS_ENTRADA=<pasta> grava o que o teste viu.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { criarServidor } from './server.mjs';
import { arquivoPessoas } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';
import { desligarGoogle, ligarGoogle } from '../../ops/pessoas/google.mjs';
import { CLIENTE } from './teste/google-de-mentira.mjs';
import { encontrarChrome } from '../../ops/arquivos/arquivos.mjs';

const CHROME = encontrarChrome(), sem = { skip: !CHROME, timeout: 60000 };
const TELAS = [[1440, 800], [390, 844], [320, 640]];
let navegador;
test.after(async () => { await navegador?.close(); });
const foto = async (p, nome) => { if (process.env.FOTOS_ENTRADA) await p.screenshot({ path: join(process.env.FOTOS_ENTRADA, `${nome}.png`) }); };

async function abrir(t, { largura = 1440, altura = 800, idioma = 'pt', google = true, tema } = {}) {
  const raiz = await mkdtemp(join(tmpdir(), 'entrada-tela-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true } })); definirSenha(raiz, 'ana', 'senha-da-ana-123');
  if (google) ligarGoogle(raiz, 'ana', { sub: '1098765432101', email: 'ana@gmail.com' });
  const s = criarServidor({ raiz, senha: 'x', env: { REVY_GOOGLE_CLIENTE: CLIENTE }, sincronizar: () => ({ status: 'ok' }), pausaSync: 0, conversas: { listar: async () => [], ultima: async () => null, semana: async () => [] } });
  await new Promise((r) => s.listen(0, '127.0.0.1', r)); t.after(() => { s.closeAllConnections(); return new Promise((r) => s.close(r)); });
  navegador ??= await chromium.launch({ executablePath: CHROME, headless: true });
  const url = `http://127.0.0.1:${s.address().port}`, ctx = await navegador.newContext({ viewport: { width: largura, height: altura }, reducedMotion: 'reduce' }); t.after(() => ctx.close());
  await ctx.addCookies([{ name: 'painel_idioma', value: idioma, url }]);
  // Depois de entrar, o painel inteiro abriria (e perguntaria pelo Claude e pelo GitHub da máquina): aqui basta saber que chegou lá.
  await ctx.route((u) => u.pathname === '/', (r) => r.fulfill({ contentType: 'text/html', body: '<title>Painel</title>' }));
  if (tema) await ctx.addInitScript((v) => localStorage.setItem('revy-tema', v), tema);
  const p = await ctx.newPage(), falhas = []; p.on('pageerror', (e) => falhas.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') falhas.push(m.text()); });
  // O segundo é o service worker que ainda baixava quando o servidor do teste fechou (pegar-rapido.mjs já trata).
  t.after(() => assert.deepEqual(falhas.filter((f) => !/^Failed to load resource|^An unknown error occurred when fetching the script/.test(f)), []));
  return { p, url, raiz };
}
// O que passa da borda da tela, e a caixa de cada seletor.
const medir = (p, seletores) => p.evaluate((ss) => ({ fora: document.documentElement.scrollWidth - innerWidth, desce: document.documentElement.scrollHeight - innerHeight, caixas: ss.map((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { s, x: Math.round(r.left), l: Math.round(r.width), a: Math.round(r.height), y: Math.round(r.top) }; }) }), seletores);

for (const [largura, altura] of TELAS) test(`entrar a ${largura}: cabe, alinhado, com o Google e sem ele`, sem, async (t) => {
  for (const google of [true, false]) {
    const { p, url } = await abrir(t, { largura, altura, google });
    await p.goto(`${url}/entrar`); await p.evaluate(() => document.fonts.ready);
    const seletores = [...(google ? ['.google'] : []), '#usuario', '#senha', 'button[type=submit]'], m = await medir(p, seletores);
    assert.ok(m.fora <= 0, `sobra ${m.fora}px de largura`); if (largura > 820) assert.ok(m.desce <= 0, 'cabe sem rolar');
    assert.equal(new Set(m.caixas.map((c) => `${c.x}|${c.l}`)).size, 1, JSON.stringify(m.caixas)); assert.ok(m.caixas.every((c) => c.a >= 44));
    assert.equal(await p.locator('.ou').count(), google ? 1 : 0);
    await foto(p, `entrar-${largura}${google ? '' : '-sem-google'}`);
  }
});

test('entrar: senha errada avisa junto do campo; o olho mostra e esconde; entrar abre o painel', sem, async (t) => {
  const { p, url } = await abrir(t);
  await p.goto(`${url}/entrar`);
  await p.getByLabel('Email ou usuário').fill('ana'); await p.locator('#senha').fill('errada');
  await p.getByRole('button', { name: 'Mostrar a senha' }).click(); assert.equal(await p.locator('#senha').getAttribute('type'), 'text');
  await p.getByRole('button', { name: 'Mostrar a senha' }).click(); assert.equal(await p.locator('#senha').getAttribute('type'), 'password');
  await p.getByRole('button', { name: 'Entrar', exact: true }).click();
  await p.getByRole('alert').getByText('Usuário ou senha incorretos.').waitFor(); await foto(p, 'entrar-errada');
  await p.getByLabel('Email ou usuário').fill('ana@gmail.com'); await p.locator('#senha').fill('senha-da-ana-123'); await p.keyboard.press('Enter');
  await p.waitForURL(`${url}/`);
});

test('a página de entrar apaga o que o navegador guardou de quem saiu; o tema e a fila de mensagens ficam', sem, async (t) => {
  const { p, url } = await abrir(t);
  await p.goto(`${url}/entrar/esqueci`);
  await p.evaluate(() => {
    for (const k of ['revy:conversa:abc', 'revy:trilho:abc', 'revy-tema', 'vb:fila:1']) localStorage.setItem(k, 'escuro');
    sessionStorage.setItem('vps-ultimo-quadro', 'data:image/jpeg;base64,AAAA');
  });
  await p.goto(`${url}/entrar`);
  assert.deepEqual(await p.evaluate(() => [Object.keys(localStorage).sort(), Object.keys(sessionStorage)]), [['revy-tema', 'vb:fila:1'], []]);
});

test('senha esquecida e a página em inglês', sem, async (t) => {
  for (const [largura, altura] of TELAS) {
    const { p, url } = await abrir(t, { largura, altura, idioma: 'en' });
    await p.goto(`${url}/entrar`); await p.getByRole('heading', { name: 'Sign in to Revy Agents' }).waitFor(); await foto(p, `entrar-${largura}-en`);
    await p.getByRole('link', { name: 'Forgot my password' }).click();
    await p.getByRole('heading', { name: 'Change the password on your server' }).waitFor();
    assert.ok((await medir(p, [])).fora <= 0); await foto(p, `esqueci-${largura}-en`);
    await p.getByRole('link', { name: 'Back' }).click(); await p.waitForURL(`${url}/entrar`);
  }
});

test('Meu perfil: a janela do Google, desligada e ligada', sem, async (t) => {
  for (const [largura, altura, tema] of [[1440, 800, 'dark'], [1440, 800, 'light'], [390, 844, 'dark']]) {
    const { p, url, raiz } = await abrir(t, { largura, altura, tema, google: false });
    await p.goto(`${url}/entrar`); await p.locator('#usuario').fill('ana'); await p.locator('#senha').fill('senha-da-ana-123'); await p.keyboard.press('Enter'); await p.waitForURL(`${url}/`);
    const abrirJanela = async (name) => { await p.goto(`${url}/perfil`); await p.locator('main:not([aria-busy=true])').waitFor(); await p.locator('#google-abrir').click(); const janela = p.getByRole('dialog', { name, exact: true }); await janela.waitFor(); return janela; };
    let janela = await abrirJanela('Ligar o Google'); await p.evaluate(() => document.fonts.ready);
    assert.ok((await medir(p, [])).fora <= 0);
    const alturas = await p.locator('.cartoes .atalho:visible').evaluateAll((es) => es.map((e) => Math.round(e.getBoundingClientRect().height))); assert.equal(new Set(alturas).size, 1, alturas.join());
    const tortos = await p.locator('.cartoes .atalho:visible').evaluateAll((es) => es.filter((e) => { const n = e.querySelector('.atalho-nome'), s = e.querySelector('.atalho-estado'); if (!s) return false; const r = document.createRange(); r.selectNodeContents(n); const a = r.getBoundingClientRect(), b = s.getBoundingClientRect(); return a.right > b.left && b.right > a.left && a.bottom > b.top + 1 && b.bottom > a.top + 1; }).map((e) => e.id));
    assert.deepEqual(tortos, [], 'o estado não passa por cima do nome');
    // Só a senha e o botão: ninguém cria nada no Google Cloud.
    assert.equal(await janela.locator('input:visible').count(), 1); assert.equal(await janela.locator('a, code, ol, input[type=file]').count(), 0); assert.equal(await p.evaluate(() => document.activeElement.id), 'g-senha'); await foto(p, `perfil-google-${largura}-${tema}`);
    await janela.getByRole('button', { name: 'Continuar com Google' }).click(); await janela.getByText('Preencha a sua senha.').waitFor();
    await janela.getByLabel('Sua senha').fill('errada'); await janela.getByRole('button', { name: 'Continuar com Google' }).click(); await janela.getByText('A senha atual não confere.').waitFor();
    // Com a senha certa sai para o endereço do meio, com a volta deste painel.
    const ida = p.waitForRequest((r) => r.url().startsWith('https://entrar.revyapp.com.br/')); await p.route('https://entrar.revyapp.com.br/**', (r) => r.fulfill({ contentType: 'text/html', body: '<title>meio</title>' }));
    await janela.getByLabel('Sua senha').fill('senha-da-ana-123'); await p.keyboard.press('Enter'); assert.equal(new URL((await ida).url()).searchParams.get('volta'), `${url}/entrar/google/retorno`); await p.waitForURL('https://entrar.revyapp.com.br/**');
    ligarGoogle(raiz, 'ana', { sub: '1098765432101', email: 'ana@gmail.com' });
    janela = await abrirJanela('Desligar o Google'); await janela.getByText('ana@gmail.com').waitFor(); await foto(p, `perfil-ligado-${largura}-${tema}`);
    await p.locator('#g-senha').fill('senha-da-ana-123'); await p.getByRole('button', { name: 'Desligar', exact: true }).click(); await p.getByText('Google desligado.').waitFor();
    assert.equal(await p.locator('#google-estado').textContent(), 'Ligar'); desligarGoogle(raiz, 'ana');
  }
});
