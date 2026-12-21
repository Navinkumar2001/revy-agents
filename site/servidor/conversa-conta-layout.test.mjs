// O seletor de conta do Claude na Conversa: só com o Claude Code e o módulo ligado, a skill do chip leva à conta padrão
// dela, a escolha à mão ganha e vai no envio; 1440 e 390 px sem rolagem lateral. Servidor real, Claude Code falso.
// Fotos: CONTAS_FOTOS=<pasta>.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { encontrarChrome } from '../../ops/arquivos/arquivos.mjs';
import { criarServidor } from './server.mjs';
import { arquivoPessoas } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';

// O seletor único do campo (seletor-modelo.mjs): os <select> viraram estado escondido; escolher é abrir o menu e tocar.
const abrirSeletor = async (p) => { if ((await p.locator('#seletor').getAttribute('aria-expanded')) !== 'true') await p.locator('#seletor').click(); await p.locator('#menu-modelo').waitFor({ state: 'visible' }); };
const escolherNoMenu = async (p, tipo, valor) => {
  await abrirSeletor(p); await p.locator(`#menu-modelo [data-${tipo}="${valor}"]`).click();
  if ((await p.locator('#seletor').getAttribute('aria-expanded')) === 'true') await p.keyboard.press('Escape');
};
const escolherConta = async (p, valor) => { await abrirSeletor(p); await p.locator('#escolher-conta').selectOption(valor); await p.keyboard.press('Escape'); };
const CHROME = encontrarChrome();
const FOTOS = process.env.CONTAS_FOTOS;
const sem = { skip: !CHROME, timeout: 90_000 };
const T = Date.parse('2026-12-07T15:00:00Z');
const LIMITES = { janelas: { cincoHoras: { uso: 0.34, renovaEm: T + 3_600_000 }, seteDias: { uso: 0.65, renovaEm: T + 86_400_000 } }, lidoEm: T };

async function subir(t, { modulos }) {
  const raiz = await mkdtemp(join(tmpdir(), 'conversa-conta-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos }));
  await writeFile(join(raiz, 'config', 'contas-claude.json'), JSON.stringify({ padrao: 'pessoal', contas: [{ nome: 'pessoal' }, { nome: 'trabalho' }] }));
  await mkdir(join(raiz, 'Skills', 'relatorio'), { recursive: true });
  await writeFile(join(raiz, 'Skills', 'relatorio', 'SKILL.md'), '---\nname: relatorio\ndescription: Relatório do trabalho\nconta-claude: trabalho\n---\n\n# Relatório\n');
  await writeFile(join(raiz, 'SKILLS.md'), ['| Skill | Faz |', '|---|---|', '| `relatorio` | Relatório do trabalho |', ''].join('\n'));
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true } }));
  definirSenha(raiz, 'ana', 'senha-da-ana-123');
  const envios = [];
  const claudeCode = {
    estado: async () => ({ estado: 'logado', dica: '' }),
    contas: async () => [{ nome: 'pessoal', estado: 'logado', dica: '', limites: LIMITES }, { nome: 'trabalho', estado: 'logado', dica: '', limites: null }],
    enviar: async (a) => { envios.push(a); return { mensagem: 'feito', custo: null, modelo: 'claude-code', uso: null, conta: a.conta }; },
    escrita: () => false, navegador: () => 'nenhum', listarNavegadores: async () => [], andamento: () => null, cancelar: () => true, falhas: () => [],
  };
  const agente = { estado: () => ({ dono: 'ana', disponivel: true }), andamento: () => [], falhas: () => [], cancelar: () => true };
  const conversas = { donaDe: async () => 'ana', registrar: async () => ({}), listar: async () => [], salvar: async (q, c) => ({ id: c.id, quando: new Date(T).toISOString() }) };
  const s = criarServidor({ raiz, senha: 'x', agora: () => T, env: {}, agente, claudeCode, conversas, sincronizar: () => ({ status: 'ok' }), pausaSync: 0, uso: { listar: async () => [] }, push: { avisar: async () => ({}), chavePublica: () => 'k' } });
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok)); t.after(() => { s.closeAllConnections(); return new Promise((ok) => s.close(ok)); });
  return { url: `http://127.0.0.1:${s.address().port}`, envios };
}
let navegador;
test.after(async () => { await navegador?.close(); });
async function abrir(t, { modulos = { contasClaude: true }, largura = 1440 } = {}) {
  const srv = await subir(t, { modulos });
  const e = await fetch(srv.url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'ana', senha: 'senha-da-ana-123' }) });
  const [nome, valor] = e.headers.get('set-cookie').split(';')[0].split('=');
  navegador ??= await chromium.launch({ executablePath: CHROME, headless: true });
  const ctx = await navegador.newContext({ viewport: { width: largura, height: 900 }, locale: 'pt-BR', reducedMotion: 'reduce' });
  t.after(() => ctx.close());
  await ctx.addCookies([{ name: nome, value: valor, url: srv.url }]);
  const p = await ctx.newPage();
  const erros = []; p.on('pageerror', (e) => erros.push(e.message));
  await p.goto(srv.url + '/conversa');
  await p.locator('#escolher-modelo option[value="claude-code"]').waitFor({ state: 'attached' });
  await escolherNoMenu(p, 'modelo', 'claude-code');
  return { ...srv, p, erros };
}
const semRolagem = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
const foto = async (p, nome) => { if (!FOTOS) return; mkdirSync(FOTOS, { recursive: true }); await p.screenshot({ path: join(FOTOS, nome) }); };

