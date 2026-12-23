// A resposta escrita aos poucos, na tela (card 21, critério 17): servidor real e Chrome, agentes de id inventado, os dois
// motores e a conversa de card. A cada quadro o teste anota o texto à vista da última fala do agente: ele cresce, nunca encolhe,
// nunca volta e chega ao total. Fotos: ESCRITA_FOTOS=<pasta>.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { encontrarChrome } from '../../ops/arquivos/arquivos.mjs';
import { criarServidor } from './server.mjs';
import { arquivoAgentes, arquivoPessoas } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';
import { registrarPasso } from '../../ops/agente/passos.mjs';

const CHROME = encontrarChrome(), FOTOS = process.env.ESCRITA_FOTOS;
const sem = { skip: !CHROME, timeout: 90_000 };
const AGENTE = 'zq-floricultura-9', COM_CARD = 'zq-marcenaria-4';
const ID = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const RESPOSTA = 'Conferi os três pedidos de hoje e está tudo separado. Falta só o endereço da Marta, que não veio no formulário.\n\n- **Rosas:** doze, já embaladas\n- **Lírios:** oito, na geladeira\n\nQuando ela responder, rode `npm run rota` e o entregador recebe a lista na ordem certa das ruas.';
const VISTO = 'Conferi os três pedidos de hoje e está tudo separado. Falta só o endereço da Marta, que não veio no formulário.Rosas: doze, já embaladasLírios: oito, na geladeiraQuando ela responder, rode npm run rota e o entregador recebe a lista na ordem certa das ruas.';
let navegador;
test.after(async () => { await navegador?.close(); });
const foto = async (p, nome) => { if (!FOTOS) return; mkdirSync(FOTOS, { recursive: true }); await p.screenshot({ path: join(FOTOS, nome) }); };

