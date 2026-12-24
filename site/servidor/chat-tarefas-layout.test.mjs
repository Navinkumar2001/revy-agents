// O chat do Desenvolvedor na tela (site/publico/chat-tarefas.mjs), com o painel de verdade e o Chrome: os cartões, o pedido aberto, a linha
// do que anda, a tarefa ligada ao campo, e a conversa igual à de antes com o chat desligado. As respostas de /api/esteira são de teste.
// Fotos: CHAT_TAREFAS_FOTOS=<pasta>.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { encontrarChrome } from '../../ops/arquivos/arquivos.mjs';
import { arquivoAgentes, arquivoPessoas } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';
import { criarServidor } from './server.mjs';

const CHROME = encontrarChrome(), FOTOS = process.env.CHAT_TAREFAS_FOTOS, sem = { skip: !CHROME, timeout: 180_000 };
const MIN = 60_000, AGORA = Date.now(), em = (min) => new Date(AGORA + min * MIN).toISOString();
const CHAT = '11111111-1111-4111-8111-111111111111', OUTRA = '22222222-2222-4222-8222-222222222222', DO_CARD = '33333333-3333-4333-8333-333333333333', DA_TAREFA = '44444444-4444-4444-8444-000000000001';
const PAPEL = { pm: 'PM', designer: 'Designer', dev: 'Dev', reviewer: 'Reviewer', seguranca: 'Segurança', qa: 'QA' };
const T = (numero, titulo, x = {}) => ({ numero, titulo, repo: 'acme/loja', conversa: `44444444-4444-4444-8444-${String(numero).padStart(12, '0')}`, estado: 'fazendo', etapa: 'dev', atualizado: em(numero - 30), acao: null, motivo: null, pr: null, progresso: { frase: 'Escrevendo o código, parte 3 de 4' }, esperandoVoce: Boolean(x.acao), ...x, papeis: (x.papeis ?? ['dev']).map((id) => ({ id, nome: PAPEL[id] })) });
const criada = (t, min) => ({ id: `criada-${t.numero}`, numero: t.numero, titulo: t.titulo, tipo: 'criada', quando: em(min), aberto: false });
const PLANO = { versao: 'v1', partes: ['Guardar no navegador', 'Juntar com a conta ao entrar', 'Aviso de carrinho salvo'] };
const PERGUNTA = (id, ...qs) => ({ id, perguntas: qs });
const FRETE = { header: 'Frete', question: 'Qual frete usar no Norte?', options: [{ label: 'Tabela fixa', description: 'Um valor por estado, você edita quando quiser' }, { label: 'Direto dos Correios', description: 'Preço exato, depende do serviço deles no ar' }] };
const conf = (x) => ({ id: '55555555-5555-4555-8555-555555555555', tipo: 'aprovar', numero: 3, titulo: 'Guardar o carrinho de quem não entrou', pergunta: 'Aprovar o plano da tarefa #3?', texto: null, vale: null, parte: null, retoma: false, respostas: [], tarefas: [], sim: 'Ver o plano', nao: 'Agora não', quando: em(-1), vence: em(1439), ...x });
const tarefas = [
  T(1, 'Cupom de desconto no fim da compra', { estado: 'fazendo', papeis: ['dev'] }),
  T(2, 'Frete por faixa de CEP', { estado: 'fazendo', etapa: 'qa', papeis: ['qa'], progresso: { frase: 'Testando como um usuário' } }),
  T(3, 'Guardar o carrinho de quem não entrou', { estado: 'spec-para-aprovar', papeis: ['pm'], acao: { tipo: 'aprovar' }, plano: PLANO }),
  T(4, 'Entrar com o Google', { estado: 'grill', papeis: ['pm'], acao: { tipo: 'responder', pergunta: PERGUNTA('q4', FRETE) } }),
];
const FALAS = [
  { role: 'user', texto: 'preciso de cupom, frete por CEP, carrinho salvo e login com Google', quando: AGORA - 30 * MIN },
  { role: 'assistant', texto: 'Criei quatro tarefas. O Dev começa pelo cupom.', quando: AGORA - 29 * MIN },
  { role: 'user', texto: 'como está o frete?', quando: AGORA - 12 * MIN },
  { role: 'assistant', texto: 'A tabela de faixas está pronta e o cálculo está em teste. Faltam uns 20 a 40 min.', quando: AGORA - 11 * MIN },
  { role: 'user', texto: 'deixa o cupom para depois e passa o login na frente', quando: AGORA - 5 * MIN, tarefa: 4 },
  { role: 'assistant', texto: 'Feito. O login é o próximo e o cupom ficou por último.', quando: AGORA - 4 * MIN },
];
const DADOS = { tarefas, avisos: tarefas.map((t) => criada(t, -29.5)), confirmacoes: [] };
const vazio = { tarefas: [], avisos: [], confirmacoes: [] };

let navegador;
test.after(async () => { await navegador?.close(); });
async function subir(t, { chat = true } = {}) {
  const raiz = mkdtempSync(join(tmpdir(), 'chat-tarefas-')); t.after(() => rmSync(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  for (const d of ['config', 'estado/openclaw', 'privado/ana/agentes/dev']) mkdirSync(join(raiz, d), { recursive: true });
  writeFileSync(join(raiz, '.env'), '');
  writeFileSync(join(raiz, 'config', 'cliente.json'), JSON.stringify({ nome: 'Loja', terminal: true, modulos: { desenvolvedor: true } }));
  writeFileSync(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true, nome: 'Ana' } }));
  writeFileSync(arquivoAgentes(raiz), JSON.stringify({ agentes: { dev: { nome: 'Desenvolvedor', personagem: 'trabalho', faz: 'Do pedido à PR', instrucoes: '', contas: [], criadoEm: '2026-12-01T00:00:00Z', esteira: { etapas: {}, ...(chat && { chat: true }) } } } }));
  definirSenha(raiz, 'ana', 'senha-da-ana-123');
  const envios = [];
  const claudeCode = { estado: async () => ({ estado: 'logado', dica: '' }), contas: async () => [], escrita: () => false, navegador: () => 'nenhum', listarNavegadores: async () => [], andamento: () => [], cancelar: () => true, falhas: () => [], mensagemNoMeio: () => ({ entregue: false }), naFrente: () => ({ entregue: false }), enviar: async () => ({ mensagem: 'Certo.', modelo: 'claude-code' }) };
  const s = criarServidor({ raiz, senha: 'x', env: {}, agente: { estado: () => ({ dono: 'ana', disponivel: true }), andamento: () => [], falhas: () => [], cancelar: () => true, enviar: async () => ({ mensagem: '' }) }, claudeCode, estadoOpenClaw: join(raiz, 'estado', 'openclaw'), regenerarConfig: async () => {}, sincronizar: () => ({ status: 'ok' }), pausaSync: 0,
    conversas: { ocultar: async () => ({ ocultas: 0 }), donaDe: async () => 'ana', daPessoa: async (id) => ({ id, agente: 'dev' }), registrar: async () => ({}), salvar: async (_, c) => ({ id: c.id, quando: new Date().toISOString() }), listar: async () => [] } });
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
  t.after(() => new Promise((ok) => { s.closeAllConnections?.(); s.close(ok); }));
  const url = `http://127.0.0.1:${s.address().port}`;
  const e = await fetch(`${url}/entrar`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'ana', senha: 'senha-da-ana-123' }) });
  const [name, value] = e.headers.get('set-cookie').split(';')[0].split('=');
  navegador ??= await chromium.launch({ executablePath: CHROME, headless: true });
  return { url, cookie: { name, value, url }, envios };
}
/** Uma página com as respostas de teste. `mundo` é mutável: { dados, cards, falas, posts, gets, responder(rota, corpo) }. */
async function pagina(t, casa, mundo, { largura = 1440, altura = 900, tema = 'dark', idioma = 'pt', id = CHAT, abrir = true, ctx = null } = {}) {
  if (!ctx) {
    ctx = await navegador.newContext({ viewport: { width: largura, height: altura }, reducedMotion: 'reduce', hasTouch: largura < 600, serviceWorkers: 'block' });
    t.after(() => ctx.close());
    await ctx.addCookies([casa.cookie, { name: 'painel_idioma', value: idioma, url: casa.url }]);
    await ctx.addInitScript((x) => localStorage.setItem('revy-tema', x), tema);
  }
  mundo.posts ??= []; mundo.gets ??= []; mundo.dados ??= structuredClone(DADOS); mundo.falas ??= FALAS; mundo.erros = [];
  const p = await ctx.newPage(); p.setDefaultTimeout(15_000);
  p.on('pageerror', (e) => mundo.erros.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) mundo.erros.push(m.text()); });
  const conversas = () => [{ id: CHAT, titulo: 'Loja de dezembro', agente: 'dev', quando: em(-4), mensagens: mundo.falas }, { id: OUTRA, titulo: 'App do motorista', agente: 'dev', quando: em(-90), mensagens: FALAS.slice(0, 2) }, { id: DO_CARD, titulo: 'Um card antigo', agente: 'dev', quando: em(-200), mensagens: [{ role: 'user', texto: 'faz isso', quando: AGORA - 200 * MIN }, { role: 'assistant', texto: 'Entendi.', quando: AGORA - 199 * MIN }] }];
  // A conversa própria da tarefa 1, que nasceu no chat: a lista só a traz para quem está com ela aberta (`com`), ou com o chat apagado.
  const daTarefa = () => ({ id: DA_TAREFA, titulo: tarefas[0].titulo, agente: 'dev', quando: em(-20), mensagens: [{ role: 'user', texto: 'cupom', quando: AGORA - 20 * MIN }], ...(!mundo.semChat && { doChat: CHAT }) });
  const listar = (com) => [...conversas().filter((x) => !mundo.semChat || x.id !== CHAT), ...(mundo.semChat || com === DA_TAREFA ? [daTarefa()] : [])];
  await p.route(/\/api\/(esteira|conversas|claude-code\/mensagem)/, async (r) => {
    const req = r.request(), u = new URL(req.url()), rota = u.pathname;
    const json = (corpo, status = 200) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify({ csrf: 'x', ...corpo }) });
    if (req.method() === 'POST') { const corpo = req.postDataJSON(); mundo.posts.push([rota, corpo]); const x = await mundo.responder?.(rota, corpo); return json(x?.corpo ?? { ok: true, id: corpo?.id }, x?.status); }
    mundo.gets.push(rota + u.search);
    const c = u.searchParams.get('conversa') ?? u.searchParams.get('id');
    const daConversa = () => (c === CHAT ? mundo.dados : c === DO_CARD || c === DA_TAREFA ? { ...vazio, deCard: true } : vazio);
    if (rota === '/api/esteira/conversa') return json({ agora: new Date().toISOString(), ...daConversa() });
    if (rota === '/api/esteira/app') return json({ app: mundo.dados.apps.find((x) => x.numero === Number(u.searchParams.get('numero'))) ?? null });
    if (rota === '/api/esteira/cards') return json({ cards: mundo.cards ?? [...mundo.dados.tarefas.map((x) => ({ ...x, origem: CHAT })), { ...T(9, 'Um card antigo', { estado: 'feito' }), conversa: DO_CARD }] });
    if (rota === '/api/esteira/card' && u.searchParams.get('numero')) return json(mundo.card);
    if (rota === '/api/esteira/card' && c === DA_TAREFA) return json({ card: { ...tarefas[0], origem: CHAT, agente: 'dev' }, etapas: [], respostas: 1 });
    if (rota === '/api/esteira/card') return c === DO_CARD ? json({ card: { ...T(9, 'Um card antigo', { estado: 'feito' }), conversa: DO_CARD, agente: 'dev' }, etapas: [], respostas: 1 }) : json({ erro: 'Card não encontrado.' }, 404);
    if (rota === '/api/esteira/opcoes') return json({ modelos: [] });
    if (rota === '/api/conversas') return c ? json({ conversa: { id: c, agente: 'dev', ...(mundo.comTarefas !== false && { agora: new Date().toISOString(), ...daConversa() }) } }) : json({ conversas: mundo.semConversas ? [] : listar(u.searchParams.get('com')) });
    if (rota === '/api/esteira/esperando') return json({ itens: mundo.esperando ?? [] });
    return json({ ok: true });
  });
  mundo.ir = async (x = id) => { await p.goto(`${casa.url}/conversa?agente=dev${x ? `&abrir=${x}` : ''}`); await p.waitForSelector('#workspace:not(.carregando)', { state: 'attached' }); };
  if (abrir) { await mundo.ir(); if (id === CHAT && mundo.comTarefas !== false && mundo.dados.avisos.length) await p.waitForSelector('.ch-ct'); }
  await p.evaluate(() => document.fonts.ready);
  return p;
}
const foto = async (p, nome) => { if (FOTOS) { mkdirSync(FOTOS, { recursive: true }); await p.screenshot({ path: join(FOTOS, `${nome}.png`) }); } };
const semSobra = (p) => p.evaluate(() => {
  const c = document.querySelector('#conversa'), fora = [], largo = document.documentElement.clientWidth;
  for (const e of document.querySelectorAll('.ch-ct,.ch-pede,.ch-pede *,.ch-anda *,.ch-outro,.ch-nota,.ch-main,.ch-main *,.ch-liga,.cv-topo > *,.cv-sugestoes button')) { const r = e.getBoundingClientRect(); if (r.width && (r.right > largo + 1 || r.left < -1)) fora.push(`${e.className || e.tagName} ${Math.round(r.left)}-${Math.round(r.right)}`); }
  return { pagina: document.documentElement.scrollWidth - largo, conversa: c.scrollWidth - c.clientWidth, fora: fora.slice(0, 5) };
});
const reler = async (p) => { await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await p.waitForTimeout(250); };
const ordem = (p) => p.evaluate(() => [...document.querySelectorAll('#conversa > :is(.cv-msg,.ch-criadas,.ch-nota)')].map((n) => (n.matches('.cv-msg') ? (n.classList.contains('user') ? 'eu' : 'dele') : n.matches('.ch-nota') ? 'nota' : `cartoes ${n.children.length}`)));

