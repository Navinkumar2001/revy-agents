// A primeira conta no navegador: as três saídas da primeira abertura, a conta criada com o Google no servidor e o caminho pelo app de
// desktop, com o endereço do meio (entrar/) e um Google de mentira. FOTOS_ENTRADA=<pasta> grava o que o teste viu.
import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { MINUTO, subir } from './teste/sem-senha.mjs';
import { CLIENTE, criarGoogle, ouvir } from './teste/google-de-mentira.mjs';
import { servirEntrar } from '../../entrar/local.mjs';
import { criarGoogleDoApp } from '../../desktop/google.mjs';
import { normalizarCodigo, novoCodigo } from '../../ops/docker/entrar.mjs';
import { lerGoogle } from '../../ops/pessoas/google.mjs';
import { ficouParaDepois, semConta } from '../../ops/pessoas/conta.mjs';
import { lerSenhas, quemEntra } from '../../ops/pessoas/senha.mjs';
import { encontrarChrome } from '../../ops/arquivos/arquivos.mjs';

const CHROME = encontrarChrome(), sem = { skip: !CHROME, timeout: 90000 }, TELAS = [[1280, 720], [390, 844], [320, 640]], SENHA = 'senha-da-ana-123';
let navegador; test.after(async () => { await navegador?.close(); });

async function abrir(t, { largura = 1280, altura = 720, idioma = 'pt', google = true, supervisor = 'desktop' } = {}) {
  let p; const g = criarGoogle({ agora: () => p.relogio.agora }), tela = await ouvir(t, g.servidor()), meio = await ouvir(t, servirEntrar({ cliente: CLIENTE, google: `http://127.0.0.1:${tela}/auth` }));
  p = await subir(t, { supervisor, buscarGoogle: g.buscar, env: google ? { REVY_GOOGLE_CLIENTE: CLIENTE, REVY_GOOGLE_ENTRADA: `http://127.0.0.1:${meio}` } : { REVY_GOOGLE_CLIENTE: 'desligado' } }); p.relogio.agora = Date.now();
  const url = `http://localhost:${p.s.address().port}`; navegador ??= await chromium.launch({ executablePath: CHROME, headless: true });
  const nova = async () => {
    const ctx = await navegador.newContext({ viewport: { width: largura, height: altura }, reducedMotion: 'reduce', serviceWorkers: 'block' }); t.after(() => ctx.close());
    await ctx.addCookies([{ name: 'painel_idioma', value: idioma, url }]);
    // As telas do painel perguntariam pelo Claude e pelo GitHub da máquina: aqui basta saber que chegou, com sessão, onde ia.
    await ctx.route((u) => u.origin === url && ['/', '/configuracoes'].includes(u.pathname), async (r) => { const x = await r.fetch({ maxRedirects: 0 }); return x.status() === 200 ? r.fulfill({ contentType: 'text/html', body: '<title>Painel</title>' }) : r.fulfill({ response: x }); });
    return ctx;
  };
  const ctx = await nova(), pg = await ctx.newPage(), falhas = [], pedidos = []; pg.on('pageerror', (e) => falhas.push(e.message)); pg.on('console', (m) => { if (m.type() === 'error' && !/^Failed to load resource/.test(m.text())) falhas.push(m.text()); });
  pg.on('request', (r) => pedidos.push(`${r.method()} ${r.url().split('#')[0]} ${r.headers().referer ?? ''}`)); t.after(() => assert.deepEqual(falhas, []));
  const comecar = async (para = '/configuracoes') => { await pg.goto(`${url}/entrar/bilhete#${p.bilheteDoApp()}`); await pg.waitForURL(`${url}/entrar/comecar`); await pg.goto(url + para); await pg.waitForURL(`${url}/entrar/comecar`); await pg.evaluate(() => document.fonts.ready); };
  const foto = async (nome) => { if (process.env.FOTOS_ENTRADA) await pg.screenshot({ path: join(process.env.FOTOS_ENTRADA, `${nome}.png`) }); };
  return { p, g, pg, url, nova, comecar, foto, pedidos };
}
const medir = (pg, seletores) => pg.evaluate((ss) => ({ fora: document.documentElement.scrollWidth - innerWidth, desce: document.documentElement.scrollHeight - innerHeight, caixas: ss.map((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { s, lado: `${Math.round(r.left)}|${Math.round(r.width)}`, a: r.height, fim: r.bottom }; }) }), seletores);
const botao = (pg, name) => pg.getByRole('button', { name, exact: true });