// `turno(ev, a)`: o que o motor grava e devolve em cada envio.
async function abrir(t, { turno, modelo, caminho = `/conversa?agente=${AGENTE}`, gravadas = [], movimento = true, altura = 900, preparar, andamento = [] } = {}) {
  const raiz = await mkdtemp(join(tmpdir(), 'escrita-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  for (const d of ['config', 'estado/openclaw']) await mkdir(join(raiz, d), { recursive: true });
  await writeFile(join(raiz, '.env'), '');
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ nome: 'Casa Teste', modulos: { desenvolvedor: true } }));
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true } }));
  const base = { personagem: 'trabalho', instrucoes: '', contas: [], criadoEm: '2026-12-20T00:00:00Z' };
  await writeFile(arquivoAgentes(raiz), JSON.stringify({ agentes: { [AGENTE]: { ...base, nome: 'Floricultura', faz: 'Separa os pedidos.' }, [COM_CARD]: { ...base, nome: 'Marcenaria', faz: 'Do pedido à PR.', esteira: { etapas: { grill: true, produto: true, dev: true } } } } }));
  definirSenha(raiz, 'ana', 'senha-da-ana-123');
  const estado = join(raiz, 'estado', 'openclaw'), envios = []; let cancelar = () => {};
  const enviar = (motor) => async (a) => { envios.push(motor); return { custo: null, modelo: motor === 'gateway' ? a.escolha?.modelo : 'claude-code', uso: null, ...(await turno((e) => registrarPasso(estado, a.conversa, e), { parado: new Promise((ok) => { cancelar = ok; }) })) }; };
  const comum = { andamento: () => andamento, falhas: () => [], cancelar: () => { cancelar(); return true; }, mensagemNoMeio: () => ({ entregue: false }) };
  const agente = { ...comum, estado: () => ({ dono: 'ana', disponivel: true }), enviar: enviar('gateway') };
  const claudeCode = { ...comum, andamento: () => [], estado: async () => ({ estado: 'logado', dica: '' }), contas: async () => [], escrita: () => false, navegador: () => 'nenhum', listarNavegadores: async () => [], naFrente: () => ({ entregue: false }), enviar: enviar('claude-code') };
  const banco = [...gravadas];
  const conversas = { ocultar: async () => ({ ocultas: 0 }), donaDe: async () => 'ana', daPessoa: async (id) => ({ id, agente: id === ID(7) ? COM_CARD : AGENTE }), registrar: async () => ({}),
    salvar: async (q, c) => { const i = banco.findIndex((x) => x.id === c.id), n = { ...c, quando: new Date().toISOString() }; if (i >= 0) banco[i] = n; else banco.unshift(n); return { id: c.id, quando: n.quando }; },
    listar: async (q, o = {}) => banco.filter((c) => (c.agente ?? null) === (o.agente && o.agente !== 'revy' ? o.agente : null)).map((c) => ({ quando: new Date().toISOString(), ...c })) };
  const s = criarServidor({ raiz, senha: 'x', env: { OPENCODE_API_KEY: 'k' }, agente, claudeCode, conversas, estadoOpenClaw: estado, regenerarConfig: async () => {}, sincronizar: () => ({ status: 'ok' }), pausaSync: 0 });
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
  t.after(() => new Promise((ok) => { s.closeAllConnections?.(); s.close(ok); }));
  const url = `http://127.0.0.1:${s.address().port}`;
  const e = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'ana', senha: 'senha-da-ana-123' }) });
  const [nome, valor] = e.headers.get('set-cookie').split(';')[0].split('=');
  navegador ??= await chromium.launch({ executablePath: CHROME, headless: true });
  const ctx = await navegador.newContext({ viewport: { width: 1280, height: altura }, locale: 'pt-BR', reducedMotion: movimento ? 'no-preference' : 'reduce', colorScheme: 'light', permissions: ['clipboard-read', 'clipboard-write'] });
  t.after(() => ctx.close());
  await ctx.addCookies([{ name: nome, value: valor, url }]);
  await ctx.addInitScript(QUADROS);
  const p = await ctx.newPage(), erros = [];
  p.on('pageerror', (x) => erros.push(x.message));
  await preparar?.(p);
  await p.goto(url + caminho);
  await p.locator('#workspace:not(.carregando)').waitFor();
  if (modelo) await p.evaluate((m) => { const x = document.getElementById('escolher-modelo'); x.value = m; x.dispatchEvent(new Event('change', { bubbles: true })); }, modelo);
  return { p, erros, envios, banco, mandar: async (texto = 'confere os pedidos') => { await p.locator('#pedido').fill(texto); await p.locator('#enviar').click(); } };
}
// A cada quadro, depois da pintura: o texto da última fala do agente (ao vivo ou gravada) e a distância do fim da conversa.
const QUADROS = () => {
  window.__q = [];
  const marca = () => {
    const c = document.getElementById('conversa');
    const falas = c ? [...c.querySelectorAll('.cv-msg.digitando .cv-parcial, :scope > .cv-msg.assistant:not(.digitando) > .cv-corpo')].filter((x) => x.getClientRects().length && x.textContent) : [];
    const f = falas.at(-1), u = window.__q.at(-1);
    if (f && (u?.texto !== f.textContent || u.falas !== falas.length)) window.__q.push({ t: performance.now(), texto: f.textContent, falas: falas.length, vivo: !!f.closest('.digitando'), fim: Math.round(c.scrollHeight - c.scrollTop - c.clientHeight), topo: c.scrollTop });
    requestAnimationFrame(() => setTimeout(marca, 0));
  };
  requestAnimationFrame(() => setTimeout(marca, 0));
};
const zerar = (p) => p.evaluate(() => { window.__q = []; });
// O gravador anota um instante depois do quadro: a leitura espera dois, senão o último ainda não está na lista.
const quadros = (p, comeco) => p.evaluate(async (c) => { for (let i = 0; i < 2; i++) await new Promise((ok) => requestAnimationFrame(() => setTimeout(ok, 0))); return window.__q.filter((q) => c.startsWith(q.texto.slice(0, 8))); }, comeco);
const inteira = (p, visto = VISTO) => p.waitForFunction((v) => [...document.querySelectorAll('#conversa > .cv-msg.assistant:not(.digitando) > .cv-corpo')].at(-1)?.textContent === v, visto, { timeout: 20_000 });
// Cresce letra a letra: cada quadro continua o anterior, nenhum salto, e chega ao total.
function conferirEscrita(qs, visto = VISTO, { salto = 40 } = {}) {
  assert.ok(qs.length > 20, `muitos tamanhos (${qs.length})`);
  assert.ok(qs[0].texto.length <= 12, `começa com pouco (${qs[0].texto.length})`);
  for (let i = 1; i < qs.length; i++) {
    assert.ok(qs[i].texto.startsWith(qs[i - 1].texto), `não volta nem reescreve: "${qs[i - 1].texto.slice(-30)}" -> "${qs[i].texto.slice(-30)}"`);
    const n = qs[i].texto.length - qs[i - 1].texto.length, ms = qs[i].t - qs[i - 1].t;
    assert.ok(n <= salto || n / ms < 0.6, `sem salto (${n} letras em ${Math.round(ms)} ms)`);
  }
  assert.equal(qs.at(-1).texto, visto);
  assert.ok(!qs.some((q) => /\*\*|`|^- /.test(q.texto)), 'nenhuma marca crua');
}

for (const [motor, modelo] of [['gateway', undefined], ['claude-code', 'claude-code']]) {
  test(`de uma vez (${motor}, agente inventado): a resposta é escrita do começo ao fim, formatada, e o Copiar leva o texto inteiro`, sem, async (t) => {
    const r = await abrir(t, { modelo, turno: async (ev) => { ev({ tipo: 'inicio' }); await esperar(500); ev({ tipo: 'fim', ok: true }); return { mensagem: RESPOSTA }; } });
    await r.mandar();
    await r.p.waitForFunction(() => window.__q.at(-1)?.texto.length > 60);
    await foto(r.p, `de-uma-vez-${motor}-no-meio.png`);
    const fala = r.p.locator('#conversa > .cv-msg.assistant').last();
    assert.equal(await fala.locator('.cv-corpo').getAttribute('aria-busy'), 'true');
    await fala.locator('[aria-label="Copiar resposta"]').click();
    assert.equal((await r.p.evaluate(() => navigator.clipboard.readText())).replaceAll('\r', ''), RESPOSTA);
    await inteira(r.p);
    assert.deepEqual(r.envios, [motor]);
    const qs = await quadros(r.p, VISTO); conferirEscrita(qs);
    const s = (qs.at(-1).t - qs[0].t) / 1000; assert.ok(s > 1.5 && s < 7, `no ritmo (${s.toFixed(1)} s para ${VISTO.length} letras)`);
    assert.ok(qs.every((q) => q.fim <= 40), 'grudado no fim enquanto escreve');
    assert.equal(await fala.locator('.cv-corpo > p > strong').count(), 1); assert.equal(await fala.locator('li').count(), 2);
    assert.equal(await fala.locator('.cv-corpo').getAttribute('aria-busy'), null); assert.equal(await r.p.locator('.cv-cursor').count(), 0);
    await foto(r.p, `de-uma-vez-${motor}-fim.png`);
    assert.deepEqual(r.erros, []);
  });

  test(`em pedaços (${motor}, agente inventado): a gravada chega no meio da escrita e continua do mesmo ponto, com os mesmos nós e a seleção`, sem, async (t) => {
    const r = await abrir(t, { modelo, turno: async (ev) => {
      ev({ tipo: 'inicio' });
      for (let n = 40; n < RESPOSTA.length; n += 40) { ev({ tipo: 'parcial', texto: RESPOSTA.slice(0, n) }); await esperar(250); }
      ev({ tipo: 'parcial', texto: RESPOSTA }); ev({ tipo: 'fim', ok: true }); return { mensagem: `${RESPOSTA}\n` };
    } });
    await r.mandar();
    await r.p.waitForFunction(() => window.__q.at(-1)?.texto.length > 30 && document.querySelector('.cv-msg.digitando .cv-parcial p'));
    // No fim do turno o campo de escrever ganha o foco (focarSemTeclado), e só isso já solta a seleção: aqui ele não ganha.
    await r.p.evaluate(() => { document.getElementById('pedido').focus = () => {}; const m = document.querySelector('.cv-msg.digitando'), x = m.querySelector('.cv-parcial p'); m.__vivo = x.__vivo = true; const n = document.createTreeWalker(x, NodeFilter.SHOW_TEXT).nextNode(); getSelection().setBaseAndExtent(n, 0, n, 7); });
    await inteira(r.p);
    const qs = await quadros(r.p, VISTO); conferirEscrita(qs);
    const troca = qs.find((q) => !q.vivo); assert.ok(troca && troca.texto.length < VISTO.length, 'a gravada entrou com a escrita no meio');
    assert.ok(qs.every((q) => q.falas === 1), 'uma fala só');
    assert.deepEqual(await r.p.evaluate(() => { const m = [...document.querySelectorAll('#conversa > .cv-msg.assistant')].at(-1); return [m.__vivo, m.querySelector('.cv-corpo > p').__vivo, getSelection().toString()]; }), [true, true, 'Conferi']);
    assert.deepEqual(r.erros, []);
  });
}

const GRAVADA = { id: ID(1), titulo: 'Pedidos', agente: AGENTE, mensagens: [{ role: 'user', texto: 'confere', quando: Date.now() - 5000 }, { role: 'assistant', texto: RESPOSTA, quando: Date.now() - 1000 }] };
const OUTRA = { id: ID(2), titulo: 'Outra', agente: AGENTE, mensagens: [{ role: 'user', texto: 'oi' }, { role: 'assistant', texto: 'Tudo certo na outra conversa.' }] };

test('conversa reaberta, recarregada e trocada: a fala antiga entra inteira', sem, async (t) => {
  const r = await abrir(t, { gravadas: [GRAVADA, OUTRA], caminho: `/conversa?agente=${AGENTE}&abrir=${ID(1)}` });
  await inteira(r.p); assert.deepEqual((await quadros(r.p, VISTO)).map((q) => q.texto.length), [VISTO.length]);
  await r.p.reload(); await inteira(r.p); assert.deepEqual((await quadros(r.p, VISTO)).map((q) => q.texto.length), [VISTO.length]);
  await r.p.locator('.hist-abrir', { hasText: 'Outra' }).click(); await inteira(r.p, 'Tudo certo na outra conversa.');
  await zerar(r.p); await r.p.locator('.hist-abrir', { hasText: 'Pedidos' }).click(); await inteira(r.p);
  assert.deepEqual((await quadros(r.p, VISTO)).map((q) => q.texto.length), [VISTO.length]);
  assert.deepEqual(r.erros, []);
});

test('movimento reduzido: a resposta entra inteira', sem, async (t) => {
  const r = await abrir(t, { movimento: false, turno: async (ev) => { ev({ tipo: 'inicio' }); await esperar(300); ev({ tipo: 'fim', ok: true }); return { mensagem: RESPOSTA }; } });
  await r.mandar(); await inteira(r.p);
  assert.deepEqual((await quadros(r.p, VISTO)).map((q) => q.texto.length), [VISTO.length]);
  assert.deepEqual(r.erros, []);
});

const LONGA = Array.from({ length: 24 }, (_, i) => `Parágrafo ${i + 1}: ${'as flores do dia estão separadas por rua e por hora de entrega, '.repeat(3)}fim.`).join('\n\n');
const longaVista = LONGA.replaceAll('\n\n', '');
const deUmaVez = (mensagem) => async (ev) => { ev({ tipo: 'inicio' }); await esperar(300); ev({ tipo: 'fim', ok: true }); return { mensagem }; };

test('rolagem: segue o fim enquanto escreve; quem sobe um pouco não é puxado; "ir ao fim" termina a escrita', sem, async (t) => {
  const r = await abrir(t, { altura: 600, turno: deUmaVez(LONGA) });
  await r.mandar();
  await r.p.waitForFunction(() => { const c = document.getElementById('conversa'); return c.scrollHeight > c.clientHeight + 300; });
  assert.ok((await quadros(r.p, longaVista)).slice(-5).every((q) => q.fim <= 40), 'no fim enquanto escreve');
  await r.p.locator('#conversa').hover(); await r.p.mouse.wheel(0, -40); await esperar(150);
  const topo = await r.p.evaluate(() => document.getElementById('conversa').scrollTop), n = await r.p.evaluate(() => window.__q.at(-1).texto.length);
  await esperar(700);
  const depois = await r.p.evaluate(() => ({ topo: document.getElementById('conversa').scrollTop, n: window.__q.at(-1).texto.length, botao: !document.getElementById('rolar-fim').hidden }));
  assert.ok(depois.n > n + 30, 'continua escrevendo'); assert.ok(depois.n < longaVista.length, 'ainda no meio'); assert.ok(Math.abs(depois.topo - topo) <= 1, `não se mexeu (${topo} -> ${depois.topo})`); assert.equal(depois.botao, true);
  await foto(r.p, 'subiu-enquanto-escreve.png');
  await r.p.locator('#rolar-fim').click();
  assert.equal(await r.p.locator('#conversa > .cv-msg.assistant .cv-corpo').last().evaluate((e) => e.textContent.length), longaVista.length);
  await r.p.waitForFunction(() => { const c = document.getElementById('conversa'); return c.scrollHeight - c.scrollTop - c.clientHeight < 3; });
  assert.deepEqual(r.erros, []);
});

test('trocar de conversa no meio da escrita e voltar: inteira; aba escondida: inteira', sem, async (t) => {
  const r = await abrir(t, { gravadas: [OUTRA], turno: deUmaVez(LONGA) });
  await r.mandar(); await r.p.waitForFunction(() => window.__q.at(-1)?.texto.length > 40);
  await r.p.locator('.hist-abrir', { hasText: 'Outra' }).click(); await inteira(r.p, 'Tudo certo na outra conversa.');
  await zerar(r.p); await r.p.locator('.hist-abrir', { hasText: 'confere os pedidos' }).click(); await inteira(r.p, longaVista);
  assert.deepEqual((await quadros(r.p, longaVista)).map((q) => q.texto.length), [longaVista.length]);
  await r.mandar('de novo'); await r.p.waitForFunction(() => window.__q.at(-1)?.falas === 2);
  await r.p.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
  assert.equal(await r.p.locator('#conversa > .cv-msg.assistant .cv-corpo').last().evaluate((e) => e.textContent.length), longaVista.length);
  assert.deepEqual(r.erros, []);
});

test('Parar no meio: o que já tinha chegado fica na fala, e continua lá depois de recarregar', sem, async (t) => {
  const r = await abrir(t, { turno: async (ev, { parado }) => { ev({ tipo: 'inicio' }); ev({ tipo: 'parcial', texto: RESPOSTA.slice(0, 110) }); await parado; ev({ tipo: 'fim', ok: false }); return { mensagem: '_Parado a pedido._', parado: true }; } });
  await r.mandar(); await r.p.waitForFunction(() => window.__q.at(-1)?.texto.length > 20);
  await r.p.locator('#cancelar').click();
  const visto = `${VISTO.slice(0, 110)}Parado a pedido.`; await inteira(r.p, visto);
  const qs = await quadros(r.p, visto); for (let i = 1; i < qs.length; i++) assert.ok(qs[i].texto.startsWith(qs[i - 1].texto));
  for (let i = 0; i < 40 && !r.banco[0]?.mensagens.at(-1)?.texto.includes('Parado'); i++) await esperar(50);
  await r.p.goto(`${new URL(r.p.url()).origin}/conversa?agente=${AGENTE}&abrir=${r.banco[0].id}`); await inteira(r.p, visto);
  assert.deepEqual(r.erros, []);
});

test('página recarregada no meio do turno, depois Parar: o que já tinha chegado fica, na tela e na conversa gravada', sem, async (t) => {
  const andamento = [], conversa = ID(3), pergunta = { role: 'user', texto: 'confere os pedidos', quando: Date.now() - 60_000 };
  const gravadas = [{ id: conversa, titulo: 'Pedidos', agente: AGENTE, mensagens: [pergunta] }], lote = [{ tipo: 'inicio', t: Date.now() - 60_000 }, { tipo: 'parcial', texto: RESPOSTA.slice(0, 110) }];
  andamento.push({ conversa, texto: pergunta.texto, agente: AGENTE, desde: Date.now() - 60_000 });
  const r = await abrir(t, { andamento, gravadas, caminho: `/conversa?agente=${AGENTE}&abrir=${conversa}`, preparar: (p) => p.route('**/api/agente/passos**', (x) => { const d = new URL(x.request().url()).searchParams.get('desde'), de = d === 'turno' ? 0 : d === '-1' ? lote.length : Number(d); return x.fulfill({ json: { pos: lote.length, eventos: lote.slice(de) } }); }) });
  await r.p.waitForFunction(() => window.__q.length); assert.equal(await r.p.evaluate(() => window.__q[0].texto), VISTO.slice(0, 110));
  // O servidor grava só o aviso e larga o turno.
  r.banco[0] = { ...r.banco[0], mensagens: [pergunta, { role: 'assistant', texto: '_Parado a pedido._', quando: Date.now() }] };
  lote.push({ tipo: 'fim', ok: false, t: Date.now() }); andamento.splice(0);
  const visto = `${VISTO.slice(0, 110)}Parado a pedido.`; await inteira(r.p, visto);
  const qs = await quadros(r.p, visto); for (let i = 1; i < qs.length; i++) assert.ok(qs[i].texto.startsWith(qs[i - 1].texto));
  for (let i = 0; i < 60 && !r.banco[0].mensagens.at(-1).texto.startsWith('Conferi'); i++) await esperar(50);
  assert.equal(r.banco[0].mensagens.at(-1).parado, true);
  await r.p.reload(); await inteira(r.p, visto);
  assert.deepEqual(r.erros, []);
});

// ---- conversa de card (as rotas da esteira respondidas no navegador), num agente inventado ----
const CARD = (card = {}) => ({ card: { numero: 7, titulo: 'Mesa', repo: 'casa/app', estado: 'grill', etapa: 'grill', conversa: ID(7), atualizado: '2026-12-10T15:00:00Z', pr: null, motivo: null, esperandoVoce: false, ...card },
  etapas: [{ etapa: 'grill', estado: 'agora' }, { etapa: 'dev', estado: 'falta' }], arquivos: { decisoes: '', spec: '' }, perguntaAberta: null, podeMandarNaMain: false });
// `ha`: há quanto tempo a etapa começou.
async function abrirCard(t, { ha = 0 } = {}) {
  const desde = Date.now() - ha, msgs = [{ role: 'user', texto: 'Fazer a mesa', quando: desde - 60_000 }], estado = { card: CARD() };
  const lote = [{ tipo: 'inicio', t: desde }, { tipo: 'etapa', etapa: 'grill' }], andamento = [{ conversa: ID(7), texto: 'x', agente: COM_CARD, card: 7, etapa: 'grill', desde }];
  const r = await abrir(t, { andamento, caminho: `/conversa?agente=${COM_CARD}&abrir=${ID(7)}`, gravadas: [{ id: ID(7), titulo: 'Fazer a mesa', agente: COM_CARD, mensagens: msgs }], preparar: async (p) => {
    await p.route('**/api/esteira/**', (x) => x.fulfill({ json: x.request().url().includes('/opcoes') ? { modelos: [], contas: [], padrao: {} } : estado.card }));
    await p.route('**/api/agente/passos**', (x) => { const d = new URL(x.request().url()).searchParams.get('desde'), de = d === 'turno' ? 0 : d === '-1' ? lote.length : Number(d); return x.fulfill({ json: { pos: lote.length, eventos: lote.slice(de) } }); });
  } });
  return { ...r, msgs, estado, lote, andamento };
}
test('card (agente inventado): o texto do passo é escrito, a fala gravada chega no meio e continua dele; a que a esteira grava sozinha também é escrita', sem, async (t) => {
  const r = await abrirCard(t), { msgs, estado, lote, andamento } = r;
  await r.p.locator('.cv-msg.digitando .cv-cartao').waitFor(); await esperar(600); await zerar(r.p);
  lote.push({ tipo: 'parcial', texto: RESPOSTA });
  await r.p.waitForFunction(() => window.__q.at(-1)?.texto.length > 30); await foto(r.p, 'card-no-meio.png');
  // O passo fecha com a escrita no meio: a fala é gravada e o card segue.
  lote.push({ tipo: 'fim', t: Date.now() }); msgs.push({ role: 'assistant', texto: RESPOSTA, quando: Date.now() }); andamento.splice(0);
  estado.card = CARD({ estado: 'produto', etapa: 'produto', atualizado: '2026-12-10T15:42:00Z' });
  await inteira(r.p); conferirEscrita(await quadros(r.p, VISTO));
  assert.ok((await quadros(r.p, VISTO)).every((q) => q.falas === 1), 'uma fala só o tempo todo');
  const NOVA = 'O plano da mesa está pronto e espera o seu sim para começar o corte das tábuas.';
  await zerar(r.p); msgs.push({ role: 'assistant', texto: NOVA, quando: Date.now() }); estado.card = CARD({ estado: 'produto', etapa: 'produto', atualizado: '2026-12-10T15:43:00Z' });
  await inteira(r.p, NOVA); conferirEscrita(await quadros(r.p, NOVA), NOVA);
  assert.deepEqual(r.erros, []);
});

test('card parado: o que já tinha chegado fica acima do aviso, e a releitura que muda a fala não o tira', sem, async (t) => {
  const r = await abrirCard(t), { msgs, estado, lote, andamento } = r, visto = `${VISTO.slice(0, 110)}Parado a pedido.`;
  await r.p.locator('.cv-msg.digitando .cv-cartao').waitFor(); await esperar(600); await zerar(r.p);
  lote.push({ tipo: 'parcial', texto: RESPOSTA.slice(0, 110) }); await r.p.waitForFunction(() => window.__q.at(-1)?.texto.length > 30);
  lote.push({ tipo: 'fim', ok: false, t: Date.now() }); msgs.push({ role: 'assistant', texto: '_Parado a pedido._', parado: true, quando: Date.now() }); andamento.splice(0);
  estado.card = CARD({ estado: 'travou', motivo: 'parado pelo dono', atualizado: '2026-12-10T15:42:00Z' });
  await inteira(r.p, visto);
  msgs[0] = { ...msgs[0], texto: 'Fazer a mesa de jantar' }; msgs[msgs.length - 1] = { ...msgs.at(-1), duracao: 4000 }; estado.card = CARD({ estado: 'travou', motivo: 'parado pelo dono', atualizado: '2026-12-10T15:43:00Z' });
  await r.p.waitForFunction(() => [...document.querySelectorAll('#conversa > .cv-msg.assistant')].at(-1)?._sig?.includes('4000')); await inteira(r.p, visto);
  const qs = await quadros(r.p, visto); for (let i = 1; i < qs.length; i++) assert.ok(qs[i].texto.startsWith(qs[i - 1].texto));
  assert.deepEqual(r.erros, []);
});

test('card recarregado no meio do passo: o que já tinha chegado entra inteiro e o resto é escrito; a mensagem lida fecha a fala sem reescrever', sem, async (t) => {
  const r = await abrirCard(t, { ha: 60_000 }), { lote } = r, parte = RESPOSTA.slice(0, 110);
  lote.push({ tipo: 'parcial', texto: parte });
  await r.p.waitForFunction(() => window.__q.length); await r.p.reload(); await r.p.waitForFunction(() => window.__q?.length);
  assert.equal((await r.p.evaluate(() => window.__q[0].texto)), VISTO.slice(0, 110));
  lote.push({ tipo: 'parcial', texto: RESPOSTA }); await r.p.waitForFunction(() => window.__q.at(-1).texto.length > 130);
  lote.push({ tipo: 'lida', id: 'm1' }); await inteira(r.p);
  const qs = await quadros(r.p, VISTO); for (let i = 1; i < qs.length; i++) assert.ok(qs[i].texto.startsWith(qs[i - 1].texto) && qs[i].texto.length - qs[i - 1].texto.length < 40);
  assert.ok(qs.some((q) => !q.vivo && q.texto.length < VISTO.length), 'a fala fechou com a escrita no meio'); assert.ok(qs.every((q) => q.falas === 1));
  assert.deepEqual(r.erros, []);
});