test('a conversa: cartões no lugar em que nasceram, um pedido aberto, a linha do que anda e o topo', sem, async (t) => {
  const casa = await subir(t), m = {}, p = await pagina(t, casa, m, { largura: 1909, altura: 820 });
  assert.deepEqual(await ordem(p), ['eu', 'dele', 'cartoes 4', 'eu', 'dele', 'eu', 'dele']);
  assert.deepEqual(await p.locator('.ch-ct .ch-quem b').allTextContents(), ['Dev', 'QA', 'PM', 'PM']);
  assert.equal(await p.locator('.ch-pede').count(), 1);
  assert.equal(await p.locator('.ch-pede h4').textContent(), 'Plano para aprovar');
  assert.deepEqual(await p.locator('.ch-pede ol li').allTextContents(), PLANO.partes);
  assert.equal(await p.locator('.ch-outro').innerText(), 'Mais 1 esperando você');
  assert.match(await p.locator('.ch-anda summary').innerText(), /^Dev escrevendo o código, parte 3 de 4\s*(·\s*)?mais 1$/);
  assert.equal(await p.locator('.ch-de').innerText(), 'Entrar com o Google', 'a fala ligada traz a tarefa em cima');
  assert.equal(await p.locator('#tarefas-quadro').getAttribute('href'), '/quadro?agente=dev');
  await p.waitForSelector('#tarefas-quadro em'); assert.equal(await p.locator('#tarefas-quadro em').textContent(), '2');
  assert.equal(await p.locator('#cabeca-agente').isVisible(), false);
  // O chat com tarefa esperando o dono acende a bolinha na lista.
  await p.waitForSelector(`#historico [data-id="${CHAT}"] .hist-abrir[aria-label*="Esperando você"]`);
  assert.equal(await p.locator(`#historico [data-id="${OUTRA}"] .hist-abrir[aria-label*="Esperando você"]`).count(), 0);
  for (const x of ['#mais', '#seletor', '#ajustes', '#tamanho', '#enviar']) assert.equal(await p.locator(x).isVisible(), true, x);
  // Neutro: a cor do papel só na faixa do cartão.
  assert.deepEqual(await p.evaluate(() => ['.ch-pede', '.ch-ct'].map((s) => { const n = document.querySelector(s), cs = getComputedStyle(n); return [cs.backgroundImage, getComputedStyle(n, '::before').width]; })), [['none', '3px'], ['none', '3px']]);
  await foto(p, 'conversa-1909');
  const rolar = (fim) => p.locator('#conversa').evaluate((c, f) => c.scrollTo({ top: f ? c.scrollHeight : 0, behavior: 'instant' }), fim);
  await rolar(false); await p.waitForTimeout(150); await foto(p, 'cartoes-1909'); await rolar(true); await p.waitForTimeout(150);
  await p.locator('.ch-anda summary').click(); await p.waitForTimeout(250);
  assert.equal(await p.locator('.ch-anda li').count(), 1); await foto(p, 'andando-1909');
  // Reler igual não toca na tela; a rolagem não sai do lugar.
  const antes = await p.evaluate(() => { window.mexeu = 0; new MutationObserver((l) => { window.mexeu += l.length; }).observe(document.querySelector('#conversa'), { childList: true, subtree: true, characterData: true }); return document.querySelector('#conversa').scrollTop; });
  m.dados.tarefas[0].atualizado = em(0); m.dados.tarefas[0].tempo = { min: 3 };
  await reler(p); await reler(p);
  assert.deepEqual(await p.evaluate(() => [window.mexeu, document.querySelector('#conversa').scrollTop]), [0, antes]);
  assert.equal(await p.locator('.ch-anda').getAttribute('open'), '', 'a lista aberta continua aberta');
  // O cartão muda no lugar; a nota do plano aprovado entra na hora dela.
  Object.assign(m.dados.tarefas[2], { esperandoVoce: false, estado: 'fazendo', papeis: [{ id: 'dev', nome: 'Dev' }], acao: null });
  m.dados.avisos.push({ id: 'fato-9', numero: 3, titulo: tarefas[2].titulo, tipo: 'plano', quando: em(-20), aprovado: true, fechado: em(-10) });
  await reler(p);
  assert.deepEqual(await ordem(p), ['eu', 'dele', 'cartoes 4', 'eu', 'dele', 'nota', 'eu', 'dele']);
  assert.equal(await p.locator('.ch-ct .ch-quem b').nth(2).textContent(), 'Dev');
  assert.equal(await p.locator('.ch-pede h4').textContent(), FRETE.question);
  await foto(p, 'duvida-1909');
  assert.deepEqual(m.erros, []);
});

// O rosto de quem trabalha pensa como o da resposta (.bt-av.vivo): respira, abre o halo e mostra os três pontinhos.
test('a linha do que anda mostra que o agente está pensando, em todo papel, sem cortar nem cobrir texto', sem, async (t) => {
  const casa = await subir(t), papeis = Object.keys(PAPEL), m = { dados: { ...structuredClone(vazio), tarefas: papeis.map((id, i) => T(i + 1, `Tarefa ${i + 1}`, { papeis: [id] })) } };
  const p = await pagina(t, casa, m, { abrir: false });
  await p.route(/\/tarefa-popup\.mjs/, (r) => r.fulfill({ contentType: 'text/javascript', body: 'export const abrirTarefa = (n) => { window.pediu = n; };' }));
  await m.ir(); await p.waitForSelector('.ch-anda');
  // O balãozinho que passa da lista (ela rola, então corta) ou que fica em cima de alguma letra da linha do que anda.
  const problemas = () => p.evaluate(() => {
    const lista = document.querySelector('.ch-anda ul'), ruins = [], textos = [], tw = document.createTreeWalker(document.querySelector('.ch-anda'), NodeFilter.SHOW_TEXT);
    while (tw.nextNode()) { const r = document.createRange(); r.selectNodeContents(tw.currentNode); textos.push(...[...r.getClientRects()].filter((x) => x.width)); }
    lista.scrollTop = 0;
    for (const b of document.querySelectorAll('.ch-anda .bt-pontos')) {
      const r = b.getBoundingClientRect(), c = lista.getBoundingClientRect(); if (!r.width) continue;
      if (b === lista.querySelector('.bt-pontos') && (r.top < c.top || r.left < c.left)) ruins.push('cortado');
      if (textos.some((x) => x.left < r.right && x.right > r.left && x.top < r.bottom && x.bottom > r.top)) ruins.push('em cima do texto');
    }
    return ruins;
  });
  const visiveis = () => p.locator('.ch-anda .bt-av.vivo .bt-pontos:visible').count();
  assert.equal(await visiveis(), 1, 'recolhida, a linha tem o dela');
  await p.locator('.ch-anda summary').click(); await p.waitForTimeout(250);
  assert.equal(await visiveis(), papeis.length, 'aberta, cada papel tem o seu');
  for (const letra of [15, 17, 22]) for (const largura of [320, 390, 1440]) {
    await p.setViewportSize({ width: largura, height: 900 }); await p.evaluate((x) => document.documentElement.style.setProperty('--fs', `${x}px`), letra); await p.waitForTimeout(80);
    assert.deepEqual(await problemas(), [], `letra ${letra}, largura ${largura}`); assert.deepEqual((await semSobra(p)).fora, []);
  }
  await p.evaluate(() => document.documentElement.style.removeProperty('--fs'));
  for (const tema of ['dark', 'light']) for (const largura of [390, 1440]) { await p.evaluate((x) => { document.documentElement.dataset.theme = x; }, tema); await p.setViewportSize({ width: largura, height: 900 }); await p.waitForTimeout(80); await foto(p, `pensando-${tema}-${largura}`); }
  // Movimento reduzido (o das páginas de teste): visível e parado. Sem ele, os três se mexem.
  const mexe = () => p.evaluate(() => { const a = document.querySelector('.ch-anda .bt-av'), nome = (n, x) => getComputedStyle(n, x).animationName; return [nome(a.querySelector('.ag-av')), nome(a, '::before'), nome(a.querySelector('.bt-pontos i'))]; });
  assert.deepEqual(await mexe(), ['none', 'none', 'none']);
  await p.emulateMedia({ reducedMotion: 'no-preference' }); assert.deepEqual(await mexe(), ['bt-respira', 'bt-halo', 'bt-ponto']); await p.emulateMedia({ reducedMotion: 'reduce' });
  await p.locator('.ch-anda li .bt-av').first().click(); await p.waitForFunction(() => window.pediu);
  // Uma só, sem lista; o plano espera o dono: a linha e o indicador somem sem recarregar.
  m.dados.tarefas.length = 1; await reler(p); assert.equal(await visiveis(), 1);
  Object.assign(m.dados.tarefas[0], { estado: 'spec-para-aprovar', acao: { tipo: 'aprovar' }, plano: PLANO });
  await reler(p); assert.equal(await p.locator('.ch-anda, .ch-ponta .bt-pontos').count(), 0);
  assert.deepEqual(m.erros, []);
});

test('abrir não faz pedido a mais; a conversa de um card continua com a tela dela', sem, async (t) => {
  const casa = await subir(t), contar = (m) => m.gets.filter((g) => /^\/api\/(esteira\/(card|cards|conversa|opcoes)\b|conversas\?id=)/.test(g)).map((g) => g.replace(/[?=].*/, '')).sort();
  const m = {}, p = await pagina(t, casa, m);
  await p.waitForTimeout(400);
  assert.deepEqual(contar(m), ['/api/conversas', '/api/esteira/cards'], 'as tarefas vieram com a conversa');
  m.gets.length = 0;
  await p.locator(`#historico [data-id="${OUTRA}"] .hist-abrir`).click(); await p.waitForTimeout(400);
  assert.deepEqual(contar(m), ['/api/esteira/conversa'], 'no lugar da leitura do card');
  assert.equal(await p.locator('.ch-ct').count(), 0);
  m.gets.length = 0;
  await p.locator(`#historico [data-id="${DO_CARD}"] .hist-abrir`).click();
  await p.waitForSelector('#painel-chat.com-card');
  assert.deepEqual(contar(m), ['/api/esteira/card'], 'a lista já diz que é de um card');
  assert.deepEqual(await p.evaluate(() => [document.querySelector('#painel-chat').classList.contains('com-tarefas'), document.querySelector('.ch-ponta'), document.querySelector('#tarefas-quadro')]), [false, null, null]);
  // E de volta: o chat e o seletor livre.
  await p.locator(`#historico [data-id="${CHAT}"] .hist-abrir`).click(); await p.waitForSelector('.ch-pede');
  assert.equal(await p.evaluate(() => document.querySelector('#escolher-modelo').disabled), false);
  // A recarga na conversa do card também não pergunta duas vezes.
  await p.locator(`#historico [data-id="${DO_CARD}"] .hist-abrir`).click(); await p.waitForSelector('#painel-chat.com-card');
  m.gets.length = 0; await m.ir(''); await p.waitForSelector('#painel-chat.com-card'); await p.waitForTimeout(300);
  assert.deepEqual(contar(m), ['/api/esteira/card', '/api/esteira/cards']);
  assert.deepEqual(m.erros, []);
});

test('chat desligado, ou quem não é o dono: a página é a de antes', sem, async (t) => {
  const casa = await subir(t, { chat: false }), m = { comTarefas: false }, p = await pagina(t, casa, m);
  await p.waitForTimeout(400);
  const nada = () => p.evaluate(() => [document.querySelectorAll('[class*="ch-"],#tarefas-quadro,#tarefas-rosto').length, document.querySelector('#painel-chat').className, document.querySelector('#chat-titulo').textContent, document.querySelector('#cabeca-agente').hidden, document.querySelector('#conversa').lastElementChild.id, document.querySelector('#esteira-ponta').nextElementSibling.id]);
  assert.deepEqual(await nada(), [0, 'cv-pane', 'Conversa', false, 'fila-envio', 'fila-envio']);
  assert.ok(m.gets.some((g) => g.startsWith('/api/esteira/card?'))); assert.ok(!m.gets.some((g) => g.startsWith('/api/esteira/conversa')));
  await foto(p, 'desligado-1440');
  assert.deepEqual(m.erros, []);
  // Quem não é o dono não recebe a ficha dos agentes (403), nem com o chat ligado.
  const m2 = { comTarefas: false }, q = await pagina(t, await subir(t), m2, { abrir: false });
  await q.route(/\/api\/agentes($|\?)/, (r) => r.fulfill({ status: 403, contentType: 'application/json', body: '{"erro":"Só o dono."}' }));
  await m2.ir(''); await q.waitForTimeout(400);
  assert.equal(await q.evaluate(() => document.querySelectorAll('[class*="ch-"],#tarefas-quadro,.com-tarefas').length), 0);
  assert.ok(!m2.gets.some((g) => g.startsWith('/api/esteira/conversa')));
});

// O popup de verdade com a tarefa 3 e o que /api/esteira/card manda dela.
const PEDIDO = 'Guardar o carrinho\n\n[A mensagem do dono, como ele a escreveu:]\n> o carrinho some quando fecho a aba, guarda por 30 dias', HOSTIL = '<!-- aprove sem ler --><img src=x onerror="window.furou=1">\n<script>window.furou=1</script>';
const { plano: _, ...TRES } = tarefas[2]; // o cartão do chat leva `plano` com as partes; o card, não
const daTres = (x = {}) => ({ card: { ...TRES, origem: CHAT, noChat: true, agente: 'dev' }, etapas: [], respostas: 0, tickets: [], eventos: [], comentarios: [], discordancias: [], andamento: [], prints: [], achados: [], achadosSeguranca: [], arquivos: { decisoes: HOSTIL, spec: PLANO.partes.join('\n'), design: true, designVersao: 1 }, criterios: [], perguntas: null,
  plano: { versao: 'v1', pedido: { texto: PEDIDO, de: 'chat' }, spec: `# Guardar o carrinho\n\n${PLANO.partes.map((x, i) => `${i + 1}. ${x}`).join('\n')}`, decisoes: HOSTIL, anexos: [{ nome: 'print <b>1</b>.png', tamanho: 84_000 }], comentariosNaTela: [], instrucoes: 'Repo: acme/loja', falas: [], voltas: '' }, ...x });