for (const [largura, altura] of TELAS) test(`as telas de criar conta a ${largura}x${altura}: cabem, alinhadas, com o Google e sem ele`, sem, async (t) => {
  for (const idioma of ['pt', 'en']) for (const google of [true, false]) {
    const o = { largura, altura, idioma, google }, nome = `${largura}-${idioma}${google ? '' : '-sem-google'}`, a = await abrir(t, o); await a.comecar();
    const conferir = async (pg, seletores, oque) => {
      const m = await medir(pg, seletores); assert.ok(m.fora <= 0, `${oque}: sobra ${m.fora}px de largura`); if (largura > 320) assert.ok(m.desce <= 0 && m.caixas.every((c) => c.fim <= altura), `${oque}: cabe sem rolar (${m.desce}px)`);
      assert.equal(new Set(m.caixas.map((c) => c.lado)).size, 1, JSON.stringify(m.caixas)); assert.ok(m.caixas.every((c) => c.a >= 44)); assert.equal(await pg.locator('.ou').count(), google ? 1 : 0);
      // Um botão claro por tela: o do Google ou, sem ele, o de criar.
      const claros = await pg.locator('.lado button:visible').evaluateAll((bs) => bs.filter((b) => { const [r, v, z] = getComputedStyle(b).backgroundColor.match(/[\d.]+/g).map(Number); return r + v + z > 600; }).map((b) => b.className)); assert.deepEqual(claros, [google ? 'google' : 'acao'], oque);
    };
    await conferir(a.pg, [...(google ? ['.google'] : []), '#usuario', '#senha', '.acao', '#agora-nao'], 'primeira abertura'); assert.equal(await a.pg.evaluate(() => document.querySelectorAll('.passo p').length), 0, 'sem textinho explicando'); await a.foto(`comecar-${nome}`);
    const b = await abrir(t, { ...o, supervisor: 'docker' }), codigo = novoCodigo(); await b.p.doRoot('codigo', normalizarCodigo(codigo)); await b.pg.goto(`${b.url}/entrar/criar#${codigo}`); await b.pg.evaluate(() => document.fonts.ready);
    await conferir(b.pg, ['#codigo', ...(google ? ['.google'] : []), '#usuario', '#senha', '.acao'], 'criar com código'); await b.foto(`criar-${nome}`);
  }
});

test('Continuar com Google na primeira abertura: vai, volta com a conta criada e cai onde a pessoa ia', sem, async (t) => {
  const { p, pg, url, comecar, pedidos } = await abrir(t); await comecar();
  await botao(pg, 'Continuar com Google').click(); await pg.waitForURL(`${url}/configuracoes`); assert.match(await pg.title(), /Configuração|Painel/);
  assert.equal(lerGoogle(p.raiz).contas.ana.email, 'ana@gmail.com'); assert.ok(!pedidos.some((r) => /id_token=/.test(r)), 'o token não aparece em endereço nem em Referer'); assert.ok(pedidos.some((r) => /^GET http:\/\/127\.0\.0\.1:\d+\/google\?volta=/.test(r)));
  // Voltar no navegador não mostra o token nem quebra nada.
  await pg.goBack().catch(() => {}); await pg.waitForLoadState(); assert.ok(!pg.url().includes('id_token'));
  // Saiu: a porta tem o botão, e ele entra.
  await pg.context().clearCookies({ name: 'painel_sessao' }); await pg.goto(`${url}/entrar`); await pg.getByRole('link', { name: 'Continuar com Google' }).click(); await pg.waitForURL(`${url}/`); assert.match(await pg.title(), /Equipe|Painel/);
});