test('desligado: o seletor de conta não aparece e o envio não leva conta', sem, async (t) => {
  const r = await abrir(t, { modulos: {} });
  await r.p.locator('#seletor').waitFor();
  await abrirSeletor(r.p);
  assert.equal(await r.p.locator('#cc-conta').isVisible(), false);
  await r.p.keyboard.press('Escape');
  await r.p.locator('#pedido').fill('oi');
  await r.p.locator('#enviar').click();
  await r.p.waitForFunction(() => document.querySelector('#conversa').textContent.includes('feito'));
  assert.equal(r.envios[0].conta, 'pessoal');
  assert.deepEqual(r.erros, []);
});

for (const largura of [1440, 390]) {
  test(`ligado a ${largura} px: padrão pessoal com o uso, a skill leva à trabalho, a escolha à mão vai no envio`, sem, async (t) => {
    const r = await abrir(t, { largura });
    const sel = r.p.locator('#escolher-conta');
    await r.p.locator('#cc-conta:not([hidden])').waitFor({ state: 'attached' });
    await abrirSeletor(r.p);
    assert.equal(await sel.inputValue(), 'pessoal');
    assert.deepEqual(await sel.locator('option').allTextContents(), ['pessoal · 5 horas: 34% usado · semana: 65% usado', 'trabalho']);
    assert.ok(await semRolagem(r.p));
    await foto(r.p, `conversa-conta-${largura}.png`);
    await r.p.keyboard.press('Escape');
    // A skill com conta-claude leva o seletor para a conta dela.
    await r.p.locator('#pedido').fill('/relat');
    await r.p.locator('#slash').waitFor();
    await r.p.keyboard.press('Enter');
    await r.p.waitForFunction(() => document.querySelector('#escolher-conta').value === 'trabalho');
    // A escolha à mão ganha da skill e é a que vai no envio.
    await escolherConta(r.p, 'pessoal');
    await r.p.locator('#pedido').fill('faça o relatório');
    await r.p.locator('#enviar').click();
    await r.p.waitForFunction(() => document.querySelector('#conversa').textContent.includes('feito'));
    assert.equal(r.envios[0].conta, 'pessoal');
    assert.equal(await sel.inputValue(), 'pessoal');
    assert.deepEqual(r.erros, []);
  });
}

test('a conta da skill vale no envio mesmo com o chip sumindo, e a conversa fica nela', sem, async (t) => {
  const r = await abrir(t);
  await r.p.locator('#cc-conta:not([hidden])').waitFor({ state: 'attached' });
  await r.p.locator('#pedido').fill('/relat');
  await r.p.locator('#slash').waitFor();
  await r.p.keyboard.press('Enter');
  await r.p.locator('#pedido').fill('faça o relatório');
  await r.p.locator('#enviar').click();
  await r.p.waitForFunction(() => document.querySelector('#conversa').textContent.includes('feito'));
  assert.equal(r.envios[0].conta, 'trabalho');
  assert.equal(await r.p.locator('#escolher-conta').inputValue(), 'trabalho');
});

test('o seletor lembra o último modelo do agente em outro aparelho; modelo que saiu cai no padrão', sem, async (t) => {
  const r = await abrir(t); // escolhe o Claude Code à mão: o servidor guarda por pessoa e agente
  await r.p.waitForFunction(async () => (await (await fetch('/api/perfil')).json()).escolhas?.revy?.modelo === 'claude-code');
  const cookies = await r.p.context().cookies();
  const outro = async () => { // "outro aparelho": contexto novo, sem o localStorage do primeiro
    const ctx = await navegador.newContext({ viewport: { width: 1440, height: 900 }, locale: 'pt-BR', reducedMotion: 'reduce' });
    t.after(() => ctx.close()); await ctx.addCookies(cookies);
    const p = await ctx.newPage(); await p.goto(r.url + '/conversa');
    await p.locator('#escolher-modelo option[value="claude-code"]').waitFor({ state: 'attached' });
    return p;
  };
  const p2 = await outro();
  assert.equal(await p2.locator('#escolher-modelo').inputValue(), 'claude-code');
  await foto(p2, 'conversa-lembrada-1440.png');
  // O modelo lembrado saiu do ar: vale o padrão do agente, não um valor vazio.
  await p2.evaluate(async () => { const { csrf } = await (await fetch('/api/agente')).json(); await fetch('/api/perfil/preferencias', { method: 'POST', headers: { 'content-type': 'application/json', 'x-painel-csrf': csrf }, body: JSON.stringify({ escolha: { agente: 'revy', modelo: 'modelo-que-saiu', esforco: null } }) }); });
  const p3 = await outro();
  assert.notEqual(await p3.locator('#escolher-modelo').inputValue(), 'modelo-que-saiu');
  assert.notEqual(await p3.locator('#escolher-modelo').inputValue(), '');
  assert.deepEqual(r.erros, []);
});