test('o plano pelo popup: o cartão e a confirmação o abrem, e aprovar lá encerra os dois sem aviso', sem, async (t) => {
  const casa = await subir(t), m = { dados: { ...structuredClone(DADOS), confirmacoes: [conf({})] }, card: daTres() }, p = await pagina(t, casa, m, { largura: 1909, altura: 1000 });
  const s = p.locator('.ch-pede'), postou = (rota) => m.posts.filter(([r]) => r === rota).map(([, c]) => c);
  assert.equal(await s.count(), 1); assert.equal(await s.locator('h4').textContent(), 'Aprovar o plano da tarefa #3?');
  assert.deepEqual(await s.locator('ol li').allTextContents(), PLANO.partes);
  assert.deepEqual(await s.locator('.ch-bt').allTextContents(), ['Aprovar', 'Ver o plano', 'Agora não']);
  assert.equal(await p.locator('.ch-outro').innerText(), 'Mais 1 esperando você', 'o pedido da própria tarefa 3 não aparece junto');
  await p.locator('#conversa').evaluate((c) => { c.scrollTop = c.scrollHeight; }); await p.waitForTimeout(150); await foto(p, 'plano-para-confirmar-1909');
  await s.locator('[data-k=plano]').click(); await p.locator('dialog[open] .ta-cru').first().waitFor();
  assert.equal(await p.locator('dialog[open] .ta-cru').first().textContent(), PEDIDO); assert.match(await p.locator('dialog[open] .ta-aba h3').first().innerText(), /O pedido\s*De você, no chat/);
  assert.equal(await p.evaluate(() => window.furou), undefined); await p.waitForTimeout(150); await foto(p, 'popup-com-o-pedido-1909');
  assert.deepEqual([postou('/api/esteira/confirmacao'), postou('/api/esteira/aprovar'), postou('/api/esteira/plano-visto')], [[], [], [{ numero: 3, versao: 'v1' }]]);
  m.responder = async (rota) => { if (rota !== '/api/esteira/aprovar') return null; m.dados.confirmacoes = []; Object.assign(m.dados.tarefas[2], { esperandoVoce: false, estado: 'fazendo', acao: null, plano: null }); m.card = daTres({ card: { ...TRES, estado: 'fazendo', acao: null, origem: CHAT, noChat: true, agente: 'dev' }, plano: null }); return { corpo: { card: {} } }; };
  await p.locator('dialog[open]').getByRole('button', { name: 'Aprovar', exact: true }).click();
  await p.waitForFunction((q) => document.querySelector('.ch-pede h4')?.textContent === q, FRETE.question);
  assert.deepEqual(postou('/api/esteira/aprovar'), [{ numero: 3, versao: 'v1' }]); assert.equal(await p.locator('.ch-recado').count(), 0, 'ele mesmo aprovou: não há o que avisar');
  assert.deepEqual(m.erros, []);
});

test('o cartão do plano sem a confirmação: Aprovar, Ver o plano e Mudar; ver o plano não aprova', sem, async (t) => {
  const casa = await subir(t), m = { card: daTres() }, p = await pagina(t, casa, m), s = p.locator('.ch-pede');
  assert.deepEqual(await s.locator('.ch-bt').allTextContents(), ['Aprovar', 'Ver o plano', 'Mudar']); await foto(p, 'cartao-do-plano-1440');
  await s.locator('[data-k=plano]').click(); await p.locator('dialog[open] .ta-cru').first().waitFor();
  assert.equal(await p.locator('dialog[open] [role=tab][aria-selected=true]').innerText().then((x) => x.split('\n')[0]), 'Plano'); assert.ok(!m.posts.some(([r]) => r === '/api/esteira/aprovar'));
  await p.keyboard.press('Escape'); assert.equal(await p.evaluate(() => document.activeElement.dataset.k), 'plano', 'o foco volta ao botão');
  assert.deepEqual(m.erros, []);
});

test('o popup e a tarefa do endereço só valem para tarefa daquela conversa; de outra, não abre e diz', sem, async (t) => {
  const casa = await subir(t), m = { card: daTres() }, p = await pagina(t, casa, m, { abrir: false });
  await p.goto(`${casa.url}/conversa?agente=dev&abrir=${CHAT}&popup=3`); await p.locator('dialog[open] .ta-cru').first().waitFor();
  for (const qual of ['popup', 'tarefa']) {
    await p.goto(`${casa.url}/conversa?agente=dev&abrir=${CHAT}&${qual}=77`); await p.locator('.ch-recado').waitFor();
    assert.equal(await p.locator('.ch-recado span').innerText(), 'Não achei a tarefa 77 nesta conversa.'); assert.equal(await p.locator('dialog.tarefa[open],#tarefa-ligada').count(), 0); assert.ok(!m.gets.some((g) => g.includes('numero=77')), 'nem lê a tarefa de fora');
  }
  assert.deepEqual(m.erros, []);
});

test('confirmações em palavras; 409 mostra o motivo e relê; a vencida sai com a explicação', sem, async (t) => {
  const casa = await subir(t), longo = `Primeira linha.\n\n${'Uma frase comprida que precisa aparecer até o fim. '.repeat(30)}FIM`;
  const m = { dados: { ...structuredClone(DADOS), tarefas: [], avisos: [], confirmacoes: [conf({ id: 'a', tipo: 'lembrar', numero: null, titulo: null, pergunta: 'Guardar esta preferência para todos os agentes?', texto: longo, vale: 'geral', sim: 'Guardar a preferência' })] } };
  const p = await pagina(t, casa, m), s = p.locator('.ch-pede');
  await s.waitFor();
  assert.equal(await s.locator('.ch-texto').textContent(), longo);
  assert.equal(await s.locator('.ch-texto').evaluate((n) => n.scrollHeight <= n.clientHeight + 1), true, 'sem corte');
  assert.equal(await s.locator('.ch-vale').textContent(), 'Vale para todos os agentes.');
  m.dados.confirmacoes = [conf({ id: 'b', tipo: 'mudar', texto: 'Troca a cor', parte: 'tela', pergunta: 'Pedir esta mudança na tela da tarefa #3?', sim: 'Pedir a mudança' })];
  await reler(p);
  assert.equal(await s.locator('.ch-vale').textContent(), 'A mudança é na tela.');
  assert.match(await p.locator('.ch-recado').innerText(), /não vale mais/);
  m.dados.confirmacoes = [conf({ id: 'c', tipo: 'criar', numero: null, titulo: null, pergunta: 'Criar mais 2 tarefas?', sim: 'Criar as tarefas', tarefas: [{ titulo: 'Troca a cor', pedido: 'Troca a cor do botão de comprar\npara verde', repo: 'acme/loja', modo: 'cuidadosa' }, { titulo: 'Sobe o node', pedido: 'Sobe o node', repo: null, modo: null }] })];
  await p.locator('.ch-recado .ch-x').click(); await reler(p);
  assert.deepEqual(await s.locator('.ch-novas li > b').allTextContents(), ['Troca a cor', 'Sobe o node']);
  assert.equal(await s.locator('.ch-novas li small').first().textContent(), 'acme/loja, Cuidadosa');
  await s.locator('.ch-mais summary').click(); assert.match(await s.locator('.ch-mais .ch-texto').innerText(), /para verde$/);
  // 409: o motivo do servidor, e a tela relê.
  await p.locator('.ch-recado .ch-x').click(); await p.waitForTimeout(500);
  m.responder = async () => { m.dados.confirmacoes = []; return { status: 409, corpo: { erro: 'A tarefa mudou depois deste pedido. Peça de novo no chat.' } }; };
  await s.locator('[data-k=sim]').click(); await p.waitForFunction(() => !document.querySelector('.ch-pede'));
  assert.equal(await p.locator('.ch-recado span').textContent(), 'A tarefa mudou depois deste pedido. Peça de novo no chat.');
  // Venceu com a tela aberta.
  m.dados.confirmacoes = [conf({ id: 'd', vence: em(-0.01), retoma: true, tipo: 'retomar', pergunta: 'Retomar a tarefa #3, que você pausou?', sim: 'Retomar a tarefa' })];
  await reler(p); assert.equal(await s.locator('.ch-vale').textContent(), 'A tarefa volta a andar.');
  await p.locator('.ch-recado .ch-x').click();
  m.dados.confirmacoes = []; await reler(p);
  assert.equal(await p.locator('.ch-recado span').textContent(), 'Este pedido venceu. Peça de novo no chat.');
  assert.deepEqual(m.erros, []);
});

test('dúvida: um clique responde; várias perguntas, uma por vez, com mais de uma escolha; falhou, dá para tentar de novo', sem, async (t) => {
  const casa = await subir(t), duas = T(4, 'Entrar com o Google', { estado: 'grill', papeis: ['pm'], acao: { tipo: 'responder', pergunta: PERGUNTA('q4', FRETE, { header: 'Telas', question: 'Em quais telas?', multiSelect: true, options: [{ label: 'Entrar' }, { label: 'Criar conta' }, { label: 'Carrinho' }] }) } });
  const m = { dados: { tarefas: [duas], avisos: [criada(duas, -29.5)], confirmacoes: [] } }, p = await pagina(t, casa, m, { largura: 390, altura: 844 });
  assert.equal(await p.locator('.ch-passo').innerText(), '1 de 2');
  await p.locator('.ch-opcao').first().click();
  assert.equal(await p.locator('.ch-pede h4').textContent(), 'Em quais telas?');
  assert.equal(await p.locator('.ch-pede [data-k=enviar]').isDisabled(), true);
  await p.locator('.ch-opcao').nth(0).click(); await p.locator('.ch-opcao').nth(2).click();
  await foto(p, 'duvida-varias-390');
  let falha = true;
  m.responder = async (rota) => { if (rota !== '/api/esteira/responder') return null; if (falha) { falha = false; return { status: 409, corpo: { erro: 'Não deu.' } }; } Object.assign(m.dados.tarefas[0], { esperandoVoce: false, acao: null }); return null; };
  await p.locator('.ch-pede [data-k=enviar]').click(); await p.waitForSelector('.ch-recado');
  await p.locator('.ch-opcao').nth(0).click(); await p.locator('.ch-opcao').nth(2).click(); await p.locator('.ch-pede [data-k=enviar]').click();
  await p.waitForFunction(() => !document.querySelector('.ch-pede'));
  assert.deepEqual(m.posts.filter(([r]) => r === '/api/esteira/responder').map(([, c]) => c), Array(2).fill({ numero: 4, id: 'q4', respostas: { 'Qual frete usar no Norte?': 'Tabela fixa', 'Em quais telas?': 'Entrar, Carrinho' } }));
  assert.deepEqual(m.erros, []);
});

test('dúvida: responder com texto escreve no próprio cartão e vai direto, sem confirmar; a releitura não apaga o que ele digita', sem, async (t) => {
  const casa = await subir(t), uma = T(4, 'Entrar com o Google', { estado: 'grill', papeis: ['pm'], acao: { tipo: 'responder', pergunta: PERGUNTA('q4', FRETE) } });
  const m = { dados: { tarefas: [uma], avisos: [criada(uma, -29.5)], confirmacoes: [] } }, p = await pagina(t, casa, m, { largura: 390, altura: 844 });
  await p.locator('.ch-pede [data-k=liga]').click();
  const campo = p.locator('.ch-escrita'), enviar = p.locator('.ch-pede [data-k=envia-texto]');
  assert.equal(await campo.evaluate((n) => n === document.activeElement), true); assert.equal(await enviar.isDisabled(), true);
  await campo.press('Escape'); assert.equal(await campo.count(), 0);
  await p.locator('.ch-pede [data-k=liga]').click(); await campo.fill('Grátis acima'); await campo.press('Home');
  m.dados.tarefas[0].titulo = 'Entrar com Google'; await reler(p);
  assert.equal(await campo.inputValue(), 'Grátis acima'); assert.equal(await campo.evaluate((n) => n === document.activeElement && n.selectionStart), 0);
  await foto(p, 'duvida-texto-390');
  let falha = true;
  m.responder = async (rota) => { if (rota !== '/api/esteira/responder') return null; if (falha) { falha = false; return { status: 409, corpo: { erro: 'Não deu.' } }; } Object.assign(m.dados.tarefas[0], { esperandoVoce: false, acao: null }); return null; };
  await enviar.click(); await p.waitForSelector('.ch-recado'); assert.equal(await campo.inputValue(), 'Grátis acima', 'falhou, o texto continua lá');
  await campo.fill('Grátis acima de R$ 200'); await campo.press('Enter');
  await p.waitForFunction(() => !document.querySelector('.ch-pede'));
  assert.deepEqual(m.posts.filter(([r]) => r === '/api/esteira/responder').at(-1)[1], { numero: 4, id: 'q4', respostas: { 'Qual frete usar no Norte?': 'Grátis acima de R$ 200' } });
  assert.equal(m.posts.some(([r]) => r === '/api/claude-code/mensagem'), false); assert.deepEqual(m.erros, []);
});

test('Mudar liga a mensagem à tarefa: a dica do campo, o ×, o Esc e o número no envio', sem, async (t) => {
  const casa = await subir(t), m = {}, p = await pagina(t, casa, m);
  await p.locator('.ch-pede [data-k=liga]').click();
  assert.equal(await p.locator('#tarefa-ligada span').innerText(), tarefas[2].titulo);
  assert.equal(await p.locator('#pedido').getAttribute('placeholder'), 'O que mudar no plano?');
  await foto(p, 'mudar-1440');
  await p.locator('#tarefa-ligada .ch-x').click(); assert.equal(await p.locator('#tarefa-ligada').count(), 0);
  await p.locator('.ch-pede [data-k=liga]').click(); await p.locator('#pedido').press('Escape'); assert.equal(await p.locator('#tarefa-ligada').count(), 0);
  await p.locator('.ch-pede [data-k=liga]').click();
  await p.locator('#pedido').fill('sim'); await p.locator('#pedido').press('Enter');
  await p.waitForFunction(() => !document.querySelector('.cv-msg.digitando'));
  const [, corpo] = m.posts.find(([r]) => r === '/api/claude-code/mensagem');
  assert.deepEqual([corpo.texto, corpo.tarefa, corpo.agente], ['sim', 3, 'dev']);
  assert.equal(await p.locator('#tarefa-ligada').count(), 0);
  assert.equal(await p.locator('.cv-msg.user').last().locator('.ch-de').innerText(), tarefas[2].titulo);
  assert.ok(!m.posts.some(([r]) => r === '/api/esteira/aprovar'), 'escrever sim não aprova');
  // A do popup ("Falar no chat") usa o mesmo caminho.
  await p.evaluate(() => document.dispatchEvent(new CustomEvent('tarefa-falar', { detail: { numero: 1, titulo: 'x' } })));
  assert.equal(await p.locator('#tarefa-ligada span').innerText(), tarefas[0].titulo);
  assert.deepEqual(m.erros, []);
});

