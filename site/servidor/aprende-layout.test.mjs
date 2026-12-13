// "Aprende com você" na tela: /memoria com as preferências da pessoa e de cada agente (1440 claro e escuro, 390 escuro, sem rolagem lateral,
// editar e esquecer) e a linha "Anotei" na conversa (uma vez só, também depois de recarregar, nos dois motores). Servidor real.
// Fotos: AGENTE_FOTOS=<pasta>.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { encontrarChrome } from '../../ops/arquivos/arquivos.mjs';
import { criarServidor } from './server.mjs';
import { arquivoAgentes, arquivoPessoas } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';
import { registrarPasso } from '../../ops/agente/passos.mjs';

const CHROME = encontrarChrome();
const FOTOS = process.env.AGENTE_FOTOS;
const sem = { skip: !CHROME, timeout: 90_000 };
const T = Date.parse('2026-12-13T15:00:00Z');
const ID = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
let navegador;
test.after(async () => { await navegador?.close(); });
const foto = async (p, nome) => { if (!FOTOS) return; mkdirSync(FOTOS, { recursive: true }); await p.screenshot({ path: join(FOTOS, nome) }); };
const passoAnotei = (anotei) => ({ rotulo: 'Anotando uma preferência', ms: 12, ok: true, detalhe: anotei, anotei });
const BANCO = [
  { id: ID(1), titulo: 'Com a linha', agente: 'financas', mensagens: [{ role: 'user', texto: 'sem emoji, por favor' }, { role: 'assistant', texto: 'Combinado.', passos: [passoAnotei('prefere resposta curta e sem emoji')] }] },
  { id: ID(2), titulo: 'O modelo já escreveu', agente: 'financas', mensagens: [{ role: 'user', texto: 'resposta curta' }, { role: 'assistant', texto: 'Certo.\n\nAnotei: prefere resposta curta.', passos: [passoAnotei('prefere resposta curta')] }] },
  { id: ID(3), titulo: 'Sem anotação', agente: 'financas', mensagens: [{ role: 'user', texto: 'oi' }, { role: 'assistant', texto: 'Oi.', passos: [{ rotulo: 'Lendo as anotações', ms: 3, ok: true }] }] },
];

async function subir(t, { largura = 1440, altura = 900, escuro = false, caminho = '/memoria', enviar } = {}) {
  const raiz = await mkdtemp(join(tmpdir(), 'aprende-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  for (const d of ['config', 'estado/openclaw', 'Projects', 'Spaces', 'privado/ana/agentes/financas', 'privado/ana/agentes/agenda', 'privado/ana/agentes/vendas']) await mkdir(join(raiz, d), { recursive: true });
  await writeFile(join(raiz, '.env'), '');
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ nome: 'Casa Teste', modulos: {} }));
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true } }));
  const ficha = (nome, personagem) => ({ nome, personagem, faz: 'Ajuda.', instrucoes: '', contas: [], criadoEm: '2026-12-01T00:00:00Z' });
  await writeFile(arquivoAgentes(raiz), JSON.stringify({ agentes: { revy: { nome: 'Revy', personagem: 'revy', contas: 'todas', aprende: true }, financas: { ...ficha('Finanças', 'financas'), aprende: true }, agenda: ficha('Agenda', 'agenda'), vendas: { ...ficha('Vendas', 'vendas'), aprende: true } } }));
  await writeFile(join(raiz, 'privado/ana/MEMORY.md'), '# MEMORY.md\n\n- 2026-12-02: sem emoji nas respostas\n- 2026-12-09: respostas curtas, no máximo cinco linhas\n- 2026-12-12: valores sempre em reais, com centavos\n');
  await writeFile(join(raiz, 'privado/ana/agentes/financas/MEMORY.md'), '# MEMORY.md\n\n- 2026-12-05: fecha o mês no dia 28, não no dia 30\n- 2026-12-11: mostra a tabela antes do resumo\n');
  await writeFile(join(raiz, 'privado/ana/agentes/vendas/MEMORY.md'), '# MEMORY.md\n\n- 2026-12-10: compara sempre com a semana anterior\n');
  definirSenha(raiz, 'ana', 'senha-da-ana-123');
  const estado = join(raiz, 'estado', 'openclaw');
  const agente = { estado: () => ({ dono: 'ana', disponivel: true }), andamento: () => [], falhas: () => [], cancelar: () => true,
    enviar: async (a) => { await enviar?.(a, estado); return { mensagem: 'Feito.', custo: null, modelo: a.escolha?.modelo, uso: null }; } };
  const salvas = [];
  const conversas = { ocultar: async () => ({ ocultas: 0 }), donaDe: async () => 'ana', daPessoa: async (id) => { const g = BANCO.find((x) => x.id === id); return g ? { id: g.id, agente: g.agente ?? null } : { id, agente: 'financas' }; }, registrar: async () => ({}),
    salvar: async (q, c) => { salvas.push(c); return { id: c.id, quando: new Date(T).toISOString() }; },
    listar: async (q, o = {}) => (o.agente === 'financas' ? BANCO : []).map((c) => ({ ...c, quando: new Date(T).toISOString() })) };
  const commits = [];
  const s = criarServidor({ raiz, senha: 'x', agora: () => T, env: { OPENCODE_API_KEY: 'k' }, agente, conversas, estadoOpenClaw: estado, sincronizar: (o) => { commits.push(o.apenas); return { status: 'ok' }; }, pausaSync: 0 });
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
  t.after(() => new Promise((ok) => { s.closeAllConnections?.(); s.close(ok); }));
  const url = `http://127.0.0.1:${s.address().port}`;
  const e = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'ana', senha: 'senha-da-ana-123' }) });
  const [nome, valor] = e.headers.get('set-cookie').split(';')[0].split('=');
  navegador ??= await chromium.launch({ executablePath: CHROME, headless: true });
  const ctx = await navegador.newContext({ viewport: { width: largura, height: altura }, locale: 'pt-BR', reducedMotion: 'reduce', timezoneId: 'America/Sao_Paulo' });
  t.after(() => ctx.close());
  await ctx.addCookies([{ name: nome, value: valor, url }]);
  if (escuro) await ctx.addInitScript(() => { localStorage.setItem('revy-tema', 'dark'); });
  const p = await ctx.newPage();
  const erros = [], posts = [];
  p.on('pageerror', (x) => erros.push(x.message));
  p.on('request', (r) => { if (r.method() === 'POST') posts.push({ url: new URL(r.url()).pathname, corpo: JSON.parse(r.postData() || '{}') }); });
  await p.goto(url + caminho);
  return { p, raiz, erros, posts, salvas, commits, url, estado };
}
const semRolagem = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

