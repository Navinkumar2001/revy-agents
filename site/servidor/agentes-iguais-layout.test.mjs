// Agentes iguais, decisões 3 e 6. "Aprende com você": a chave aparece e grava igual no Desenvolvedor e na Prospecção.
// Seletor: todo agente escolhe o modelo do mesmo jeito. Um agente de id inventado de cada tipo (comum,
// com esteira, de Prospecção) abre o mesmo seletor, com a mesma lista vinda do servidor (`seletores` em /api/agente): os
// mesmos nomes, na mesma ordem, sem nome de motor. Só o valor por baixo (o motor) e o que vem marcado mudam com o tipo.
// Servidor real, Claude Code falso. Fotos: SELETOR_FOTOS=<pasta> (1440 e 390, claro e escuro).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { encontrarChrome } from '../../ops/arquivos/arquivos.mjs';
import { criarServidor } from './server.mjs';
import { criarAgente } from './agente.mjs';
import { arquivoPessoas } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';
import { AVISO_SEM_CHAVE_DOS_DOIS } from '../../ops/agente/modelo.mjs';

const CHROME = encontrarChrome();
const FOTOS = process.env.SELETOR_FOTOS;
const sem = { skip: !CHROME, timeout: 90_000 };
const NOMES = ['DeepSeek', 'Ember', 'Claude'];
const COMUM = 'zq-comum-41', DEV = 'zq-dev-52', VENDE = 'zq-vende-63';
// O Novo pedido do agente com esteira pede as opções à parte; aqui elas mandam só o Claude, para provar que a lista do seletor
// vem do seletor do servidor (uma lista só), não desta rota.
const OPCOES = { modelos: [{ ref: 'claude-code', nome: 'Claude', esforcos: ['low', 'medium', 'high', 'xhigh', 'max'], padrao: 'high' }], contas: [], padrao: { modelo: 'claude-code', esforco: 'high' } };

async function subir(t, { env = { OPENCODE_API_KEY: 'k' }, login = 'logado' } = {}) {
  const raiz = await mkdtemp(join(tmpdir(), 'seletor-igual-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ claudeSemTerminal: true, modulos: { desenvolvedor: true, prospeccao: true } }));
  const base = { personagem: 'trabalho', instrucoes: '', contas: [], criadoEm: '2026-12-01T00:00:00Z' };
  await writeFile(join(raiz, 'config', 'agentes.json'), JSON.stringify({ agentes: {
    [COMUM]: { ...base, nome: 'Zq Comum', faz: 'Organiza a semana' },
    [DEV]: { ...base, nome: 'Zq Dev', faz: 'Do pedido à PR', esteira: { etapas: { grill: true, produto: true, dev: true } } },
    [VENDE]: { ...base, personagem: 'prospeccao', nome: 'Zq Vende', faz: 'Acha lojas e puxa conversa', prospeccao: {} },
  } }));
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true } }));
  definirSenha(raiz, 'ana', 'senha-da-ana-123');
  const claudeCode = {
    estado: async () => ({ estado: login, dica: '' }), contas: async () => [], enviar: async () => ({ mensagem: 'feito', custo: null, modelo: 'claude-code', uso: null }),
    escrita: () => false, navegador: () => 'nenhum', listarNavegadores: async () => [], andamento: () => [], cancelar: () => true, falhas: () => [],
  };
  const conversas = { donaDe: async () => 'ana', daPessoa: async () => null, registrar: async () => ({}), salvar: async (q, c) => ({ id: c.id, quando: new Date().toISOString() }), listar: async () => [], ocultar: async () => ({ ocultas: 0 }) };
  const s = criarServidor({ raiz, senha: 'x', env, agente: criarAgente({ raiz, env }), claudeCode, conversas, sincronizar: () => ({ status: 'ok' }), pausaSync: 0, uso: { listar: async () => [] }, push: { avisar: async () => ({}), chavePublica: () => 'k' } });
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
  t.after(() => new Promise((ok) => { s.closeAllConnections?.(); s.close(ok); }));
  return `http://127.0.0.1:${s.address().port}`;
}