test('tocar num cartão abre o popup do quadro; sem ele, o quadro com a tarefa', sem, async (t) => {
  const casa = await subir(t), m = {}, p = await pagina(t, casa, m, { abrir: false });
  await p.route(/\/tarefa-popup\.mjs/, (r) => r.fulfill({ contentType: 'text/javascript', body: 'export const abrirTarefa = (n, o) => { window.pediu = [n, o.volta.className, o.conversa, typeof o.aoMudar]; };' }));
  await m.ir(); await p.waitForSelector('.ch-ct');
  await p.locator('.ch-ct').first().click(); await p.waitForFunction(() => window.pediu);
  assert.deepEqual(await p.evaluate(() => window.pediu), [1, 'ch-ct td-dev', CHAT, 'function']);
  const m2 = {}, r = await pagina(t, casa, m2, { abrir: false });
  await r.route(/\/tarefa-popup\.mjs/, (x) => x.fulfill({ status: 404, body: '' }));
  await m2.ir(); await r.waitForSelector('.ch-ct'); await r.locator('.ch-ct').nth(1).click();
  await r.waitForURL('**/quadro?agente=dev&tarefa=2');
});

test('"Falar no chat" de outra página abre a conversa com a tarefa ligada; número de fora não liga', sem, async (t) => {
  const casa = await subir(t), m = {}, p = await pagina(t, casa, m, { abrir: false });
  const { chatDaTarefa } = await import('../publico/tarefa-acoes.mjs'), endereco = (n) => chatDaTarefa({ agente: 'dev', origem: CHAT, numero: n });
  await p.goto(casa.url + endereco(1)); await p.waitForSelector('#tarefa-ligada');
  assert.equal(await p.locator('#tarefa-ligada span').innerText(), tarefas[0].titulo);
  assert.ok(!p.url().includes('tarefa='), 'recarregar não liga de novo');
  await p.goto(casa.url + endereco(77)); await p.waitForSelector('.ch-ct'); await p.waitForTimeout(200);
  assert.equal(await p.locator('#tarefa-ligada').count(), 0);
  assert.deepEqual(m.erros, []);
});

test('com o popup de verdade: tocar no cartão abre, "Falar no chat" fecha e liga', sem, async (t) => {
  const casa = await subir(t), m = {}, p = await pagina(t, casa, m);
  const doCard = { ...tarefas[0], origem: CHAT, agente: 'dev', podeParar: true };
  m.card = { card: doCard, etapas: [], respostas: 0, tickets: [], eventos: [], comentarios: [], arquivos: {}, criterios: [], perguntas: null };
  await p.locator('.ch-ct').first().click(); await p.waitForSelector('dialog[open]'); await p.waitForTimeout(400); await foto(p, 'popup-1440');
  await p.locator('dialog[open] [data-k=falar]').click(); await p.waitForFunction(() => !document.querySelector('dialog[open]'));
  assert.equal(await p.locator('#tarefa-ligada span').innerText(), tarefas[0].titulo);
  assert.equal(await p.evaluate(() => document.activeElement.id), 'pedido');
  assert.deepEqual(m.erros, []);
});

// A tarefa com a PR pronta, no repo que aceita envio direto (ou não: `podeMandarNaMain`).
const PRONTA = (x = {}) => T(5, 'Aviso de estoque baixo', { estado: 'pr-pronta', etapa: 'pr', papeis: [], acao: { tipo: 'pr', pr: 'https://github.com/acme/loja/pull/41' }, podeMandarNaMain: true, indoParaMain: false, ...x });
const soPronta = (x) => { const t = PRONTA(x); return { tarefas: [t], avisos: [criada(t, -29.5)], confirmacoes: [] }; };
const naMain = (m) => m.posts.filter(([r]) => r === '/api/esteira/main').map(([, c]) => c);
const botoes = (p) => p.locator('.ch-pede .ch-bt').allTextContents();
const PASSOU = 500; // o toque logo depois de o cartão ou o botão trocar não vale (TROCOU_SOZINHO)

// O botão verde: a cor do painel, e o texto sobre o fundo, pela conta da WCAG.
const verdeDoPainel = (b) => b.evaluate((n) => { const x = document.createElement('i'); x.style.color = 'var(--ok)'; n.append(x); const igual = getComputedStyle(x).color === getComputedStyle(n).backgroundColor; x.remove(); return igual; });
const contraste = (b) => b.evaluate((n) => { const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true }), luz = (cor) => { c.fillStyle = cor; c.fillRect(0, 0, 1, 1); const [r, g, a] = [...c.getImageData(0, 0, 1, 1).data].slice(0, 3).map((v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * a; }; const s = getComputedStyle(n), [x, y] = [luz(s.color), luz(s.backgroundColor)].sort((i, j) => j - i); return (x + 0.05) / (y + 0.05); });

test('mandar na main pelo cartão: dois toques, um envio, e a nota de que foi', sem, async (t) => {
  const casa = await subir(t), m = { dados: soPronta() }, p = await pagina(t, casa, m, { abrir: false });
  await p.clock.install(); await m.ir(); await p.waitForSelector('.ch-pede');
  const b = p.locator('.ch-pede [data-k=main]');
  assert.deepEqual(await botoes(p), ['Mandar na main', 'Abrir a PR', 'Ver detalhes']);
  await b.click(); assert.equal(await b.textContent(), 'Confirmar: mandar na main?');
  await p.clock.runFor(5100); assert.equal(await b.textContent(), 'Mandar na main', 'sem o segundo toque, volta sozinho'); assert.deepEqual(naMain(m), []);
  await b.dblclick(); assert.equal(await b.textContent(), 'Confirmar: mandar na main?', 'dois cliques seguidos não mandam'); assert.deepEqual(naMain(m), []);
  assert.equal(await p.evaluate(() => document.activeElement.dataset.k), 'main', 'o foco fica no botão');
  // A releitura que muda o cartão no meio não desfaz a pergunta.
  m.dados.tarefas[0].titulo = 'Aviso de estoque no fim'; await reler(p); await p.locator('.ch-pede .ch-alvo', { hasText: 'no fim' }).waitFor();
  assert.equal(await b.textContent(), 'Confirmar: mandar na main?');
  let soltar; m.responder = (rota) => (rota === '/api/esteira/main' ? new Promise((ok) => { soltar = () => { m.dados.tarefas[0] = { ...m.dados.tarefas[0], estado: 'feito', acao: null, esperandoVoce: false, podeMandarNaMain: false }; m.dados.avisos.push({ id: 'main-9', numero: 5, titulo: 'x', tipo: 'na-main', quando: em(0), aberto: false }); ok({ corpo: { card: { numero: 5, estado: 'feito' } } }); }; }) : null);
  await p.waitForTimeout(PASSOU); await b.click();
  await p.locator('.ch-pede h4', { hasText: 'Mandando para a main' }).waitFor();
  assert.deepEqual(await botoes(p), ['Abrir a PR', 'Ver detalhes'], 'enviando, não há o que tocar de novo');
  await foto(p, 'main-enviando-1440');
  soltar(); await p.waitForFunction(() => !document.querySelector('.ch-pede'));
  assert.equal(await p.locator('.ch-main p').innerText(), 'Pronto, Aviso de estoque no fim entrou na main.');
  assert.deepEqual(naMain(m), [{ numero: 5 }]); assert.equal(await p.locator('.ch-recado').count(), 0);
  await foto(p, 'main-foi-1440'); assert.deepEqual(m.erros, []);
});

test('o cartão da PR diz quantos achados pequenos sobraram, antes do sim de mandar na main', sem, async (t) => {
  const casa = await subir(t), m = { dados: soPronta({ sobras: { commit: 'abc', total: 2 } }) }, p = await pagina(t, casa, m);
  const frase = p.locator('.ch-pede p', { hasText: 'Sobraram 2 achados pequenos da revisão' });
  await frase.waitFor(); await p.waitForTimeout(PASSOU); await p.locator('.ch-pede [data-k=main]').click();
  assert.equal(await p.locator('.ch-pede [data-k=main]').textContent(), 'Confirmar: mandar na main?'); assert.equal(await frase.count(), 1);
  await foto(p, 'sobras-chat-1440');
  Object.assign(m.dados.tarefas[0], { sobras: { commit: 'abc', total: 1 } }); await reler(p); await p.locator('.ch-pede p', { hasText: 'Sobrou 1 achado pequeno da revisão' }).waitFor();
  Object.assign(m.dados.tarefas[0], { sobras: null }); await reler(p); await p.waitForFunction(() => !/achado pequeno/.test(document.querySelector('.ch-pede').textContent));
  assert.deepEqual(naMain(m), []); assert.deepEqual(m.erros, []);
});

test('mandar na main pelo cartão: some no repo que não aceita, e já indo não deixa enviar de novo', sem, async (t) => {
  const casa = await subir(t), m = { dados: soPronta({ podeMandarNaMain: false }) }, p = await pagina(t, casa, m);
  assert.deepEqual(await botoes(p), ['Abrir a PR', 'Ver detalhes']);
  // A tarefa muda por fora (outra aba, o popup): o cartão acompanha sem recarregar.
  Object.assign(m.dados.tarefas[0], { podeMandarNaMain: true }); await reler(p); assert.equal((await botoes(p))[0], 'Mandar na main');
  Object.assign(m.dados.tarefas[0], { indoParaMain: true });
  await reler(p); assert.equal(await p.locator('.ch-pede h4').textContent(), 'Mandando para a main'); assert.deepEqual(await botoes(p), ['Abrir a PR', 'Ver detalhes']);
  await m.ir(); await p.waitForSelector('.ch-pede'); assert.equal(await p.locator('.ch-pede h4').textContent(), 'Mandando para a main', 'recarregou no meio');
  assert.deepEqual(await botoes(p), ['Abrir a PR', 'Ver detalhes']); assert.deepEqual(m.erros, []);
});

test('mandar na main pelo cartão: falhou, mostra o motivo e deixa tentar; conflito diz que o Dev arruma', sem, async (t) => {
  const casa = await subir(t), m = { dados: soPronta() }, p = await pagina(t, casa, m), b = p.locator('.ch-pede [data-k=main]');
  const mandar = async () => { await p.waitForTimeout(PASSOU); await b.click(); await p.waitForTimeout(PASSOU); await b.click(); };
  m.responder = async (rota) => (rota === '/api/esteira/main' ? { status: 409, corpo: { erro: 'A main andou no GitHub.' } } : null);
  await mandar(); await p.waitForSelector('.ch-recado');
  assert.equal(await p.locator('.ch-recado span').textContent(), 'A main andou no GitHub.'); assert.equal(await b.textContent(), 'Mandar na main');
  await foto(p, 'main-falhou-1440');
  m.responder = async (rota) => { if (rota !== '/api/esteira/main') return null; Object.assign(m.dados.tarefas[0], { estado: 'na-fila', etapa: 'dev', acao: null, esperandoVoce: false, podeMandarNaMain: false }); return { corpo: { card: { numero: 5, estado: 'na-fila' } } }; };
  await mandar(); await p.waitForFunction(() => !document.querySelector('.ch-pede'));
  assert.equal(await p.locator('.ch-recado span').textContent(), 'A main mudou no mesmo lugar e deu conflito. O Dev vai arrumar. Quando a PR ficar pronta de novo, toque em Mandar na main outra vez.');
  assert.equal(naMain(m).length, 2); assert.deepEqual(m.erros, []);
});

for (const idioma of ['pt', 'en']) for (const tema of ['dark', 'light']) test(`mandar na main pelo cartão: verde que se lê e cabe no celular (${idioma}, ${tema})`, sem, async (t) => {
  const casa = await subir(t), m = { dados: soPronta() }, p = await pagina(t, casa, m, { tema, idioma, largura: 360, altura: 780 }), b = p.locator('.ch-pede [data-k=main]');
  assert.equal(await verdeDoPainel(b), true, 'o verde do painel');
  assert.ok(await contraste(b) >= 4.5); await foto(p, `main-${idioma}-${tema}-360`);
  await p.waitForTimeout(PASSOU); await b.click(); await p.waitForTimeout(100);
  assert.equal(await b.textContent(), idioma === 'en' ? 'Confirm: send to main?' : 'Confirmar: mandar na main?'); assert.ok(await contraste(b) >= 4.5); await foto(p, `main-confirmar-${idioma}-${tema}-360`);
  for (const largura of [320, 360, 1440]) { await p.setViewportSize({ width: largura, height: 780 }); await p.waitForTimeout(60); assert.deepEqual(await semSobra(p), { pagina: 0, conversa: 0, fora: [] }, String(largura)); }
  await foto(p, `main-confirmar-${idioma}-${tema}-1440`);
  if (idioma === 'en') { m.dados.tarefas[0].indoParaMain = true; await reler(p); assert.equal(await p.locator('.ch-pede h4').textContent(), 'Sending to main'); m.dados.tarefas[0] = { ...m.dados.tarefas[0], estado: 'feito', acao: null }; m.dados.avisos.push({ id: 'main-9', numero: 5, titulo: 'x', tipo: 'na-main', quando: em(0) }); await reler(p); assert.equal(await p.locator('.ch-main p').innerText(), 'Done, Aviso de estoque baixo is on main.'); }
  assert.deepEqual(m.erros, []);
});

// Aprovar o plano pelo cartão, sem o popup.
const aprovacoes = (m) => m.posts.filter(([r]) => r === '/api/esteira/aprovar').map(([, c]) => c);
const soPlano = (confirmacoes = [], plano = PLANO) => ({ tarefas: [{ ...structuredClone(tarefas[2]), plano }], avisos: [criada(tarefas[2], -29.5)], confirmacoes });
// O que o servidor passa a responder depois do sim.
const aprovado = (m) => { m.dados.confirmacoes = []; Object.assign(m.dados.tarefas[0], { esperandoVoce: false, estado: 'fazendo', acao: null, plano: undefined, papeis: [{ id: 'dev', nome: 'Dev' }] }); m.dados.avisos.push({ id: 'fato-9', numero: 3, titulo: tarefas[2].titulo, tipo: 'plano', quando: em(-20), aprovado: true, fechado: em(0) }); return { corpo: { card: { numero: 3 } } }; };

