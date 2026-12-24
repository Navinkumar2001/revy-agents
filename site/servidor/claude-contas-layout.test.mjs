// A seção "Contas do Claude" de Ajustes, Modelos, no navegador: só o dono com o módulo ligado, adicionar com link e código,
// remover com o segundo clique, 1440 e 390 px sem rolagem lateral. Servidor real, login e Claude falsos, nada de rede.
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
import { resumoDaConta } from '../publico/claude-contas.js';

const CHROME = encontrarChrome();
const FOTOS = process.env.CONTAS_FOTOS;
const sem = { skip: !CHROME, timeout: 90_000 };
const AGORA = Date.parse('2026-12-07T15:00:00Z'); // 12h em São Paulo
const LIMITES = { janelas: { cincoHoras: { uso: 0.34, renovaEm: Date.parse('2026-12-08T00:00:00Z') }, seteDias: { uso: 0.65, renovaEm: Date.parse('2026-12-11T22:00:00Z') } }, lidoEm: AGORA };

test('resumoDaConta: login, padrão e o uso das duas janelas; sem leitura diz sem dado', () => {
  const r = resumoDaConta({ nome: 'pessoal', estado: 'logado', limites: LIMITES }, { padrao: 'pessoal', agora: AGORA });
  assert.deepEqual({ ...r, janelas: r.janelas.map((j) => [j.id, j.uso, j.vencida]) }, { estado: 'logada', logada: true, padrao: true, janelas: [['sessao', 0.34, false], ['semana', 0.65, false]] });
  const t = resumoDaConta({ nome: 'trabalho', estado: 'qualquer', limites: null }, { padrao: 'pessoal', agora: AGORA });
  assert.deepEqual(t, { estado: 'login expirou', logada: false, padrao: false, janelas: [{ id: 'sessao' }, { id: 'semana' }] });
  // Sem o Claude Code instalado, o mesmo rótulo da bolinha da conversa, sem "binário".
  assert.equal(resumoDaConta({ nome: 'x', estado: 'ausente', limites: null }, { padrao: 'pessoal', agora: AGORA }).estado, 'não instalado');
});

async function subir(t, { modulos = { contasClaude: true } } = {}) {
  const raiz = await mkdtemp(join(tmpdir(), 'contas-perfil-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos }));
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true } }));
  definirSenha(raiz, 'ana', 'senha-da-ana-123');
  // `sozinhas`: contas cujo login termina sem código (o navegador alcançou o CLI, como no PC da pessoa).
  const logadas = new Set(['pessoal']), limites = { pessoal: LIMITES }, sozinhas = new Set();
  const { lerContas } = await import('../../ops/claude-code/contas.mjs');
  const claudeCode = {
    estado: async ({ conta = 'pessoal' } = {}) => ({ estado: logadas.has(conta) ? 'logado' : 'expirou', dica: '' }),
    contas: async () => lerContas(raiz).contas.map((c) => ({ nome: c.nome, estado: logadas.has(c.nome) ? 'logado' : 'expirou', limites: limites[c.nome] ?? null })),
    andamento: () => null, cancelar: () => true, listarNavegadores: () => [],
  };
  const loginClaude = {
    comecar: async (nome) => ({ url: `https://claude.ai/oauth/authorize?conta=${nome}` }),
    codigo: async (nome, codigo) => { if (codigo === 'codigo-certo-1') logadas.add(nome); return { ok: codigo === 'codigo-certo-1' }; },
    esperarFim: async (nome) => { await new Promise((ok) => setTimeout(ok, 150)); if (!sozinhas.has(nome)) return null; logadas.add(nome); return { ok: true }; },
    encerrar: () => {},
  };
  const conversas = { donaDe: async () => null, registrar: async () => ({}), listar: async () => [] };
  const s = criarServidor({ raiz, senha: 'x', agora: () => AGORA, env: {}, claudeCode, loginClaude, casaClaude: join(raiz, 'casa'), sincronizar: () => ({ status: 'ok' }), pausaSync: 0, uso: { listar: async () => [] }, conversas, push: { avisar: async () => ({}), chavePublica: () => 'k' } });
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok)); t.after(() => { s.closeAllConnections(); return new Promise((ok) => s.close(ok)); });
  return { raiz, sozinhas, url: `http://127.0.0.1:${s.address().port}` };
}
let navegador;
test.after(async () => { await navegador?.close(); });
async function abrir(t, { largura = 1440, altura = 900, rota = '/ajustes#modelos', ...opcoes } = {}) {
  const srv = await subir(t, opcoes);
  const e = await fetch(srv.url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'ana', senha: 'senha-da-ana-123' }) });
  const [nome, valor] = e.headers.get('set-cookie').split(';')[0].split('=');
  navegador ??= await chromium.launch({ executablePath: CHROME, headless: true });
  const ctx = await navegador.newContext({ viewport: { width: largura, height: altura }, locale: 'pt-BR', reducedMotion: 'reduce', timezoneId: 'America/Sao_Paulo' });
  t.after(() => ctx.close());
  await ctx.addCookies([{ name: nome, value: valor, url: srv.url }]);
  const p = await ctx.newPage();
  await p.clock.setFixedTime(AGORA);
  const pedidos = []; p.on('request', (r) => pedidos.push(new URL(r.url()).pathname));
  await p.goto(srv.url + rota);
  await p.locator('.aj-folha .aj-cartao, .aj-folha .cc-prov').first().waitFor();
  return { ...srv, p, pedidos };
}
const semRolagem = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
const foto = async (p, nome) => { if (!FOTOS) return; mkdirSync(FOTOS, { recursive: true }); await p.screenshot({ path: join(FOTOS, nome), fullPage: true }); };