let navegador;
test.after(async () => { await navegador?.close(); });
async function abrir(t, caminho, { tema = 'light', largura = 1440, altura = 900, env, login } = {}) {
  const url = await subir(t, { ...(env && { env }), ...(login && { login }) });
  const e = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'ana', senha: 'senha-da-ana-123' }) });
  const [nome, valor] = e.headers.get('set-cookie').split(';')[0].split('=');
  navegador ??= await chromium.launch({ executablePath: CHROME, headless: true });
  const ctx = await navegador.newContext({ viewport: { width: largura, height: altura }, locale: 'pt-BR', reducedMotion: 'reduce', colorScheme: tema });
  t.after(() => ctx.close());
  await ctx.addInitScript((x) => { localStorage.setItem('revy-tema', x); }, tema);
  await ctx.addCookies([{ name: nome, value: valor, url }]);
  const p = await ctx.newPage();
  const erros = [];
  p.on('pageerror', (x) => erros.push(x.message));
  await p.route('**/api/esteira/**', (rota) => rota.fulfill({ contentType: 'application/json', body: JSON.stringify(new URL(rota.request().url()).pathname === '/api/esteira/opcoes' ? OPCOES : { cards: [] }) }));
  const salvos = [];
  await p.route('**/api/agentes/salvar', (r) => { salvos.push(r.request().postDataJSON()); r.fulfill({ json: { id: r.request().postDataJSON().id } }); });
  await p.goto(url + caminho);
  if (caminho.startsWith('/agente?')) { await p.waitForSelector('.agente-form [data-af=nome]'); return { p, erros, salvos }; }
  await p.locator('#workspace:not(.carregando)').waitFor();
  await p.locator('#escolher-modelo option').first().waitFor({ state: 'attached' });
  await p.waitForTimeout(300);
  return { p, erros, salvos, url };
}
const abrirSeletor = async (p) => { if ((await p.locator('#seletor').getAttribute('aria-expanded')) !== 'true') await p.locator('#seletor').click(); await p.locator('#menu-modelo').waitFor({ state: 'visible' }); };
const semMotor = (t) => assert.doesNotMatch(t.join(' '), /claude code|openclaw|opencode|gateway|terminal/i);

test('o mesmo seletor em agentes inventados de cada tipo: mesmos nomes e ordem, sem motor; o valor e o marcado vêm do tipo', sem, async (t) => {
  const casos = [
    [COMUM, ['opencode-go/deepseek-v4.1-flash', 'opencode-go/muse-ember-1.1', 'claude-code'], 'opencode-go/deepseek-v4.1-flash'],
    [DEV, ['claude-code-deepseek', 'claude-code-ember', 'claude-code'], 'claude-code'],
    [VENDE, ['claude-code-deepseek', 'claude-code-ember', 'claude-code'], 'claude-code-deepseek'],
  ];
  for (const [id, valores, marcado] of casos) {
    const { p, erros } = await abrir(t, `/conversa?agente=${id}`);
    assert.deepEqual(await p.locator('#escolher-modelo option').allInnerTexts(), NOMES, id);
    assert.deepEqual(await p.locator('#escolher-modelo option').evaluateAll((os) => os.map((o) => o.value)), valores, `${id}: o motor por baixo continua o de antes`);
    assert.equal(await p.locator('#escolher-modelo').inputValue(), marcado, id);
    await abrirSeletor(p);
    assert.deepEqual(await p.locator('#lista-modelos .cv-menu-texto b').allInnerTexts(), NOMES, `${id}: o menu mostra os mesmos nomes`);
    // Os esforços do menu usam os mesmos nomes em todo agente.
    const esforcos = await p.locator('#lista-esforcos [data-esforco]').allInnerTexts();
    assert.ok(esforcos.length > 0 && esforcos.every((e) => /^(Sem raciocínio|Mínimo|Baixo|Médio|Alto|Muito alto|Máximo)$/.test(e)), `${id}: ${esforcos}`);
    semMotor([await p.locator('#menu-modelo').innerText(), await p.locator('#seletor').getAttribute('aria-label'), await p.locator('#agente-motivo').innerText()]);
    await p.keyboard.press('Escape');
    assert.deepEqual(erros, [], id);
  }
});