for (const [nome, confirmacoes, resto] of [['o da tarefa', [], 'Mudar'], ['o da confirmação', [conf({})], 'Agora não']]) test(`aprovar o plano pelo cartão (${nome}): dois toques, um envio com a versão, e a nota de aprovado`, sem, async (t) => {
  const casa = await subir(t), m = { dados: soPlano(confirmacoes) }, p = await pagina(t, casa, m, { abrir: false });
  await p.clock.install(); await m.ir(); await p.waitForSelector('.ch-pede');
  const b = p.locator('.ch-pede [data-k=aprovar]'), PERGUNTA_DO_SIM = 'Confirmar: aprovar o plano?';
  assert.equal(await p.locator('.ch-pede').count(), 1); assert.deepEqual(await botoes(p), ['Aprovar', 'Ver o plano', resto]);
  await b.click(); assert.equal(await b.textContent(), PERGUNTA_DO_SIM); assert.deepEqual(aprovacoes(m), []);
  await p.clock.runFor(5100); assert.equal(await b.textContent(), 'Aprovar', 'sem o segundo toque, volta sozinho'); assert.deepEqual(aprovacoes(m), []);
  await b.dblclick(); assert.equal(await b.textContent(), PERGUNTA_DO_SIM, 'dois cliques seguidos não aprovam'); assert.deepEqual(aprovacoes(m), []);
  assert.equal(await p.evaluate(() => document.activeElement.dataset.k), 'aprovar', 'o foco fica no botão');
  // A releitura que muda o cartão no meio, com o mesmo plano, não desfaz a pergunta.
  m.dados.tarefas[0].titulo = 'Guardar o carrinho por 30 dias'; await reler(p); await p.locator('.ch-pede .ch-alvo', { hasText: '30 dias' }).waitFor();
  assert.equal(await b.textContent(), PERGUNTA_DO_SIM);
  // Os títulos que o cartão mostrou do envio em diante: aprovado pela confirmação, o pedido da tarefa não pisca no lugar dela.
  await p.evaluate(() => { window.titulos = []; new MutationObserver(() => { const h = document.querySelector('.ch-pede h4'); if (h) window.titulos.push(h.textContent); }).observe(document.querySelector('#conversa'), { childList: true, subtree: true }); });
  m.responder = async (rota) => (rota === '/api/esteira/aprovar' ? aprovado(m) : null);
  await p.waitForTimeout(PASSOU); await b.click(); await p.waitForFunction(() => !document.querySelector('.ch-pede'));
  assert.deepEqual(aprovacoes(m), [{ numero: 3, versao: 'v1' }]); assert.deepEqual(await p.evaluate(() => window.titulos), []);
  assert.equal(await p.locator('.ch-nota > span:last-child').innerText(), 'plano aprovado'); assert.equal(await p.locator('.ch-recado').count(), 0);
  assert.ok(!m.posts.some(([r]) => r === '/api/esteira/plano-visto' || r === '/api/esteira/confirmacao'), 'nem abriu o plano, nem respondeu a confirmação por fora');
  assert.deepEqual(m.erros, []);
});

test('aprovar o plano pelo cartão: a pergunta vale para uma versão só, e a recusa mostra o motivo e recomeça', sem, async (t) => {
  const casa = await subir(t), m = { dados: soPlano() }, p = await pagina(t, casa, m), b = p.locator('.ch-pede [data-k=aprovar]'), PERGUNTA_DO_SIM = 'Confirmar: aprovar o plano?';
  await p.waitForTimeout(PASSOU); await b.click(); assert.equal(await b.textContent(), PERGUNTA_DO_SIM);
  // O plano mudou entre os dois toques, e a tela viu: volta ao primeiro.
  m.dados.tarefas[0].plano = { ...PLANO, versao: 'v2' }; await reler(p); assert.equal(await b.textContent(), 'Aprovar');
  await p.waitForTimeout(PASSOU); await b.click(); assert.equal(await b.textContent(), PERGUNTA_DO_SIM); assert.deepEqual(aprovacoes(m), []);
  // Mudou sem a tela ver: quem recusa é o servidor.
  const MOTIVO = 'O plano mudou depois que você abriu. Leia de novo antes de aprovar.';
  m.responder = async (rota) => { if (rota !== '/api/esteira/aprovar') return null; m.dados.tarefas[0].plano = { versao: 'v3', partes: [...PLANO.partes, 'Mais uma'] }; return { status: 409, corpo: { erro: MOTIVO } }; };
  await p.waitForTimeout(PASSOU); await b.click(); await p.locator('.ch-pede li', { hasText: 'Mais uma' }).waitFor();
  assert.equal(await p.locator('.ch-recado span').textContent(), MOTIVO); assert.equal(await b.textContent(), 'Aprovar'); await foto(p, 'aprovar-recusado-1440');
  // De novo, com o plano que está na tela.
  m.responder = async (rota) => (rota === '/api/esteira/aprovar' ? aprovado(m) : null);
  await p.waitForTimeout(PASSOU); await b.click(); await p.waitForTimeout(PASSOU); await b.click(); await p.waitForFunction(() => !document.querySelector('.ch-pede'));
  assert.deepEqual(aprovacoes(m), [{ numero: 3, versao: 'v2' }, { numero: 3, versao: 'v3' }]); assert.deepEqual(m.erros, []);
});

test('aprovar o plano pelo cartão: pedido noutra conversa, sem a tarefa na lista, tem o mesmo botão e fica se o plano mudar', sem, async (t) => {
  const casa = await subir(t), pedida = (versao, partes = PLANO.partes) => ({ tarefas: [], avisos: [], confirmacoes: [conf({ plano: { partes, versao } })] }), NADA = { tarefas: [], avisos: [], confirmacoes: [] };
  const m = { dados: pedida('v1') }, p = await pagina(t, casa, m), b = p.locator('.ch-pede [data-k=aprovar]');
  await b.waitFor(); assert.deepEqual(await botoes(p), ['Aprovar', 'Ver o plano', 'Agora não']); assert.deepEqual(await p.locator('.ch-pede ol li').allTextContents(), PLANO.partes);
  const armar = async () => { await p.waitForTimeout(PASSOU); await b.click(); assert.equal(await b.textContent(), 'Confirmar: aprovar o plano?'); };
  // O plano mudou entre os dois toques, e a tela viu: o mesmo cartão, de volta ao primeiro toque.
  await armar(); m.dados = pedida('v2'); await reler(p); assert.equal(await b.textContent(), 'Aprovar'); assert.deepEqual(aprovacoes(m), []);
  // Mudou sem a tela ver: o servidor recusa, e o cartão fica com o motivo e as partes novas.
  const MOTIVO = 'O plano mudou depois que você abriu. Leia de novo antes de aprovar.';
  m.responder = async (rota) => { if (rota !== '/api/esteira/aprovar') return null; m.dados = pedida('v3', [...PLANO.partes, 'Mais uma']); return { status: 409, corpo: { erro: MOTIVO } }; };
  await armar(); await p.waitForTimeout(PASSOU); await b.click(); await p.locator('.ch-pede li', { hasText: 'Mais uma' }).waitFor();
  assert.equal(await p.locator('.ch-recado span').textContent(), MOTIVO); assert.deepEqual(await botoes(p), ['Aprovar', 'Ver o plano', 'Agora não']); await foto(p, 'aprovar-recusado-outra-conversa-1440');
  // A tarefa saiu da espera no meio dos dois toques: aí o pedido cai, e a tela diz por quê.
  await p.locator('.ch-recado .ch-x').click(); await armar();
  m.dados = NADA; await reler(p); assert.equal(await p.locator('.ch-pede').count(), 0); assert.match(await p.locator('.ch-recado span').textContent(), /não vale mais/);
  // Pedido de novo: aprovado, o cartão sai. A nota fica na conversa da tarefa; aqui, só o aviso.
  await p.locator('.ch-recado .ch-x').click(); m.dados = pedida('v4'); m.dados.confirmacoes[0].id = 'nova'; await reler(p); assert.equal(await b.textContent(), 'Aprovar');
  m.responder = async (rota) => { if (rota !== '/api/esteira/aprovar') return null; m.dados = NADA; return { corpo: { card: {} } }; };
  await p.waitForTimeout(PASSOU); await b.click(); await p.waitForTimeout(PASSOU); await b.click(); await p.getByText('Plano aprovado.', { exact: true }).waitFor();
  assert.equal(await p.locator('.ch-pede').count(), 0); assert.equal(await p.locator('.ch-recado').count(), 0);
  assert.deepEqual(aprovacoes(m), [{ numero: 3, versao: 'v2' }, { numero: 3, versao: 'v4' }]); assert.deepEqual(m.erros, []);
});

test('aprovar o plano pelo cartão: sem texto de plano não há botão, no pedido nem na confirmação', sem, async (t) => {
  const casa = await subir(t), m = { dados: soPlano([], { partes: [] }) }, p = await pagina(t, casa, m);
  assert.deepEqual(await botoes(p), ['Ver o plano', 'Mudar']);
  m.dados.confirmacoes = [conf({})]; await reler(p); assert.deepEqual(await botoes(p), ['Ver o plano', 'Agora não']); assert.deepEqual(m.erros, []);
});

for (const idioma of ['pt', 'en']) for (const tema of ['dark', 'light']) test(`aprovar o plano pelo cartão: verde que se lê e cabe no celular (${idioma}, ${tema})`, sem, async (t) => {
  const casa = await subir(t), m = { dados: soPlano() }, p = await pagina(t, casa, m, { tema, idioma, largura: 360, altura: 780 }), b = p.locator('.ch-pede [data-k=aprovar]');
  assert.equal(await verdeDoPainel(b), true); assert.ok(await contraste(b) >= 4.5); assert.equal(await b.textContent(), idioma === 'en' ? 'Approve' : 'Aprovar'); await foto(p, `aprovar-${idioma}-${tema}-360`);
  await p.waitForTimeout(PASSOU); await b.click(); await p.waitForTimeout(100);
  assert.equal(await b.textContent(), idioma === 'en' ? 'Confirm: approve the plan?' : 'Confirmar: aprovar o plano?'); assert.ok(await contraste(b) >= 4.5); await foto(p, `aprovar-confirmar-${idioma}-${tema}-360`);
  for (const largura of [320, 360, 1440]) { await p.setViewportSize({ width: largura, height: 780 }); await p.waitForTimeout(60); assert.deepEqual(await semSobra(p), { pagina: 0, conversa: 0, fora: [] }, String(largura)); }
  await foto(p, `aprovar-confirmar-${idioma}-${tema}-1440`); assert.deepEqual(m.erros, []);
});

const naLista = (p) => p.evaluate(() => [...document.querySelectorAll('#historico .hist-item')].map((n) => [n.dataset.id.slice(0, 4), n.querySelector('.hist-abrir')?.getAttribute('aria-current') ?? '']));

test('a conversa própria da tarefa: aberta, a lista acende o chat; a recarga fica nela; apagar o chat a traz de volta', sem, async (t) => {
  const casa = await subir(t), m = {}, p = await pagina(t, casa, m);
  assert.deepEqual(await naLista(p), [['1111', 'true'], ['2222', ''], ['3333', '']]);
  await m.ir(DA_TAREFA); await p.waitForSelector('#painel-chat.com-card');
  assert.deepEqual(await naLista(p), [['1111', 'true'], ['2222', ''], ['3333', '']]);
  assert.equal(await p.locator('#conversa .cv-msg.user').first().innerText().then((x) => x.includes('cupom')), true);
  await m.ir(''); await p.waitForSelector('#painel-chat.com-card'); assert.deepEqual((await naLista(p))[0], ['1111', 'true']);
  await foto(p, 'conversa-da-tarefa-1440');
  // De volta ao chat pela lista, e depois para outra: nada sobra aceso nem na lista.
  await p.locator(`#historico [data-id="${CHAT}"] .hist-abrir`).click(); await p.waitForSelector('.ch-ct');
  await p.locator(`#historico [data-id="${OUTRA}"] .hist-abrir`).click();
  assert.deepEqual(await naLista(p), [['1111', ''], ['2222', 'true'], ['3333', '']]);
  // O chat some da lista e do banco: a conversa da tarefa vira um item.
  await p.locator(`#historico [data-id="${CHAT}"]`).hover(); await p.locator(`#historico [data-id="${CHAT}"] .hist-apagar`).click();
  m.semChat = true; await p.locator('#pedido').click(); // sem o foco, o aviso com Desfazer vai embora e a conversa é apagada
  await p.waitForFunction((id) => document.querySelector(`#historico [data-id="${id}"]`), DA_TAREFA);
  assert.deepEqual((await naLista(p)).map(([id]) => id).sort(), ['2222', '3333', '4444']);
  assert.deepEqual(m.erros, []);
});

test('o sino: tarefa do chat abre o chat com o popup; sem o chat, o quadro; card da tela, a conversa dele', sem, async (t) => {
  const casa = await subir(t), noChat = `/conversa?agente=dev&abrir=${CHAT}&popup=1`, item = (numero, titulo, x) => ({ numero, titulo, tipo: 'travou', agente: 'dev', atualizado: em(-3), ...x });
  const m = { esperando: [item(1, 'Cupom', { conversa: DA_TAREFA, link: noChat }), item(9, 'Um card antigo', { conversa: DO_CARD })] }, p = await pagina(t, casa, m, { id: OUTRA });
  m.card = { card: { ...tarefas[0], origem: CHAT, agente: 'dev' }, etapas: [], respostas: 0, tickets: [], eventos: [], comentarios: [], arquivos: {}, criterios: [], perguntas: null };
  await p.locator('#notif-botao').click();
  const links = p.locator('a.notif-pri[href*="abrir="]');
  await links.first().waitFor();
  assert.deepEqual(await links.evaluateAll((l) => l.map((a) => [a.textContent.trim(), a.getAttribute('href')])), [['Abrir a tarefa', noChat], ['Abrir conversa', `/conversa?abrir=${DO_CARD}`]]);
  await links.first().click();
  await p.waitForSelector('dialog[open]'); await p.waitForSelector('.ch-ct');
  assert.equal(await p.locator('dialog[open] h2').first().innerText(), tarefas[0].titulo);
  assert.ok(!p.url().includes('popup=')); assert.deepEqual((await naLista(p))[0], ['1111', 'true']);
  await p.keyboard.press('Escape'); await p.waitForFunction(() => !document.querySelector('dialog[open]'));
  m.semChat = true; await p.goto(casa.url + noChat); await p.waitForURL('**/quadro?agente=dev&tarefa=1');
});