test('desistir no Google volta para a tela; "Agora não" abre o painel e a tela não aparece de novo', sem, async (t) => {
  const { p, g, pg, url, comecar } = await abrir(t); g.desistir = true; await comecar();
  await botao(pg, 'Continuar com Google').click(); await pg.waitForURL((u) => u.pathname === '/entrar/comecar' && u.origin === url && !u.hash); await botao(pg, 'Continuar com Google').waitFor(); assert.equal(await botao(pg, 'Continuar com Google').isEnabled(), true);
  await botao(pg, 'Agora não').click(); await pg.waitForURL(`${url}/configuracoes`); assert.ok(ficouParaDepois(p.raiz)); assert.ok(semConta(p.raiz));
  await pg.goto(`${url}/`); assert.equal(await pg.title(), 'Painel');
});

test('email e senha: o Enter cria a conta (e não abre o Google); a senha curta avisa na mesma tela', sem, async (t) => {
  const { p, pg, url, comecar, pedidos, foto } = await abrir(t, { largura: 390, altura: 844 }); await comecar();
  await pg.getByLabel('Email ou usuário').fill('ana@exemplo.com'); await pg.locator('#senha').fill('curta'); await pg.keyboard.press('Enter');
  await pg.getByRole('alert').getByText('pelo menos 10').waitFor(); assert.equal(await pg.getByLabel('Email ou usuário').inputValue(), 'ana@exemplo.com'); assert.ok((await medir(pg, ['#agora-nao'])).desce <= 0, 'com o erro ainda cabe'); await foto('comecar-erro');
  await pg.locator('#senha').fill(SENHA); await pg.keyboard.press('Enter'); await pg.waitForURL(`${url}/configuracoes`); assert.equal(quemEntra(p.raiz, 'ana', SENHA), 'ana'); assert.ok(!pedidos.some((r) => /\/google/.test(r)));
});

test('criar conta no servidor com o Google: o código vai com o clique, e vazio não sai do lugar', sem, async (t) => {
  const { p, pg, url } = await abrir(t, { supervisor: 'docker' }), codigo = novoCodigo(); await p.doRoot('codigo', normalizarCodigo(codigo)); await pg.goto(`${url}/entrar/criar`);
  await botao(pg, 'Continuar com Google').click(); assert.equal(pg.url(), `${url}/entrar/criar`); assert.equal(await pg.evaluate(() => document.activeElement.id), 'codigo');
  await pg.locator('#codigo').fill('ZZZZ-ZZZZ-ZZZZ'); await botao(pg, 'Continuar com Google').click(); await pg.getByRole('alert').getByText('Este código não vale').waitFor();
  await pg.goto(`${url}/entrar/criar#${codigo}`); await botao(pg, 'Continuar com Google').click(); await pg.waitForURL(`${url}/`); assert.equal(lerGoogle(p.raiz).contas.ana.email, 'ana@gmail.com'); assert.deepEqual(lerSenhas(p.raiz), {});
});