test('versões do Claude em cada tipo de agente: a de fábrica marcada, trocar mantém o menu e o esforço, e outro aparelho lembra', sem, async (t) => {
  for (const id of [COMUM, DEV, VENDE]) for (const largura of [1440, 390]) {
    const { p, erros, url } = await abrir(t, `/conversa?agente=${id}`, { largura, altura: 900 });
    const versoes = () => p.locator('#lista-versoes [role=radio]').evaluateAll((l) => l.map((b) => [b.textContent, b.getAttribute('aria-checked')]));
    const menuAberto = () => p.locator('#menu-modelo').isVisible();
    await abrirSeletor(p);
    await p.locator('#lista-modelos [data-modelo^="opencode-go/deepseek"], #lista-modelos [data-modelo="claude-code-deepseek"]').click();
    assert.equal(await p.locator('#lista-versoes').isVisible(), false, `${id}: DeepSeek não tem versões`);
    await p.locator('#lista-modelos [data-modelo="claude-code"]').click();
    assert.equal(await menuAberto(), true, `${id}: tocar em Claude não fecha o menu`);
    assert.deepEqual(await versoes(), [['Opus', 'true'], ['Sonnet', 'false'], ['Haiku', 'false'], ['Fable', 'false']], id);
    await p.locator('#lista-esforcos [data-esforco="max"]').click(); // o esforço fecha o menu, como antes
    await abrirSeletor(p);
    await p.locator('#lista-versoes [data-versao="claude-code:haiku"]').click();
    assert.equal(await menuAberto(), true, `${id}: tocar na versão não fecha o menu`);
    assert.deepEqual((await versoes()).filter(([, v]) => v === 'true'), [['Haiku', 'true']]);
    assert.equal(await p.locator('#lista-esforcos [aria-checked=true]').getAttribute('data-esforco'), 'max', `${id}: o esforço não muda`);
    // O botão do campo: inteiro, sem cortar nem rolar a página; no celular, sem o esforço.
    const botao = p.locator('#seletor');
    assert.equal((await botao.innerText()).replace(/\s+/g, ' ').trim(), largura === 390 ? 'Claude Haiku' : 'Claude Haiku · Máximo', id);
    assert.match(await botao.getAttribute('aria-label'), /^Modelo e esforço: Claude Haiku, máximo/);
    assert.ok(await p.locator('.cv-seletor-nome').evaluate((e) => e.scrollWidth <= e.clientWidth), `${id} ${largura}: o nome não é cortado`);
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await p.waitForFunction(async (qual) => (await (await fetch('/api/perfil')).json()).escolhas?.[qual]?.modelo === 'claude-code:haiku', id);
    const ctx = await navegador.newContext({ viewport: { width: 1440, height: 900 }, locale: 'pt-BR', reducedMotion: 'reduce' }); t.after(() => ctx.close());
    await ctx.addCookies(await p.context().cookies());
    const outro = await ctx.newPage(); await outro.route('**/api/esteira/**', (rota) => rota.fulfill({ json: rota.request().url().endsWith('/opcoes') ? OPCOES : { cards: [] } }));
    await outro.goto(`${url}/conversa?agente=${id}`);
    await outro.waitForFunction(() => /Claude Haiku, máximo/.test(document.querySelector('#seletor').getAttribute('aria-label')));
    assert.deepEqual(erros, [], id);
    await p.context().close(); await ctx.close();
  }
});

test('BRAIN_CLAUDE_MODELO fora das quatro: nenhuma versão vem marcada e o botão diz só Claude', sem, async (t) => {
  const { p } = await abrir(t, `/conversa?agente=${DEV}`, { env: { OPENCODE_API_KEY: 'k', BRAIN_CLAUDE_MODELO: 'conta' } });
  await abrirSeletor(p);
  assert.equal(await p.locator('#lista-versoes [role=radio]').count(), 4);
  assert.equal(await p.locator('#lista-versoes [aria-checked=true]').count(), 0);
  assert.equal(await p.locator('.cv-seletor-nome').textContent(), 'Claude');
});

test('sem a chave do DeepSeek: em todo tipo DeepSeek e Ember aparecem apagados com o mesmo aviso, e o marcado é o Claude', sem, async (t) => {
  for (const id of [COMUM, DEV, VENDE]) {
    const { p, erros } = await abrir(t, `/conversa?agente=${id}`, { env: {} });
    assert.deepEqual(await p.locator('#escolher-modelo option').evaluateAll((os) => os.map((o) => [o.text, o.disabled])), [['DeepSeek', true], ['Ember', true], ['Claude', false]], id);
    assert.equal(await p.locator('#escolher-modelo').inputValue(), 'claude-code', id);
    await abrirSeletor(p);
    assert.deepEqual(await p.locator('#lista-modelos .cv-menu-aviso').allInnerTexts(), [AVISO_SEM_CHAVE_DOS_DOIS], id);
    assert.equal(await p.locator('#lista-modelos [aria-disabled=true]').count(), 2, id);
    await p.keyboard.press('Escape');
    assert.deepEqual(erros, [], id);
  }
});