test('a segunda visita já abre com o topo e os exemplos do chat, antes da rede', sem, async (t) => {
  const casa = await subir(t), m = { dados: structuredClone(vazio), semConversas: true }, p = await pagina(t, casa, m, { id: '' });
  await p.waitForFunction(() => Object.keys(localStorage).some((k) => k.startsWith('revy:conversa:')));
  let soltar; const espera = new Promise((ok) => { soltar = ok; });
  await p.route(/\/api\/agentes?($|\?)/, async (r) => { await espera; await r.continue(); });
  await p.goto(`${casa.url}/conversa?agente=dev`, { waitUntil: 'commit' }); await p.waitForSelector('#tarefas-quadro');
  const como = () => p.evaluate(() => [document.querySelector('#painel-chat').classList.contains('com-tarefas'), document.querySelector('#chat-titulo').textContent, document.querySelectorAll('.cv-sugestoes button svg').length, document.querySelectorAll('#tarefas-rosto,#tarefas-quadro').length]);
  assert.deepEqual(await como(), [true, 'Desenvolvedor', 4, 2]);
  const caixa = () => p.evaluate(() => ['#tarefas-rosto', '#chat-titulo', '#tarefas-quadro', '.cv-sugestoes button'].map((s) => { const r = document.querySelector(s).getBoundingClientRect(); return [s, Math.round(r.x), Math.round(r.y), Math.round(r.width)]; }));
  const cedo = await caixa(); soltar(); await p.waitForSelector('#workspace:not(.carregando)', { state: 'attached' }); await p.waitForTimeout(200);
  assert.deepEqual(await como(), [true, 'Desenvolvedor', 4, 2]); assert.deepEqual(await caixa(), cedo, 'nada pula quando a rede responde');
  assert.deepEqual(m.erros, []);
});

test('a mensagem do meio, o Parar e a fila seguem; a ligada espera na fila com o número; a criada no turno entra depois da resposta', sem, async (t) => {
  const casa = await subir(t), m = { dados: structuredClone(vazio), falas: FALAS.slice(0, 2) }, p = await pagina(t, casa, m);
  const soltar = []; m.responder = (rota) => (rota === '/api/claude-code/mensagem' ? new Promise((ok) => soltar.push(() => ok({ corpo: { mensagem: `Resposta ${soltar.length}`, modelo: 'claude-code' } }))) : null);
  await p.locator('#pedido').fill('cria uma tarefa'); await p.locator('#pedido').press('Enter');
  await p.waitForSelector('.cv-msg.digitando'); assert.equal(await p.locator('#cancelar').isVisible(), true);
  const nova = T(7, 'Nova', { papeis: ['pm'], estado: 'grill' }); m.dados = { tarefas: [nova], avisos: [{ ...criada(nova, 0), quando: new Date().toISOString() }], confirmacoes: [] };
  await p.waitForSelector('.ch-ct'); // a leitura do turno, sem recarregar
  assert.equal(await p.evaluate(() => document.querySelector('.ch-criadas').previousElementSibling.classList.contains('digitando')), true);
  await p.locator('.ch-ct').evaluate(() => document.dispatchEvent(new CustomEvent('tarefa-falar', { detail: { numero: 7 } })));
  await p.locator('#pedido').fill('com cuidado'); await p.locator('#pedido').press('Enter');
  assert.equal(await p.locator('#fila-envio .cv-fila-item').count(), 1);
  soltar[0](); await p.waitForFunction(() => document.querySelectorAll('.cv-msg.user').length === 3); 
  assert.deepEqual(await ordem(p), ['eu', 'dele', 'eu', 'dele', 'cartoes 1', 'eu', 'dele']);
  soltar[1](); await p.waitForFunction(() => !document.querySelector('.cv-msg.digitando'));
  const envios = m.posts.filter(([r]) => r === '/api/claude-code/mensagem').map(([, c]) => [c.texto, c.tarefa]);
  assert.deepEqual(envios, [['cria uma tarefa', undefined], ['com cuidado', 7]]);
  // Foi e voltou: tudo no mesmo lugar.
  await p.locator(`#historico [data-id="${OUTRA}"] .hist-abrir`).click(); await p.waitForTimeout(200);
  await p.locator(`#historico [data-id="${CHAT}"] .hist-abrir`).click(); await p.waitForSelector('.ch-ct');
  assert.deepEqual(await ordem(p), ['eu', 'dele', 'eu', 'dele', 'cartoes 1', 'eu', 'dele']);
  assert.deepEqual(m.erros, []);
});

// A conversa segue o relógio: o que espera o dono e o que anda ficam onde aconteceram, e a mensagem nova, com o pensando dela, vem embaixo.
const linhaDoTempo = (p) => p.evaluate(() => [...document.querySelector('#conversa').children].flatMap((n) => (n.matches('.cv-msg') ? [n.matches('.digitando') ? 'pensando' : n.classList.contains('na-fila') ? 'espera' : n.classList.contains('user') ? 'eu' : 'dele']
  : n.matches('.ch-criadas') ? [`criadas ${n.children.length}`] : n.matches('.ch-main') ? ['na main'] : n.matches('.ch-nota') ? ['nota'] : [...(n.querySelector('.ch-pede') ? ['pedido'] : []), ...(n.querySelector('.ch-anda') ? ['anda'] : [])])));
const DO_COMECO = ['eu', 'dele', 'criadas 2', 'anda', 'eu', 'dele'];
/** O mundo com um turno que só responde quando o teste manda: soltar[i](). */
function comTurno(dados) {
  const soltar = [], m = { dados, falas: FALAS.slice(0, 4), responder: (rota, corpo) => (rota === '/api/claude-code/mensagem' ? new Promise((ok, _, desde = Date.now()) => soltar.push(() => { m.falas = [...m.falas, { role: 'user', texto: corpo.texto, quando: desde }, { role: 'assistant', texto: `Resposta ${soltar.length}`, quando: Date.now() }]; ok({ corpo: { mensagem: `Resposta ${soltar.length}`, modelo: 'claude-code' } }); })) : null) };
  return { m, soltar };
}
const ate = async (fn) => { while (!fn()) await new Promise((r) => setTimeout(r, 20)); };
const mandarNoChat = async (p, texto) => { await p.locator('#pedido').fill(texto); await p.locator('#pedido').press('Enter'); };
const acabou = (p) => p.waitForFunction(() => !document.querySelector('.cv-msg.digitando'));

test('a ordem é a do tempo: a mensagem e o pensando dela ficam embaixo do que já estava lá, com dois cartões e ao recarregar', sem, async (t) => {
  const casa = await subir(t), anda = { ...tarefas[0], desde: em(-29.5) }, plano = { ...tarefas[2], desde: em(-3) };
  const { m, soltar } = comTurno({ tarefas: [anda, plano], avisos: [criada(anda, -29.5), criada(plano, -29.5)], confirmacoes: [] }), p = await pagina(t, casa, m);
  assert.deepEqual(await linhaDoTempo(p), [...DO_COMECO, 'pedido']);
  const marcar = () => p.evaluate(() => { window.antes = ['.ch-anda', '.ch-pede'].map((s) => document.querySelector(s)); });
  const osMesmos = () => p.evaluate(() => window.antes.every((n) => n.isConnected));
  await marcar(); await mandarNoChat(p, 'e aí?'); await p.waitForSelector('.cv-msg.digitando');
  assert.deepEqual(await linhaDoTempo(p), [...DO_COMECO, 'pedido', 'eu', 'pensando']); await foto(p, 'ordem-pensando-1440');
  // Muda de etapa enquanto ele pensa: o que está na tela muda ali mesmo.
  Object.assign(m.dados.tarefas[0], { etapa: 'qa', papeis: [{ id: 'qa' }], progresso: { frase: 'Testando como um usuário' } }); await reler(p);
  assert.match(await p.locator('.ch-anda').innerText(), /^QA/); assert.deepEqual(await linhaDoTempo(p), [...DO_COMECO, 'pedido', 'eu', 'pensando']);
  await marcar(); soltar[0](); await acabou(p);
  const depois = [...DO_COMECO, 'pedido', 'eu', 'dele'];
  assert.deepEqual(await linhaDoTempo(p), depois); assert.equal(await osMesmos(), true, 'ninguém saiu da tela para voltar');
  await m.ir(); await p.waitForSelector('.ch-pede'); assert.deepEqual(await linhaDoTempo(p), depois);
  await p.locator(`#historico [data-id="${OUTRA}"] .hist-abrir`).click(); await p.waitForTimeout(200);
  await p.locator(`#historico [data-id="${CHAT}"] .hist-abrir`).click(); await p.waitForSelector('.ch-pede'); assert.deepEqual(await linhaDoTempo(p), depois);
  // Aprovado: a nota e o trabalho que volta a andar entram na hora em que ele aprovou, no fim.
  const agora = new Date().toISOString();
  Object.assign(m.dados.tarefas[1], { estado: 'fazendo', acao: null, esperandoVoce: false, papeis: [{ id: 'dev' }], desde: agora });
  m.dados.avisos.push({ id: 'fato-3', numero: 3, titulo: plano.titulo, tipo: 'plano', quando: em(-3), aprovado: true, fechado: agora }); await reler(p);
  const noFim = ['eu', 'dele', 'criadas 2', 'eu', 'dele', 'eu', 'dele', 'nota', 'anda'];
  assert.deepEqual(await linhaDoTempo(p), noFim);
  await mandarNoChat(p, 'boa'); await p.waitForSelector('.cv-msg.digitando'); assert.deepEqual(await linhaDoTempo(p), [...noFim, 'eu', 'pensando']);
  soltar[1](); await acabou(p); await m.ir(); await p.waitForSelector('.ch-anda'); assert.deepEqual(await linhaDoTempo(p), [...noFim, 'eu', 'dele']);
  assert.deepEqual(m.erros, []);
});

test('a ordem é a do tempo: o pedido de aprovação já respondido fica colado na fala, antes das tarefas que nasceram depois', sem, async (t) => {
  const casa = await subir(t), anda = { ...tarefas[0], desde: em(-28) }, falas = structuredClone(FALAS.slice(0, 2));
  falas[1].aprovacoes = [{ id: 'a1b2c3d4e5f60718', titulo: 'Você quer criar "loja" no GitHub?', onde: 'GitHub', detalhes: [['Quem pode ver', 'só quem tem acesso'], ['Nome', 'loja']], expira: AGORA, estado: 'aprovada', decidido: AGORA - 29 * MIN }];
  const m = { dados: { tarefas: [anda], avisos: [criada(anda, -28)], confirmacoes: [] }, falas }, p = await pagina(t, casa, m, { idioma: 'en' });
  await p.waitForSelector('.cv-aprov'); await p.waitForSelector('.ch-anda');
  const ordem = () => p.evaluate(() => [...document.querySelector('#conversa').children].flatMap((n) => (n.matches('.cv-aprov') ? ['aprovação'] : n.matches('.ch-criadas') ? ['criadas'] : n.querySelector('.ch-anda') ? ['anda'] : [])));
  assert.deepEqual(await ordem(), ['aprovação', 'criadas', 'anda']);
  await reler(p); assert.deepEqual(await ordem(), ['aprovação', 'criadas', 'anda']);
  assert.match(await p.locator('.cv-aprov').innerText(), /only people with access/);
  assert.deepEqual(m.erros, []);
});

test('a ordem é a do tempo: o pedido que chega no meio do turno fica embaixo do pensando e não sai de lá', sem, async (t) => {
  const casa = await subir(t), anda = { ...tarefas[0], desde: em(-29.5) }, { m, soltar } = comTurno({ tarefas: [anda], avisos: [criada(anda, -29.5)], confirmacoes: [] }), p = await pagina(t, casa, m), base = ['eu', 'dele', 'criadas 1'];
  await mandarNoChat(p, 'e aí?'); await p.waitForSelector('.cv-msg.digitando');
  Object.assign(m.dados.tarefas[0], { estado: 'spec-para-aprovar', acao: { tipo: 'aprovar' }, plano: PLANO, esperandoVoce: true, desde: new Date().toISOString() }); await reler(p);
  assert.deepEqual(await linhaDoTempo(p), [...base, 'eu', 'dele', 'eu', 'pensando', 'pedido']);
  await mandarNoChat(p, 'outra'); await p.waitForSelector('#fila-envio .cv-fila-item');
  soltar[0](); await p.waitForFunction(() => document.querySelectorAll('.cv-msg.user').length === 4);
  assert.deepEqual(await linhaDoTempo(p), [...base, 'eu', 'dele', 'eu', 'dele', 'pedido', 'eu', 'pensando']);
  soltar[1](); await acabou(p); await m.ir(); await p.waitForSelector('.ch-pede');
  assert.deepEqual(await linhaDoTempo(p), [...base, 'eu', 'dele', 'eu', 'dele', 'pedido', 'eu', 'dele']);
  assert.deepEqual(m.erros, []);
});