test('desligado: Modelos mostra só o OpenCode', sem, async (t) => {
  const r = await abrir(t, { modulos: {} });
  await r.p.locator('#uso-opencode').waitFor();
  assert.equal(await r.p.locator('#contas-claude').count(), 0);
});

for (const largura of [1440, 390]) {
  test(`dono a ${largura} px: lista com uso, adicionar abre o link e o código loga; remover pede confirmação`, sem, async (t) => {
    const { p, raiz } = await abrir(t, { largura });
    const pessoal = p.locator('[data-conta="pessoal"]');
    await pessoal.waitFor();
    assert.match(await pessoal.innerText(), /5 horas\s*34%\s*Renova em/);
    assert.match(await pessoal.innerText(), /Semana\s*65%\s*Renova em/);
    assert.match(await p.locator('#uso-opencode').innerText(), /OpenCode Go[\s\S]*Conectar[\s\S]*Não conectado/, 'o OpenCode aparece mesmo sem chave');
    assert.doesNotMatch(await p.locator('#contas-claude, .contas-claude').first().textContent(), /VPS|Claude Code na/, 'sem VPS na explicação');
    assert.match(await pessoal.textContent(), /em uso/);
    assert.ok(await semRolagem(p));
    await foto(p, `perfil-contas-${largura}.png`);
    await p.locator('#cc-adicionar').click();
    await p.locator('#cc-nova-nome').fill('trabalho');
    await p.getByRole('button', { name: 'Criar e entrar' }).click();
    const trabalho = p.locator('[data-conta="trabalho"]');
    await trabalho.locator('a').waitFor();
    assert.equal(await trabalho.locator('a').getAttribute('href'), 'https://claude.ai/oauth/authorize?conta=trabalho');
    assert.match(await trabalho.textContent(), /ainda não entrou/);
    assert.ok(await semRolagem(p));
    await foto(p, `perfil-contas-login-${largura}.png`);
    await p.locator('#cc-codigo-trabalho').fill('codigo-certo-1');
    await trabalho.getByRole('button', { name: 'Confirmar' }).click();
    await p.waitForFunction(() => document.querySelector('[data-conta="trabalho"]').dataset.estado === 'logada');
    await p.locator('.toast', { hasText: 'Conta trabalho logada.' }).waitFor();
    assert.equal(await p.locator('#cc-msg').textContent(), '');
    const remover = trabalho.getByRole('button', { name: 'Remover' });
    await trabalho.locator('summary').click();
    await foto(p, `perfil-contas-menu-${largura}.png`);
    await remover.click();
    assert.equal(await p.locator('[data-conta="trabalho"]').count(), 1);
    await p.getByRole('button', { name: 'Remover mesmo?' }).click();
    await p.waitForFunction(() => !document.querySelector('[data-conta="trabalho"]'));
    const { lerContas } = await import('../../ops/claude-code/contas.mjs');
    assert.deepEqual(lerContas(raiz).contas.map((c) => c.nome), ['pessoal']);
  });
}

