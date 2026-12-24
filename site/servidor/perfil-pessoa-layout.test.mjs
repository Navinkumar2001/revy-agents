// Meu perfil no navegador: quem fica com a pessoa (grava por pessoa e pinta a barra), a foto enquadrada (arrastar,
// aproximar, teclado; sobe 512x512), a semana só de quem está na sessão, os atalhos (Telegram e "Sobre você" conforme
// quem olha) e a janela da senha, que não mexe na tela de trás.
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

async function abrir(t, { dono = true, telegram, largura = 1440, altura = 900 } = {}) {
  const raiz = await mkdtemp(join(tmpdir(), 'perfil-pessoa-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
  await writeFile(join(raiz, 'USER.md'), '# Ana\n\n- Gosta de resposta curta.\n');
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true, telegram } }));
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

test('a semana é a de quem está na sessão, só com agente que existe; o dono tem o caminho para a memória e o colaborador não', sem, async t => {
  const dono = await abrir(t);
  await dono.p.waitForSelector('#semana-lista li.tom-financas');
  assert.equal(await dono.p.locator('#semana-lista li').count(), 1);
  assert.match(await dono.p.locator('#semana-lista').textContent(), /Finanças3 conversasNotas de dezembro/);
  assert.deepEqual(dono.pedidas, ['ana']);
  assert.equal(await dono.p.locator('#sobre-abrir').getAttribute('href'), '/memoria');
  const colega = await abrir(t, { dono: false });
  await colega.p.waitForSelector('#semana:not([hidden])');
  assert.equal(await colega.p.locator('#sobre-abrir').isVisible(), false);
});

test('Telegram: o cartão diz o estado e leva o dono para ligar', sem, async t => {
  const ligado = await abrir(t, { telegram: { id: 123456 } });
  assert.equal(await ligado.p.locator('#tg-estado').textContent(), 'Conectado');
  assert.equal(await ligado.p.locator('#tg-ligar').getAttribute('href'), '/configuracoes?passo=telegram');
  const desligado = await abrir(t);
  assert.equal(await desligado.p.locator('#tg-estado').textContent(), 'Não conectado');
});

for (const [largura, altura] of [[1440, 900], [1024, 768], [390, 844]]) {
  test(`a janela da senha não mexe na tela de trás, a ${largura}: Esc, clique fora e Cancelar fecham e o foco volta`, sem, async t => {
    const { p } = await abrir(t, { largura, altura, telegram: { id: 123456 } });
    await p.waitForSelector('#semana:not([hidden])');
    await p.locator('#senha-abrir').scrollIntoViewIfNeeded();
    const caixas = () => p.locator('.cena, .companhia, .atalho, #semana').evaluateAll(l => l.map(e => { const { x, y, width, height } = e.getBoundingClientRect(); return [e.id, x, y, width, height]; }));
    const antes = await caixas(), atalhos = antes.filter(([id]) => ['senha-abrir', 'tg-ligar', 'sobre-abrir'].includes(id));
    assert.equal(atalhos.length, 3);
    assert.equal(new Set(atalhos.map(c => c[4])).size, 1, 'os três na mesma altura');
    const foco = () => p.evaluate(() => document.activeElement.id);
    const abre = async () => { await p.click('#senha-abrir'); await p.waitForSelector('#senha-janela[open]'); assert.equal(await foco(), 's-atual'); };
    const fechou = async () => { await p.waitForSelector('#senha-janela:not([open])', { state: 'attached' }); await p.waitForFunction(() => document.activeElement.id === 'senha-abrir'); assert.deepEqual(await caixas(), antes); };

    await abre();
    assert.deepEqual(await caixas(), antes);
    await p.mouse.move(4, altura - 4); await p.mouse.wheel(0, 400); await p.waitForTimeout(150);
    assert.deepEqual(await caixas(), antes, 'a tela de trás não rola');
    const j = await p.locator('#senha-janela').boundingBox();
    assert.ok(Math.abs(j.x + j.width / 2 - largura / 2) <= 1 && Math.abs(j.y + j.height / 2 - altura / 2) <= 1, 'no centro da tela');
    // Um erro na janela também não muda nada atrás, e some ao fechar, junto com o que foi digitado.
    await p.fill('#s-atual', 'abc'); await p.keyboard.press('Enter');
    assert.equal(await p.locator('#senha-msg').textContent(), 'Preencha a senha nova.');
    assert.deepEqual(await caixas(), antes);
    await p.keyboard.press('Escape'); await fechou();

    await abre();
    assert.deepEqual(await p.evaluate(() => [document.getElementById('s-atual').value, document.getElementById('senha-msg').textContent, document.querySelectorAll('#senha-form [aria-invalid]').length]), ['', '', 0]);
    // Arrastar de dentro para fora não fecha; clicar fora fecha.
    await p.mouse.move(j.x + 40, j.y + 120); await p.mouse.down(); await p.mouse.move(4, 4); await p.mouse.up();
    assert.equal(await p.locator('#senha-janela').evaluate(e => e.open), true);
    await p.mouse.click(4, 4); await fechou();

    await abre(); await p.click('#senha-cancelar'); await fechou();
  });
}

test('a página não rola para o lado, a 390 e a 1909x820', sem, async t => {
  for (const [largura, altura] of [[390, 844], [1909, 820]]) {
    const { p } = await abrir(t, { largura, altura });
    await p.waitForSelector('#semana:not([hidden])');
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${largura}`);
  }
});