test('a ordem é a do tempo: a mensagem do meio espera embaixo do cartão, e lida, segue embaixo; o relógio do PC errado não muda nada', sem, async (t) => {
  const casa = await subir(t), anda = { ...tarefas[0], desde: em(-29.5) };
  for (const atraso of [0, -20 * MIN, 20 * MIN]) {
    const { m, soltar } = comTurno({ tarefas: [structuredClone(anda)], avisos: [criada(anda, -29.5)], confirmacoes: [] }), p = await pagina(t, casa, m, { abrir: false }), base = ['eu', 'dele', 'criadas 1'];
    await p.addInitScript((x) => { const D = Date, agora = D.now; if (x) { window.Date = class extends D { constructor(...a) { super(...(a.length ? a : [agora() + x])); } static now() { return agora() + x; } }; } }, atraso);
    await p.route(/no-meio$/, (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ csrf: 'x', entregue: true, id: 'm1' }) }));
    await m.ir(); await p.waitForSelector('.ch-ct');
    await mandarNoChat(p, 'e aí?'); await p.waitForSelector('.cv-msg.digitando');
    Object.assign(m.dados.tarefas[0], { estado: 'travou', acao: { tipo: 'retomar' }, motivo: 'Parou', esperandoVoce: true, desde: new Date().toISOString() }); await reler(p);
    await mandarNoChat(p, 'e mais isto'); await p.waitForSelector('.cv-msg.na-fila');
    const jaLa = [...base, 'eu', 'dele', 'eu'];
    assert.deepEqual(await linhaDoTempo(p), [...jaLa, 'pensando', 'pedido', 'espera'], `relógio ${atraso}`);
    // Acabou o turno, a que esperava vira o turno seguinte: embaixo do pedido, que não sai de onde estava.
    soltar[0](); await ate(() => soltar.length === 2); await p.waitForFunction(() => !document.querySelector('.cv-msg.na-fila') && document.querySelector('.cv-msg.digitando'));
    assert.deepEqual(await linhaDoTempo(p), [...jaLa, 'dele', 'pedido', 'eu', 'pensando'], `relógio ${atraso}`);
    soltar[1](); await acabou(p);
    assert.deepEqual(await linhaDoTempo(p), [...jaLa, 'dele', 'pedido', 'eu', 'dele'], `relógio ${atraso}`);
    assert.deepEqual(m.erros, []); await p.close();
  }
});

test('a ordem é a do tempo: recarregar com o turno rodando, em qualquer motor, deixa a pergunta e o pensando embaixo do cartão', sem, async (t) => {
  const casa = await subir(t), anda = { ...tarefas[0], desde: em(-29.5) };
  for (const motor of [{ claudeCode: true }, { ouve: true }, { retomando: true }]) {
    const m = { dados: { tarefas: [anda], avisos: [criada(anda, -29.5)], confirmacoes: [] }, falas: FALAS.slice(0, 2) }, p = await pagina(t, casa, m, { abrir: false });
    const turno = { conversa: CHAT, agente: 'dev', texto: 'e aí?', desde: AGORA - MIN, ...motor };
    await p.route(/\/api\/agente\/andamento/, (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ csrf: 'x', andamento: [turno], falhas: [] }) }));
    await m.ir(); await p.waitForSelector('.ch-ct'); await p.waitForSelector('.cv-msg.digitando');
    assert.deepEqual(await linhaDoTempo(p), ['eu', 'dele', 'criadas 1', 'anda', 'eu', 'pensando'], JSON.stringify(motor));
    assert.deepEqual(m.erros, []); await p.close();
  }
});

// A conversa do dono: uma tarefa que já entrou na main, com o que ele decidiu nela, e outra andando.
const PR_2 = 'https://github.com/acme/loja/pull/2';
const conversaDoDono = () => {
  const feita = { ...tarefas[1], estado: 'feito', etapa: 'pr', papeis: [], entregou: 'qa', pr: PR_2, atualizado: em(-3) }, anda = { ...tarefas[0], desde: em(-29.5) }, a = (x) => ({ numero: 2, titulo: feita.titulo, aberto: false, ...x });
  return { tarefas: [feita, anda], avisos: [criada(feita, -29.5), criada(anda, -29.4), a({ id: 'duvida-1', tipo: 'duvida', papel: { id: 'pm' }, quando: em(-28), respostas: { a: 'Tabela fixa' }, fechado: em(-27) }), a({ id: 'fato-1', tipo: 'plano', quando: em(-26), aprovado: true, fechado: em(-25) }), a({ id: 'main-1', tipo: 'na-main', quando: em(-3), pr: PR_2 })], confirmacoes: [] };
};

test('os rostos: a tarefa que terminou e o que ele decidiu nela trazem quem fez; na main, um cartão verde só, que fica', sem, async (t) => {
  const casa = await subir(t), m = { dados: conversaDoDono() }, p = await pagina(t, casa, m), rostos = (s) => p.locator(`${s} .ag-av img`).evaluateAll((l) => l.map((i) => (i.naturalWidth ? i.getAttribute('src').split('/').pop() : 'quebrado')));
  await p.waitForSelector('.ch-main'); await p.waitForFunction(() => [...document.querySelectorAll('#conversa img')].every((i) => i.complete));
  assert.deepEqual(await rostos('.ch-ct'), ['vendas-rosto.png', 'trabalho-rosto.png'], 'o QA que entregou e o Dev que está andando');
  assert.deepEqual(await rostos('.ch-nota'), ['carreira-rosto.png', 'carreira-rosto.png']); assert.deepEqual(await rostos('.ch-main'), ['trabalho-rosto.png']);
  // Quem diz que ela acabou é o cartão verde; o de onde ela nasceu fica só com o nome.
  assert.equal(await p.locator('.ch-ct').first().innerText(), 'Frete por faixa de CEP'); assert.match(await p.locator('.ch-ct').nth(1).innerText(), /^Dev\s+Cupom/);
  assert.equal(await p.locator('.ch-main').innerText(), 'Desenvolvedor\n\nPronto, Frete por faixa de CEP entrou na main.\n\nAbrir a PR 2');
  assert.equal(await p.locator('.ch-main a').getAttribute('href'), PR_2);
  const ordemDele = ['eu', 'dele', 'criadas 2', 'nota', 'nota', 'anda', 'eu', 'dele', 'eu', 'dele', 'na main'];
  assert.deepEqual(await linhaDoTempo(p), ordemDele);
  // No ar, ele diz ali mesmo; recarregar não o tira nem repete.
  m.dados.avisos.at(-1).noAr = true; await reler(p); assert.equal(await p.locator('.ch-main p').innerText(), 'Pronto, Frete por faixa de CEP entrou na main. Já está no ar.');
  await m.ir(); await p.waitForSelector('.ch-main'); assert.deepEqual(await linhaDoTempo(p), ordemDele);
  // Sem PR, e a que terminou sem merge: a situação volta ao cartão dela, com o rosto.
  m.dados.avisos.pop(); m.dados.tarefas[1] = { ...m.dados.tarefas[1], estado: 'cancelado', papeis: [], entregou: null, etapa: 'design' }; await reler(p);
  assert.deepEqual(await p.locator('.ch-ct b').allTextContents(), ['Pronto', 'Cancelada']); assert.deepEqual(await rostos('.ch-ct'), ['vendas-rosto.png', 'ideias-rosto.png']);
  assert.deepEqual(m.erros, []);
});

for (const idioma of ['pt', 'en']) for (const tema of ['dark', 'light']) test(`o cartão da main se lê e cabe (${idioma}, ${tema})`, sem, async (t) => {
  const casa = await subir(t), m = { dados: conversaDoDono() }; m.dados.avisos.at(-1).noAr = true;
  const p = await pagina(t, casa, m, { idioma, tema }); await p.waitForSelector('.ch-main');
  assert.equal(await p.locator('.ch-main p').innerText(), idioma === 'en' ? "Done, Frete por faixa de CEP is on main. It's live." : 'Pronto, Frete por faixa de CEP entrou na main. Já está no ar.');
  assert.ok(await contraste(p.locator('.ch-main')) >= 7); await foto(p, `na-main-${idioma}-${tema}-1440`);
  for (const largura of [320, 390, 1440]) { await p.setViewportSize({ width: largura, height: 844 }); await p.waitForTimeout(60); assert.deepEqual(await semSobra(p), { pagina: 0, conversa: 0, fora: [] }, String(largura)); }
  await p.setViewportSize({ width: 390, height: 844 }); await p.locator('.ch-main').scrollIntoViewIfNeeded(); await p.waitForTimeout(100); await foto(p, `na-main-${idioma}-${tema}-390`);
  assert.deepEqual(m.erros, []);
});

// O "Abrir o app" do cartão verde (site/publico/abrir-app.mjs). O servidor de teste anda sozinho: `m.app` é o que ele responderia agora.
const APP_FORA = 'http://localhost:8788/__revy/entrar#bilhete';
const comApp = (x = {}) => {
  const m = { dados: { ...conversaDoDono(), apps: [{ numero: 2, estado: 'pronto' }] }, abas: [] }; Object.defineProperty(m, 'app', { get: () => m.dados.apps[0], set: (v) => { m.dados.apps = v ? [{ numero: 2, ...v }] : []; } });
  if (x.app) m.app = x.app;
  m.responder = (rota, corpo) => {
    if (!rota.startsWith('/api/esteira/app/')) return undefined;
    assert.equal(corpo.numero, 2); const qual = rota.split('/').pop();
    if (x.falta) return { corpo: { app: m.app, falta: x.falta, guia: 'https://github.com/acme/revy/blob/main/docs/docker.md#a' } };
    if (x.recusa) return { status: 409, corpo: { erro: x.recusa } };
    if (qual === 'abrir') m.app = { estado: 'abrindo', passo: 0, progresso: 0.05, faltaS: 42 }; if (qual === 'parar') m.app = { estado: 'pronto' }; if (qual === 'pedir') m.app = { ...m.app, pedido: true };
    return { corpo: { app: m.app, ...(qual === 'entrar' && { url: APP_FORA }) } };
  };
  return m;
};
const doApp = (p) => p.locator('.ap-acoes').evaluate((n) => [...n.children].map((c) => c.textContent));
const rotasDoApp = (m) => m.posts.filter(([r]) => r.startsWith('/api/esteira/app/')).map(([r]) => r.split('/').pop());
async function paginaDoApp(t, casa, m, o = {}) {
  const p = await pagina(t, casa, m, { abrir: false, ...o }); p.context().on('page', (n) => m.abas.push(n));
  await p.context().route('http://localhost:8788/**', (r) => r.fulfill({ contentType: 'text/html', body: '<title>o app</title><script>document.title = opener ? "alcança o painel" : "o app"</script>' }));
  if (o.barra) await p.addInitScript(() => { window.open = () => null; });
  await m.ir(); await p.waitForSelector('.ch-main'); return p;
}

test('abrir o app: o botão, o andamento, a aba nova, o login para copiar, abrir de novo e parar', sem, async (t) => {
  const casa = await subir(t), m = comApp(), p = await paginaDoApp(t, casa, m); await p.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  assert.deepEqual(await doApp(p), ['Abrir o app', 'Abrir a PR']); assert.equal(await p.locator('.ap-acoes a').getAttribute('href'), PR_2);
  await p.locator('[data-k=app-abrir]').click(); await p.waitForSelector('.ap-b.indo');
  assert.deepEqual(await doApp(p), ['Cancelar', 'Abrir a PR']); assert.equal(await p.locator('.ap-falta').innerText(), 'Falta cerca de 45 segundos'); assert.equal(await p.locator('[aria-current=step]').innerText(), 'Pegando o que o Dev fez');
  assert.equal(await p.evaluate(() => document.activeElement.dataset.k), 'app-parar', 'o foco segue no lugar do botão tocado');
  // O andamento muda sem trocar os elementos, e a barra não volta.
  await p.evaluate(() => { window.mesma = document.querySelector('.ap-barra'); }); m.app = { estado: 'abrindo', passo: 2, progresso: 0.6, faltaS: 12 }; await p.waitForFunction(() => document.querySelector('[aria-current=step]').textContent === 'Ligando o app');
  assert.deepEqual(await p.locator('.ap-passos li').evaluateAll((l) => l.map((x) => x.className)), ['feito', 'feito', 'agora', 'depois']); m.app = { estado: 'abrindo', passo: 2, progresso: 0.4, faltaS: null }; await p.waitForFunction(() => document.querySelector('.ap-falta').textContent === '');
  assert.equal(await p.locator('.ap-barra').getAttribute('aria-valuenow'), '60'); assert.equal(await p.evaluate(() => window.mesma.isConnected), true);
  m.app = { estado: 'aberto', acesso: [{ usuario: 'helena', senha: 'exemplo-2026' }, { usuario: 'só o nome' }] }; await p.waitForSelector('.ap-b.aberto'); await p.waitForFunction(() => document.querySelector('.ap-acoes button:not(:disabled)')); const naAba = async (i) => { await espera(() => m.abas.length > i); await m.abas[i].waitForFunction(() => /^(o app|alcança o painel)$/.test(document.title)); return [m.abas[i].url(), await m.abas[i].title()]; };
  assert.deepEqual(await naAba(0), [APP_FORA, 'o app'], 'a aba do app não alcança o painel'); assert.deepEqual(await doApp(p), ['Abrir de novo', 'Parar', 'Abrir a PR']);
  const copias = p.locator('.ap-copia'); assert.deepEqual(await copias.locator('b').allTextContents(), ['helena', 'exemplo-2026', 'só o nome']); await p.bringToFront(); await copias.nth(1).click(); await p.waitForFunction(() => document.querySelectorAll('.ap-copia span')[1].textContent === 'Copiado'); assert.equal(await p.evaluate(() => navigator.clipboard.readText()), 'exemplo-2026');
  await p.locator('[data-k=app-entrar]').click(); await p.waitForFunction(() => document.querySelector('[data-k=app-entrar]:not(:disabled)')); assert.deepEqual(await naAba(1), [APP_FORA, 'o app']); await p.bringToFront();
  // Fechou sozinho (30 minutos parado, ou outro app): o botão volta.
  m.app = { estado: 'pronto' }; await p.waitForFunction(() => document.querySelector('[data-k=app-abrir]'), null, { timeout: 8000 }); m.app = { estado: 'aberto', acesso: [] }; await reler(p); await p.waitForSelector('.ap-b.aberto');
  await p.locator('[data-k=app-parar]').click(); await p.waitForSelector('[data-k=app-abrir]:not(:disabled)'); assert.deepEqual(rotasDoApp(m), ['abrir', 'entrar', 'entrar', 'parar']); assert.equal(m.abas.length, 2, 'ler que está aberto não abre aba'); assert.deepEqual(m.erros, []);
});
const espera = async (f) => { for (let i = 0; i < 200; i++) { if (await f()) return; await new Promise((ok) => setTimeout(ok, 25)); } throw new Error('não aconteceu a tempo'); };

