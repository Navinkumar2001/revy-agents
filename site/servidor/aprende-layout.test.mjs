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

async function subir(t, { largura = 1440, altura = 900, escuro = false, caminho = '/memoria', enviar, recusar } = {}) {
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
  const s = criarServidor({ raiz, senha: 'x', agora: () => T, env: { OPENCODE_API_KEY: 'k' }, agente, conversas, estadoOpenClaw: estado, regenerarConfig: async () => { if (recusar?.()) throw new Error('não'); }, sincronizar: (o) => { commits.push(o.apenas); return { status: 'ok' }; }, pausaSync: 0 });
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

const capa = (p, nome) => p.locator('.capa', { hasText: nome });

test('memória: a estante tem o caderno da pessoa, o da Revy e só o de quem está anotando; a capa abre o caderno, com endereço próprio', sem, async (t) => {
  const r = await subir(t);
  await r.p.locator('.capa').first().waitFor();
  assert.deepEqual(await r.p.locator('.capa strong').allTextContents(), ['Você', 'Revy', 'Finanças', 'Vendas']);
  assert.deepEqual(await r.p.locator('.capa small').allTextContents(), ['em branco', '3 anotações', '2 anotações', '1 anotação']);
  // O da pessoa abre primeiro, só com os fatos dela; as preferências ficam no da Revy.
  assert.equal(await r.p.locator('#cad-titulo').innerText(), 'Sobre você');
  assert.equal(await r.p.locator('.caderno', { hasText: 'sem emoji nas respostas' }).count(), 0);
  await foto(r.p, 'caderno-voce-1440-claro.png');
  await capa(r.p, 'Revy').click();
  assert.equal(await r.p.locator('#cad-titulo').innerText(), 'Revy');
  assert.deepEqual(await r.p.locator('.caderno .mem-texto').allTextContents(), ['valores sempre em reais, com centavos', 'respostas curtas, no máximo cinco linhas', 'sem emoji nas respostas']);
  assert.match(await r.p.locator('.mem-grupo .mem-nota').innerText(), /todos os seus agentes/);
  await r.p.waitForFunction(() => document.getElementById('estante').scrollTop === 0); // o nome na capa não é cortado
  await foto(r.p, 'caderno-revy-1440-claro.png');
  await capa(r.p, 'Finanças').click();
  assert.equal(new URL(r.p.url()).search, '?agente=financas');
  assert.equal(await r.p.locator('#cad-titulo').innerText(), 'Finanças');
  assert.equal(await r.p.locator('.capa[aria-current=page] strong').innerText(), 'Finanças');
  assert.equal(await r.p.title(), 'Finanças · Memória · Revy Agents');
  assert.deepEqual(await r.p.locator('.caderno .mem-texto').allTextContents(), ['mostra a tabela antes do resumo', 'fecha o mês no dia 28, não no dia 30']);
  await r.p.waitForFunction(() => { const i = document.querySelector('.cad-bicho'); return i?.complete && i.naturalWidth > 0; }, null, { timeout: 5000 });
  await foto(r.p, 'caderno-financas-1440-claro.png');
  // Voltar do navegador fecha o caderno do agente; o endereço direto abre nele.
  await r.p.goBack();
  assert.equal(await r.p.locator('#cad-titulo').innerText(), 'Revy');
  // Desligado, o caderno só abre pelo endereço (link em Configurar) e sai da estante ao trocar.
  await r.p.goto(r.url + '/memoria?agente=agenda');
  await r.p.locator('#cad-titulo', { hasText: 'Agenda' }).waitFor();
  assert.match(await r.p.locator('.cad-branco').innerText(), /Agenda ainda não anotou nada/);
  assert.equal(await r.p.locator('.cad-branco a').getAttribute('href'), '/conversa?agente=agenda');
  assert.deepEqual(await r.p.locator('.capa strong').allTextContents(), ['Você', 'Revy', 'Agenda', 'Finanças', 'Vendas']);
  await capa(r.p, 'Vendas').click();
  await r.p.locator('#cad-titulo', { hasText: 'Vendas' }).waitFor();
  assert.deepEqual(await r.p.locator('.capa strong').allTextContents(), ['Você', 'Revy', 'Finanças', 'Vendas']);
  await r.p.goBack();
  await r.p.locator('#cad-titulo', { hasText: 'Agenda' }).waitFor();
  assert.equal(await r.p.locator('.capa[aria-current=page] strong').innerText(), 'Agenda');
  // Agente que não existe mais cai no caderno da pessoa.
  await r.p.goto(r.url + '/memoria?agente=fantasma');
  await r.p.locator('#cad-titulo', { hasText: 'Sobre você' }).waitFor();
  assert.ok(await semRolagem(r.p));
  assert.deepEqual(r.erros, []);
});

test('memória: a chave Aprende com você liga e desliga só ela; recusada, volta como estava', sem, async (t) => {
  let recusa = false;
  const r = await subir(t, { caminho: '/memoria?agente=agenda', recusar: () => recusa });
  const chave = r.p.getByRole('switch', { name: 'Aprende com você' });
  await chave.waitFor();
  const ler = async () => JSON.parse(await readFile(arquivoAgentes(r.raiz), 'utf8')).agentes.agenda;
  const antes = await ler();
  assert.equal(await chave.getAttribute('aria-checked'), 'false');
  await Promise.all([r.p.waitForResponse('**/api/agentes/aprende'), chave.click()]);
  assert.equal(await chave.getAttribute('aria-checked'), 'true');
  assert.deepEqual(await ler(), { ...antes, aprende: true });
  assert.deepEqual(r.posts.at(-1).corpo, { id: 'agenda', dados: { aprende: true } });
  recusa = true;
  await r.p.waitForFunction(() => !document.querySelector('.troca[aria-busy]'));
  await Promise.all([r.p.waitForResponse('**/api/agentes/aprende'), chave.click()]);
  await r.p.locator('.toast', { hasText: 'nada foi salvo' }).waitFor();
  assert.equal(await chave.getAttribute('aria-checked'), 'true');
  assert.deepEqual(await ler(), { ...antes, aprende: true });
});

test('memória: editar e esquecer no caderno do agente escrevem no arquivo certo, também trocando de caderno no meio', sem, async (t) => {
  const r = await subir(t, { caminho: '/memoria?agente=financas' });
  const cad = r.p.locator('.caderno');
  await cad.locator('.mem-item').first().locator('.mem-bt', { hasText: 'Editar' }).click();
  await cad.locator('.mem-edita').fill('fecha o mês no dia 27');
  await cad.locator('.mem-edita').press('Enter');
  await cad.locator('.mem-texto', { hasText: 'dia 27' }).waitFor();
  assert.match(await readFile(join(r.raiz, 'privado/ana/agentes/financas/MEMORY.md'), 'utf8'), /^- 2026-12-11: fecha o mês no dia 27$/m);
  assert.deepEqual(r.commits.at(-1), ['privado/ana/agentes/financas/MEMORY.md']);
  // Esquecer e trocar de caderno antes do aviso sair: não reaparece na volta, e Desfazer devolve.
  const esquecer = async () => { await cad.locator('.mem-item', { hasText: 'dia 28' }).locator('.mem-bt', { hasText: 'Esquecer' }).click(); await capa(r.p, 'Vendas').click(); };
  await esquecer();
  assert.equal(await capa(r.p, 'Finanças').locator('small').innerText(), '1 anotação');
  await capa(r.p, 'Finanças').click();
  assert.equal(await cad.locator('.mem-texto:visible', { hasText: 'dia 28' }).count(), 0);
  await r.p.locator('.toast-acao', { hasText: 'Desfazer' }).click();
  assert.equal(await cad.locator('.mem-texto:visible', { hasText: 'dia 28' }).count(), 1);
  assert.equal(await capa(r.p, 'Finanças').locator('small').innerText(), '2 anotações');
  await esquecer();
  // A última anotação do Vendas: o caderno dele fica em branco, sem sair da estante.
  await r.p.waitForResponse('**/memoria/esquecer', { timeout: 15_000 });
  assert.doesNotMatch(await readFile(join(r.raiz, 'privado/ana/agentes/financas/MEMORY.md'), 'utf8'), /dia 28/);
  await cad.locator('.mem-item').first().locator('.mem-bt', { hasText: 'Esquecer' }).click();
  await r.p.waitForResponse('**/memoria/esquecer', { timeout: 15_000 });
  await cad.locator('.cad-branco', { hasText: 'Vendas ainda não anotou nada' }).waitFor();
  assert.doesNotMatch(await readFile(join(r.raiz, 'privado/ana/agentes/vendas/MEMORY.md'), 'utf8'), /semana anterior/);
  assert.equal(await r.p.locator('.capa').count(), 4);
  assert.deepEqual(r.erros, []);
});

test('memória: ensinar com o caderno de um agente aberto volta ao da pessoa, onde ficou guardado', sem, async (t) => {
  const r = await subir(t, { caminho: '/memoria?agente=financas' });
  await r.p.locator('#mem-novo').fill('Prefiro reunião de manhã');
  await r.p.getByRole('button', { name: 'Guardar' }).click();
  await r.p.locator('.mem-item', { hasText: 'Prefiro reunião de manhã' }).waitFor();
  assert.equal(await r.p.locator('#cad-titulo').innerText(), 'Sobre você');
  assert.equal(new URL(r.p.url()).search, '');
});

for (const [nome, largura, escuro] of [['1440-escuro', 1440, true], ['390-escuro', 390, true], ['820-claro', 820, false]]) {
  test(`memória a ${nome}: o caderno do agente cabe sem rolagem lateral`, sem, async (t) => {
    const r = await subir(t, { largura, altura: largura > 700 ? 900 : 844, escuro, caminho: '/memoria?agente=financas' });
    await r.p.locator('.cad-bicho').waitFor();
    await r.p.locator('.cad-bicho').evaluate((i) => i.decode());
    assert.ok(await semRolagem(r.p));
    await r.p.waitForFunction(() => { const c = document.querySelector('.capa[aria-current]').getBoundingClientRect(); return c.left >= 0 && c.right <= innerWidth; }); // a capa aberta fica à vista
    const alvo = await r.p.locator('.troca').evaluate((e) => getComputedStyle(e, '::before').inset);
    assert.equal(alvo, '-9px');
    await foto(r.p, `caderno-financas-${nome}.png`);
    assert.deepEqual(r.erros, []);
  });
}

test('conversa: a pílula Memória sai do passo, aparece uma vez e continua depois de recarregar', sem, async (t) => {
  const r = await subir(t, { caminho: '/conversa?agente=financas', largura: 1440, altura: 900 });
  await r.p.locator('#workspace:not(.carregando)').waitFor();
  await r.p.locator('.hist-titulo', { hasText: 'Com a linha' }).click();
  await r.p.locator('.cv-memoria').waitFor();
  assert.equal(await r.p.locator('.cv-memoria > summary').innerText(), 'Memória: 1 salva');
  assert.deepEqual(await r.p.locator('.cv-memoria-fato').allTextContents(), ['prefere resposta curta e sem emoji']);
  await foto(r.p, 'aprende-conversa-anotei.png');
  await r.p.reload();
  await r.p.locator('#workspace:not(.carregando)').waitFor();
  await r.p.locator('.hist-titulo', { hasText: 'Com a linha' }).click();
  assert.equal(await r.p.locator('.cv-memoria').count(), 1);
  // O modelo já escreveu a linha: o painel não mostra duas.
  await r.p.locator('.hist-titulo', { hasText: 'O modelo já escreveu' }).click();
  await r.p.locator('.cv-msg.assistant').last().waitFor();
  assert.equal(await r.p.locator('.cv-memoria').count(), 0);
  assert.equal((await r.p.locator('.cv-msg.assistant').last().innerText()).match(/Anotei:/g).length, 1);
  await r.p.locator('.hist-titulo', { hasText: 'Sem anotação' }).click();
  await r.p.locator('.cv-msg.assistant').last().waitFor();
  assert.equal(await r.p.locator('.cv-memoria').count(), 0);
  assert.deepEqual(r.erros, []);
});

test('conversa ao vivo: o passo da ferramenta vira a pílula Memória, é salva com a mensagem e fica depois de recarregar', sem, async (t) => {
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
  await r.p.locator('.cv-memoria').waitFor({ timeout: 20_000 });
  assert.deepEqual(await r.p.locator('.cv-memoria-fato').allTextContents(), ['sem tabela, só lista']);
  await r.p.waitForFunction(() => !document.querySelector('.cv-msg.pending'));
  await r.p.waitForTimeout(800);
  const gravada = r.posts.filter((x) => x.url === '/api/conversas/salvar').at(-1);
  assert.ok(gravada.corpo.mensagens.at(-1).passos.some((p) => p.anotei === 'sem tabela, só lista'));
  await r.p.reload();
  await r.p.locator('#workspace:not(.carregando)').waitFor();
  assert.deepEqual(r.erros, []);
});