test('Claude sem login: aparece apagado com o aviso do login em todo tipo; o que roda segue marcado', sem, async (t) => {
  for (const id of [COMUM, DEV, VENDE]) {
    const { p, erros } = await abrir(t, `/conversa?agente=${id}`, { login: 'expirou' });
    const claude = p.locator('#lista-modelos [data-modelo="claude-code"]');
    await abrirSeletor(p);
    assert.equal(await claude.getAttribute('aria-disabled'), 'true', id);
    assert.match(await claude.locator('.cv-menu-aviso').innerText(), /login do Claude expirou/, id);
    assert.notEqual(await p.locator('#escolher-modelo').inputValue(), 'claude-code', `${id}: abre num que roda`);
    await p.keyboard.press('Escape');
    assert.deepEqual(erros, [], id);
  }
});

test('fotos: o seletor aberto em cada tipo, 1440 e 390, claro e escuro', { ...sem, skip: !CHROME || !FOTOS }, async (t) => {
  mkdirSync(FOTOS, { recursive: true });
  for (const tema of ['light', 'dark']) for (const [largura, altura] of [[1440, 900], [390, 844]]) for (const [id, nome] of [[COMUM, 'comum'], [DEV, 'desenvolvedor'], [VENDE, 'prospeccao']]) {
    const { p } = await abrir(t, `/conversa?agente=${id}`, { tema, largura, altura });
    await abrirSeletor(p);
    const caixa = await p.locator('#menu-modelo').boundingBox();
    assert.ok(caixa.x >= 0 && caixa.x + caixa.width <= largura, `${nome} ${largura}: o menu cabe na tela`);
    await p.screenshot({ path: join(FOTOS, `seletor-${nome}-${largura}-${tema === 'light' ? 'claro' : 'escuro'}.png`) });
  }
});

test('"Aprende com você" no Desenvolvedor e na Prospecção de id inventado: a chave aparece desligada, liga e o Salvar manda aprende: true sem perder o bloco do tipo', sem, async (t) => {
  for (const [id, bloco] of [[DEV, 'esteira'], [VENDE, 'prospeccao']]) for (const tema of ['light', 'dark']) {
    const { p, erros, salvos } = await abrir(t, `/agente?id=${id}`, { tema });
    const chave = p.locator('[data-aprende]');
    assert.equal(await p.locator('[data-af="aprende-bloco"]').isVisible(), true, id);
    assert.equal(await chave.getAttribute('aria-checked'), 'false', `${id}: quem já existe começa desligado; o dono decide`);
    await chave.click();
    assert.equal(await chave.getAttribute('aria-checked'), 'true');
    if (FOTOS) { mkdirSync(FOTOS, { recursive: true }); await p.locator('.af-aprende').scrollIntoViewIfNeeded(); await p.waitForTimeout(400); await p.screenshot({ path: join(FOTOS, `aprende-${bloco}-1440-${tema === 'light' ? 'claro' : 'escuro'}.png`) }); }
    await p.locator('#salvar').click();
    await p.locator('.toast').getByText(/Salvo/).waitFor();
    assert.equal(salvos.at(-1).dados.aprende, true, id);
    assert.ok(salvos.at(-1).dados[bloco], `${id}: o bloco ${bloco} vai junto, como antes`);
    assert.deepEqual(erros, [], id);
  }
});

test('fotos: modelo apagado com aviso (sem chave e sem login), 1440 e 390, claro e escuro', { ...sem, skip: !CHROME || !FOTOS }, async (t) => {
  mkdirSync(FOTOS, { recursive: true });
  for (const tema of ['light', 'dark']) for (const [largura, altura] of [[1440, 900], [390, 844]]) for (const [id, nome, extra] of [[COMUM, 'sem-chave-comum', { env: {} }], [DEV, 'sem-login-desenvolvedor', { login: 'expirou' }]]) {
    const { p } = await abrir(t, `/conversa?agente=${id}`, { tema, largura, altura, ...extra });
    await abrirSeletor(p);
    const caixa = await p.locator('#menu-modelo').boundingBox();
    assert.ok(caixa.x >= 0 && caixa.x + caixa.width <= largura, `${nome} ${largura}: o menu cabe na tela`);
    await p.screenshot({ path: join(FOTOS, `apagado-${nome}-${largura}-${tema === 'light' ? 'claro' : 'escuro'}.png`) });
  }
});