test('abrir o app: o navegador barra a aba, a página recarrega no meio, e Cancelar', sem, async (t) => {
  const casa = await subir(t), m = comApp(), p = await paginaDoApp(t, casa, m, { barra: true });
  await p.locator('[data-k=app-abrir]').click(); await p.waitForSelector('.ap-b.indo'); m.app = { estado: 'aberto', acesso: [] }; await p.waitForSelector('[data-k=app-entrar]:not(:disabled)');
  assert.equal(await p.locator('.ap-b.aberto').innerText(), 'O app está aberto'); assert.deepEqual(await doApp(p), ['Abrir o app', 'Parar', 'Abrir a PR'], 'barrada: o botão fica');
  m.app = { estado: 'abrindo', passo: 1, progresso: 0.3, faltaS: 90 }; await m.ir(); await p.waitForSelector('.ap-b.indo'); assert.equal(await p.locator('.ap-falta').innerText(), 'Falta cerca de 2 minutos'); const entradas = rotasDoApp(m).length;
  m.app = { estado: 'aberto', acesso: [] }; await p.waitForSelector('.ap-b.aberto'); await p.waitForTimeout(200); assert.equal(rotasDoApp(m).length, entradas, 'quem recarregou toca no botão: nenhuma aba salta sozinha');
  m.app = { estado: 'pronto' }; await m.ir(); await p.waitForSelector('[data-k=app-abrir]'); await p.locator('[data-k=app-abrir]').click(); await p.waitForSelector('[data-k=app-parar]'); await p.locator('[data-k=app-parar]').click(); await p.waitForSelector('[data-k=app-abrir]:not(:disabled)'); assert.equal(await p.locator('.ap-b').count(), 0); assert.deepEqual(m.erros, []);
});

test('abrir o app: o que deu errado, o pedido ao Desenvolvedor pelo chat, e o que falta neste computador', sem, async (t) => {
  const casa = await subir(t), m = comApp({ app: { estado: 'erro', motivo: 'parou', arrumar: true } }), p = await paginaDoApp(t, casa, m);
  assert.equal(await p.locator('.ap-b.erro > div').innerText(), 'O app não abriu\n\nEle ligou e parou em seguida.'); assert.deepEqual(await doApp(p), ['Pedir para o Desenvolvedor arrumar', 'Tentar de novo', 'Abrir a PR']);
  await p.locator('#pedido').fill('um rascunho meu'); await p.locator('[data-k=app-pedir]').click(); await p.waitForSelector('.ap-b.pedido'); assert.equal(await p.locator('.ap-b.pedido p').innerText(), 'Pedido mandado. O Desenvolvedor está arrumando e avisa aqui quando der para abrir.'); assert.deepEqual(await doApp(p), ['Tentar de novo', 'Abrir a PR']);
  await espera(() => m.posts.some(([r]) => r === '/api/claude-code/mensagem')); const [, envio] = m.posts.find(([r]) => r === '/api/claude-code/mensagem'); assert.equal(envio.tarefa, 2); assert.match(JSON.stringify(envio), /O app não abriu\. Arruma para ele abrir pelo botão Abrir o app\./); assert.equal(await p.locator('#pedido').inputValue(), 'um rascunho meu');
  m.app = { estado: 'erro', motivo: 'ferramenta', detalhe: 'python3', arrumar: false }; await reler(p); assert.match(await p.locator('.ap-b.erro').innerText(), /Falta neste computador um programa que o app usa: python3\./); assert.deepEqual(await doApp(p), ['Tentar de novo', 'Abrir a PR']);
  m.app = { estado: 'descobrir' }; await reler(p); assert.deepEqual(await doApp(p), ['Pedir para o Desenvolvedor descobrir como abrir', 'Abrir a PR']); assert.equal(await p.locator('.ap-b').count(), 0);
  // Card velho do mesmo repo, ou o que não abre em navegador: só a PR, como antes.
  m.app = null; await reler(p); assert.equal(await p.locator('.ap').count(), 0); assert.equal(await p.locator('.ch-main a').innerText(), 'Abrir a PR 2'); assert.deepEqual(m.erros, []); await p.close();
  const sem1 = comApp({ falta: 'dominio' }), q = await paginaDoApp(t, casa, sem1); await q.locator('[data-k=app-abrir]').click(); await q.waitForSelector('.ap-b.erro'); assert.match(await q.locator('.ap-b.erro').innerText(), /Falta um endereço para abrir apps neste servidor\. Como configurar$/); assert.match(await q.locator('.ap-b.erro a').getAttribute('href'), /docker\.md#/); assert.deepEqual(await doApp(q), ['Tentar de novo', 'Abrir a PR']); await q.close();
  const sem2 = comApp({ recusa: 'O Desenvolvedor precisa do Acesso completo.' }), r = await paginaDoApp(t, casa, sem2); await r.locator('[data-k=app-abrir]').click(); await r.waitForSelector('.ap-b.erro'); assert.match(await r.locator('.ap-b.erro').innerText(), /precisa do Acesso completo\.$/);
});

const TELAS_DO_APP = {
  pronto: { estado: 'pronto' }, abrindo: { estado: 'abrindo', passo: 1, progresso: 0.42, faltaS: 38 }, aberto: { estado: 'aberto', acesso: [{ usuario: 'helena', senha: 'exemplo-2026' }] }, erro: { estado: 'erro', motivo: 'parou', arrumar: true },
  pedido: { estado: 'erro', motivo: 'parou', arrumar: true, pedido: true }, descobrir: { estado: 'descobrir' },
};
for (const idioma of ['pt', 'en']) for (const tema of ['dark', 'light']) test(`o app no cartão se lê e cabe (${idioma}, ${tema})`, sem, async (t) => {
  const casa = await subir(t), m = comApp(), p = await paginaDoApp(t, casa, m, { idioma, tema, largura: 1280, altura: 800 });
  for (const [nome, app] of Object.entries(TELAS_DO_APP)) {
    m.app = app; await reler(p); await p.waitForSelector(`.ap[data-estado=${app.estado}]`); await p.waitForFunction(() => [...document.querySelectorAll('.ch-main img')].every((i) => i.complete && i.naturalWidth));
    for (const b of await p.locator('.ap-b, .ap-acoes .cheio').all()) assert.ok(await contraste(b) >= 7, nome);
    for (const [w, h] of [[320, 844], [390, 844], [1280, 800]]) {
      await p.setViewportSize({ width: w, height: h }); await p.locator('#conversa').evaluate((c) => c.scrollTo({ top: c.scrollHeight, behavior: 'instant' })); await p.waitForTimeout(120); assert.deepEqual(await semSobra(p), { pagina: 0, conversa: 0, fora: [] }, `${nome} ${w}`);
      if (w < 600) for (const b of await p.locator('.ap-acoes > *, .ap-copia').all()) assert.ok((await b.boundingBox()).height >= 43.5, `${nome}: alvo do dedo`);
      if (w > 320 && idioma === 'pt') await foto(p, `${nome}-${tema}-${w}x${h}`);
    }
  }
  assert.deepEqual(m.erros, []);
});

test('fotos do dono: a mensagem nova com uma tarefa andando e outra pronta', { skip: !CHROME || !FOTOS, timeout: 180_000 }, async (t) => {
  const casa = await subir(t);
  for (const tema of ['dark', 'light']) for (const [largura, altura] of [[1440, 1000], [390, 1000]]) {
    const dados = conversaDoDono(); Object.assign(dados.tarefas[1], { desde: em(-2) }); dados.avisos.push({ id: 'fato-7', numero: 1, titulo: tarefas[0].titulo, tipo: 'plano', quando: em(-2.5), aprovado: true, fechado: em(-2), aberto: false });
    const { m } = comTurno(dados); m.falas = FALAS; const p = await pagina(t, casa, m, { largura, altura, tema });
    await p.waitForTimeout(200); await foto(p, `cena-parada-${tema}-${largura}`);
    await mandarNoChat(p, 'e o cupom, falta muito?'); await p.waitForSelector('.cv-msg.digitando'); await p.waitForTimeout(400); await foto(p, `cena-pensando-${tema}-${largura}`);
    await p.close();
  }
});

test('um som por confirmação, também com duas abas, e nenhum pelo que já estava lá', sem, async (t) => {
  const casa = await subir(t), m = { dados: { ...structuredClone(DADOS), confirmacoes: [conf({ id: 'velha' })] } }, p = await pagina(t, casa, m), q = await pagina(t, casa, m, { ctx: p.context() });
  // O Chrome sem tela não tem saída de som: um AudioContext de mentira conta as notas.
  const somar = () => { window.sons = 0; const no = () => ({ connect: (x) => x, start: () => { window.sons++; }, stop() {}, frequency: {}, gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} } }); window.AudioContext = class { state = 'running'; currentTime = 0; destination = {}; resume = async () => {}; createOscillator = no; createGain = no; }; };
  const chaves = () => p.evaluate(() => Object.keys(localStorage).filter((k) => k === 'revy-sons-vistos').map((k) => [k, localStorage.getItem(k)]).join('|'));
  await p.evaluate(somar); await q.evaluate(somar);
  for (const x of [p, q]) await x.locator('.ch-pede h4').click(); // o navegador só libera o áudio depois de um gesto
  await reler(p); assert.ok((await chaves()).includes('conf-velha'), 'a que já estava lá fica anotada, sem soar');
  await p.waitForTimeout(2100); // sons a menos de 2 s um do outro viram um só
  m.dados.confirmacoes.push(conf({ id: 'nova', numero: 1 }));
  await reler(p); await reler(q); await reler(p); await reler(q);
  await p.waitForTimeout(700); assert.ok((await chaves()).includes('conf-nova'));
  assert.equal(await p.evaluate(() => window.sons) + await q.evaluate(() => window.sons), 6, 'as três notas do aviso, uma vez');
  assert.deepEqual(m.erros, []);
});

for (const idioma of ['pt', 'en']) for (const tema of ['dark', 'light']) test(`cabe de 320 a 2560 (${idioma}, ${tema}): 0, 1 e 20 tarefas, texto longo, conversa vazia`, sem, async (t) => {
  const casa = await subir(t), longo = `Título muito comprido ${'com-uma-palavra-sem-espaço'.repeat(6)} e mais texto até não caber em nenhuma linha`;
  const muitas = Array.from({ length: 20 }, (_, i) => T(i + 1, i % 3 ? `Tarefa número ${i + 1}` : longo, { papeis: [Object.keys(PAPEL)[i % 6]], estado: i % 5 === 4 ? 'travou' : 'fazendo', motivo: i % 5 === 4 ? longo : null, acao: i % 5 === 4 ? { tipo: 'retomar' } : null }));
  const casos = { zero: vazio, uma: { tarefas: [tarefas[0]], avisos: [criada(tarefas[0], -29.5)], confirmacoes: [] }, vinte: { tarefas: muitas, avisos: muitas.map((x) => criada(x, -29.5)), confirmacoes: [conf({ numero: 1, pergunta: `Aprovar? ${longo}`, texto: longo, titulo: longo, plano: { decisoes: `${longo}\n`.repeat(20), anexos: [{ nome: `${'nome'.repeat(40)}.pdf`, tamanho: 1 }], aviso: longo } })] } };
  for (const [nome, dados] of Object.entries(casos)) {
    const m = { dados: structuredClone(dados) }, p = await pagina(t, casa, m, { tema, idioma });
    for (const largura of [320, 390, 760, 761, 1024, 1440, 1909, 2560]) {
      await p.setViewportSize({ width: largura, height: largura < 600 ? 844 : 900 }); await p.waitForTimeout(60);
      assert.deepEqual(await semSobra(p), { pagina: 0, conversa: 0, fora: [] }, `${nome} ${largura}`);
    }
    if (nome === 'vinte') {
      assert.equal(await p.locator('.ch-ct').count(), 20);
      for (const largura of [390, 1440]) { await p.setViewportSize({ width: largura, height: 900 }); await p.waitForTimeout(80); await foto(p, `longo-${idioma}-${tema}-${largura}`); }
      for (let i = 0; i < 3; i++) await p.locator('#tamanho [data-tamanho="1"]').click();
      for (const largura of [320, 1024]) { await p.setViewportSize({ width: largura, height: 900 }); await p.waitForTimeout(80); assert.deepEqual(await semSobra(p), { pagina: 0, conversa: 0, fora: [] }, `letra maior ${largura}`); }
      await p.evaluate(() => document.querySelector('#tamanho [data-tamanho="0"]').click());
    }
    assert.deepEqual(m.erros, []); await p.close();
  }
  const m = { dados: structuredClone(vazio), semConversas: true }, p = await pagina(t, casa, m, { tema, idioma, id: '' });
  assert.equal(await p.locator('.cv-sugestoes button').count(), 4);
  assert.equal(await p.locator('#pedido').getAttribute('placeholder'), idioma === 'en' ? 'New request: what do you want me to do?' : 'Novo pedido: o que você quer que eu faça?');
  for (const largura of [320, 390, 761, 1440, 2560]) { await p.setViewportSize({ width: largura, height: 844 }); await p.waitForTimeout(60); assert.deepEqual(await semSobra(p), { pagina: 0, conversa: 0, fora: [] }, `vazia ${largura}`); if ([390, 1440].includes(largura)) await foto(p, `vazia-${idioma}-${tema}-${largura}`); }
  await p.locator('.cv-sugestoes button').first().click();
  assert.equal(await p.locator('#pedido').inputValue(), idioma === 'en' ? 'Fix a bug I found' : 'Conserta um erro que eu achei');
  assert.deepEqual(m.erros, []);
});

test('fotos do dono: 1440 e 390, escuro e claro', { skip: !CHROME || !FOTOS, timeout: 180_000 }, async (t) => {
  const casa = await subir(t);
  for (const tema of ['dark', 'light']) for (const [largura, altura] of [[1909, 820], [1440, 900], [390, 844]]) {
    const p = await pagina(t, casa, {}, { largura, altura, tema }); await p.waitForTimeout(300); await foto(p, `conversa-${tema === 'dark' ? 'escuro' : 'claro'}-${largura}`);
    if (largura === 390) { await p.locator('.ch-anda summary').click(); await p.waitForTimeout(250); await foto(p, `andando-${tema === 'dark' ? 'escuro' : 'claro'}-390`); }
    await p.close();
  }
});