test('memória: as preferências da pessoa e as de cada agente, com rosto e títulos claros, sem agente que não anotou', sem, async (t) => {
  const r = await subir(t);
  await r.p.locator('#mem-grupos .mem-grupo').first().waitFor();
  const titulos = await r.p.locator('#mem-grupos h3').allTextContents();
  assert.deepEqual(titulos, ['O que lembro', 'Suas preferências', 'O que o Finanças aprendeu', 'O que o Vendas aprendeu']);
  assert.equal(await r.p.locator('.mem-agente .ag-av').count(), 2);
  assert.equal(await r.p.locator('.mem-agente .ag-av').first().evaluate((e) => e.getBoundingClientRect().width), 28);
  const prefs = r.p.locator('.mem-grupo').filter({ hasText: 'Suas preferências' }).locator('.mem-texto');
  assert.deepEqual(await prefs.allTextContents(), ['valores sempre em reais, com centavos', 'respostas curtas, no máximo cinco linhas', 'sem emoji nas respostas']);
  assert.equal(await r.p.locator('.mem-agente').first().locator('.mem-texto').count(), 2);
  assert.ok(await semRolagem(r.p));
  await foto(r.p, 'aprende-memoria-1440-claro.png');
  assert.deepEqual(r.erros, []);
});

test('memória: editar e esquecer valem em cada agente e nas preferências, e escrevem no arquivo certo', sem, async (t) => {
  const r = await subir(t);
  const fin = r.p.locator('.mem-agente').first();
  await fin.locator('.mem-item').first().locator('.mem-bt', { hasText: 'Editar' }).click();
  await fin.locator('.mem-edita').fill('fecha o mês no dia 27');
  await fin.locator('.mem-edita').press('Enter');
  await fin.locator('.mem-texto', { hasText: 'dia 27' }).waitFor();
  const arq = await readFile(join(r.raiz, 'privado/ana/agentes/financas/MEMORY.md'), 'utf8');
  assert.match(arq, /^- 2026-12-11: fecha o mês no dia 27$/m);
  assert.deepEqual(r.commits.at(-1), ['privado/ana/agentes/financas/MEMORY.md']);
  // Esquecer a única anotação do Vendas: some na hora e, passado o aviso, o agente sai da lista.
  const vendas = r.p.locator('.mem-agente').nth(1);
  await vendas.locator('.mem-bt', { hasText: 'Esquecer' }).click();
  await r.p.waitForFunction(() => document.querySelectorAll('.mem-agente').length === 1, null, { timeout: 15_000 });
  assert.doesNotMatch(await readFile(join(r.raiz, 'privado/ana/agentes/vendas/MEMORY.md'), 'utf8'), /semana anterior/);
  const geral = r.p.locator('.mem-grupo').filter({ hasText: 'Suas preferências' });
  await geral.locator('.mem-item').first().locator('.mem-bt', { hasText: 'Esquecer' }).click();
  await r.p.waitForFunction(() => [...document.querySelectorAll('.mem-grupo')].find((g) => g.querySelector('h3')?.textContent === 'Suas preferências')?.querySelectorAll('.mem-item:not([hidden])').length === 2, null, { timeout: 15_000 });
  await r.p.waitForTimeout(6500);
  assert.doesNotMatch(await readFile(join(r.raiz, 'privado/ana/MEMORY.md'), 'utf8'), /centavos/);
});