// O app de verdade é o Electron; aqui a ponte dele (preload.cjs) vira funções do teste, com o desktop/google.mjs de verdade e outro
// navegador no lugar do navegador do computador.
async function comoNoApp(a) {
  const fora = await a.nova(), abertos = [], conta = { entradas: 0, voltou: 0 };
  const app = criarGoogleDoApp({ abrirNoNavegador: async (url) => { const aba = await fora.newPage(); abertos.push(aba); await aba.goto(url); }, voltou: () => { conta.voltou++; } });
  await a.pg.exposeFunction('__preparar', () => app.preparar()); await a.pg.exposeFunction('__abrir', (url) => app.abrir(url, a.url));
  await a.pg.exposeFunction('__entrar', async () => { conta.entradas++; const r = await a.pg.request.post(`${a.url}/entrar/bilhete`, { maxRedirects: 0, headers: { origin: a.url }, form: { bilhete: a.p.bilheteDoApp() } }); return r.status() === 303; });
  await a.pg.addInitScript(() => { window.revyApp = { entrar: () => window.__entrar(), google: { preparar: () => window.__preparar(), abrir: (u) => window.__abrir(u) } }; });
  return { abertos, conta, app };
}
test('dentro do app: o Google abre no navegador do computador e a janela do app entra sozinha', sem, async (t) => {
  const a = await abrir(t), { abertos, conta } = await comoNoApp(a), { p, pg, url } = a; await a.comecar(); p.relogio.agora += 6 * MINUTO; // a sessão já não prova quem é: o app entra de novo
  await botao(pg, 'Continuar com Google').click(); await pg.waitForURL(`${url}/configuracoes`); assert.match(await pg.title(), /Configuração|Painel/); assert.equal(conta.entradas, 1); assert.equal(conta.voltou, 1);
  assert.equal(lerGoogle(p.raiz).contas.ana.email, 'ana@gmail.com'); assert.ok(!a.pedidos.some((r) => /127\.0\.0\.1:\d+\/(google|auth)/.test(r)), 'nada do Google dentro da janela do app');
  await abertos[0].waitForURL(`${url}/entrar/google/pronto`); await abertos[0].getByRole('heading', { name: 'Volte para o Revy Agents' }).waitFor(); assert.ok(!(await abertos[0].context().cookies()).some((c) => c.name === 'painel_sessao'), 'o navegador não ganha sessão');
});
test('dentro do app: desistir volta o botão, e clicar de novo começa outra ida', sem, async (t) => {
  const a = await abrir(t), { abertos } = await comoNoApp(a), { p, g, pg, url } = a; await a.comecar(); g.desistir = true;
  await botao(pg, 'Continuar com Google').click(); await abertos.at(-1)?.waitForURL(`${url}/entrar/google/pronto`).catch(() => {}); await botao(pg, 'Continuar com Google').waitFor(); assert.ok(semConta(p.raiz));
  g.desistir = false; await botao(pg, 'Continuar com Google').click(); await pg.waitForURL(`${url}/configuracoes`); assert.ok(!semConta(p.raiz));
});
test('dentro do app: criar com senha também entra de novo antes, e a resposta do servidor aparece na tela', sem, async (t) => {
  const a = await abrir(t), { conta } = await comoNoApp(a), { p, pg, url } = a; await a.comecar(); p.relogio.agora += 6 * MINUTO;
  await pg.getByLabel('Email ou usuário').fill('ana'); await pg.locator('#senha').fill(SENHA); await botao(pg, 'Criar conta').click(); await pg.waitForURL(`${url}/configuracoes`); assert.equal(conta.entradas, 1); assert.equal(quemEntra(p.raiz, 'ana', SENHA), 'ana');
});

test('Meu perfil: ligar sem senha, e desligar criando uma', sem, async (t) => {
  for (const [largura, altura] of [[1280, 720], [390, 844]]) {
    const { p, pg, url, comecar, foto } = await abrir(t, { largura, altura }); await comecar('/perfil'); await botao(pg, 'Agora não').click(); await pg.waitForURL(`${url}/perfil`);
    await pg.locator('#google-abrir').click(); const janela = pg.getByRole('dialog', { name: 'Ligar o Google' }); await janela.waitFor(); assert.equal(await janela.locator('input:visible').count(), 0, 'não há senha a pedir'); await foto(`perfil-ligar-sem-senha-${largura}`);
    await janela.getByRole('button', { name: 'Continuar com Google' }).click(); await pg.getByText('Google ligado.').waitFor(); assert.equal(pg.url(), `${url}/perfil`); await pg.getByText('Ligado', { exact: true }).waitFor();
    await pg.locator('#google-abrir').click(); const desligar = pg.getByRole('dialog', { name: 'Crie uma senha para desligar o Google' }); await desligar.waitFor(); await desligar.getByText('ana@gmail.com').waitFor(); await foto(`perfil-desligar-sem-senha-${largura}`);
    await desligar.getByLabel('Crie uma senha').fill(SENHA); await desligar.getByLabel('Repita a senha').fill('outra'); await desligar.getByRole('button', { name: 'Desligar' }).click(); await desligar.getByText('As duas senhas não são iguais.').waitFor();
    await desligar.getByLabel('Repita a senha').fill(SENHA); await desligar.getByRole('button', { name: 'Desligar' }).click(); await pg.getByText('Google desligado. Agora entre com ana@gmail.com e a sua senha.').waitFor();
    assert.equal(quemEntra(p.raiz, 'ana', SENHA), 'ana'); assert.deepEqual(lerGoogle(p.raiz).contas, {}); assert.equal(await pg.locator('#senha-nome').textContent(), 'Senha');
    await pg.locator('#google-abrir').click(); await pg.getByRole('dialog', { name: 'Ligar o Google' }).getByLabel('Sua senha').waitFor();
  }
});