test('conta nova cujo login termina sozinho (no PC): a linha fica logada sem código nenhum', sem, async (t) => {
  const { p, sozinhas } = await abrir(t);
  await p.locator('#cc-adicionar').waitFor();
  await p.locator('#cc-adicionar').click();
  await p.locator('#cc-nova-nome').fill('trabalho');
  await p.getByRole('button', { name: 'Criar e entrar' }).click();
  const trabalho = p.locator('[data-conta="trabalho"]');
  await trabalho.locator('a').waitFor();
  assert.match(await trabalho.textContent(), /Se entrar direto, é só esperar/);
  assert.match(await trabalho.textContent(), /Se o navegador mostrar um código, cole aqui/);
  await foto(p, 'perfil-contas-esperando-1440.png');
  sozinhas.add('trabalho');
  await p.waitForFunction(() => document.querySelector('[data-conta="trabalho"]').dataset.estado === 'logada');
  await p.locator('.toast', { hasText: 'Conta trabalho logada.' }).waitFor();
  assert.equal(await p.locator('#cc-codigo-trabalho').count(), 0, 'o campo do código some');
  await foto(p, 'perfil-contas-logada-sozinha-1440.png');
});

test('nome fora da regra mostra o erro e não cria a conta', sem, async (t) => {
  const { p } = await abrir(t);
  await p.locator('#cc-adicionar').waitFor();
  await p.locator('#cc-adicionar').click();
  await p.locator('#cc-nova-nome').fill('Trabalho X');
  await p.getByRole('button', { name: 'Criar e entrar' }).click();
  await p.waitForFunction(() => document.querySelector('#cc-msg').classList.contains('erro'));
  assert.equal(await p.locator('[data-conta]').count(), 1);
});

for (const largura of [1440, 390]) {
  test(`Ajustes a ${largura} px: "Detalhes técnicos" nasce desligado, liga por pessoa e continua depois de recarregar`, sem, async (t) => {
    const { p } = await abrir(t, { largura, modulos: {}, rota: '/ajustes#geral' });
    const chave = p.locator('[data-a="tecnico"]');
    await chave.waitFor();
    assert.equal(await chave.getAttribute('aria-checked'), 'false');
    // O nome do interruptor é o título da linha: não há um segundo rótulo repetindo.
    assert.equal(await p.getByRole('switch', { name: 'Detalhes técnicos' }).count(), 1);
    assert.ok(await semRolagem(p));
    await chave.click();
    await p.waitForFunction(() => document.querySelector('[data-a="tecnico"]').getAttribute('aria-checked') === 'true');
    assert.equal(await p.evaluate(() => document.documentElement.dataset.tecnico), '1');
    assert.ok(await semRolagem(p));
    await foto(p, `perfil-tecnico-${largura}.png`);
    await p.reload(); await p.locator('[data-a="tecnico"]').waitFor();
    await p.waitForFunction(() => document.querySelector('[data-a="tecnico"]').getAttribute('aria-checked') === 'true');
    const perfil = await p.evaluate(async () => (await fetch('/api/perfil')).json());
    assert.equal(perfil.tecnico, true);
  });
}