for (const [nome, largura, escuro] of [['1440-escuro', 1440, true], ['390-escuro', 390, true]]) {
  test(`memória a ${nome}: sem rolagem lateral e com os agentes separados`, sem, async (t) => {
    const r = await subir(t, { largura, altura: largura > 700 ? 900 : 844, escuro });
    await r.p.locator('#mem-grupos .mem-grupo').first().waitFor();
    assert.ok(await semRolagem(r.p));
    await r.p.locator('.mem-agente').first().scrollIntoViewIfNeeded();
    await foto(r.p, `aprende-memoria-${nome}.png`);
    await r.p.evaluate(() => scrollTo(0, 0)); await r.p.locator('.memoria').evaluate((e) => { e.scrollTop = 0; });
    await foto(r.p, `aprende-memoria-${nome}-topo.png`);
    assert.deepEqual(r.erros, []);
  });
}

test('conversa: a linha Anotei sai do passo, aparece uma vez e continua depois de recarregar', sem, async (t) => {
  const r = await subir(t, { caminho: '/conversa?agente=financas', largura: 1440, altura: 900 });
  await r.p.locator('#workspace:not(.carregando)').waitFor();
  await r.p.locator('.hist-titulo', { hasText: 'Com a linha' }).click();
  await r.p.locator('.cv-anotei').waitFor();
  assert.deepEqual(await r.p.locator('.cv-anotei').allTextContents(), ['Anotei: prefere resposta curta e sem emoji']);
  await foto(r.p, 'aprende-conversa-anotei.png');
  await r.p.reload();
  await r.p.locator('#workspace:not(.carregando)').waitFor();
  await r.p.locator('.hist-titulo', { hasText: 'Com a linha' }).click();
  assert.equal(await r.p.locator('.cv-anotei').count(), 1);
  // O modelo já escreveu a linha: o painel não mostra duas.
  await r.p.locator('.hist-titulo', { hasText: 'O modelo já escreveu' }).click();
  await r.p.locator('.cv-msg.assistant').last().waitFor();
  assert.equal(await r.p.locator('.cv-anotei').count(), 0);
  assert.equal((await r.p.locator('.cv-msg.assistant').last().innerText()).match(/Anotei:/g).length, 1);
  await r.p.locator('.hist-titulo', { hasText: 'Sem anotação' }).click();
  await r.p.locator('.cv-msg.assistant').last().waitFor();
  assert.equal(await r.p.locator('.cv-anotei').count(), 0);
  assert.deepEqual(r.erros, []);
});

test('conversa ao vivo: o passo da ferramenta vira a linha Anotei, é salva com a mensagem e fica depois de recarregar', sem, async (t) => {
  const r = await subir(t, { caminho: '/conversa?agente=financas', enviar: async (a, estado) => {
    const sessao = a.conversa;
    registrarPasso(estado, sessao, { tipo: 'inicio' });
    registrarPasso(estado, sessao, { tipo: 'passo', fase: 'inicio', id: 'p1', tool: 'brain_ana__aprender', rotulo: 'Anotando uma preferência', detalhe: 'sem tabela' });
    registrarPasso(estado, sessao, { tipo: 'passo', fase: 'fim', id: 'p1', tool: 'brain_ana__aprender', rotulo: 'Anotando uma preferência', ok: true, ms: 8, anotei: 'sem tabela, só lista' });
    await new Promise((ok) => setTimeout(ok, 2200));
  } });
  await r.p.locator('#workspace:not(.carregando)').waitFor();
  await r.p.locator('#pedido').fill('daqui em diante, sem tabela, só lista');
  await r.p.locator('#enviar').click();
  await r.p.locator('.cv-anotei').waitFor({ timeout: 20_000 });
  assert.deepEqual(await r.p.locator('.cv-anotei').allTextContents(), ['Anotei: sem tabela, só lista']);
  await r.p.waitForFunction(() => !document.querySelector('.cv-msg.pending'));
  await r.p.waitForTimeout(800);
  const gravada = r.posts.filter((x) => x.url === '/api/conversas/salvar').at(-1);
  assert.ok(gravada.corpo.mensagens.at(-1).passos.some((p) => p.anotei === 'sem tabela, só lista'));
  await r.p.reload();
  await r.p.locator('#workspace:not(.carregando)').waitFor();
  assert.deepEqual(r.erros, []);
});
