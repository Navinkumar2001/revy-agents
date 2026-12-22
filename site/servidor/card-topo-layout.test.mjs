// O topo da conversa de um card do Desenvolvedor: o trilho de etapas centralizado, a linha de baixo ("Fazendo a entrega 3 de 5 ·
// etapa 5 de 8"), o painel "Entregas do plano" com "Ver as mudanças" no cabeçalho dele e o respiro até o chat. Servidor real,
// rotas /api/esteira stubadas no navegador. Prints: CARD_TOPO_FOTOS=<pasta>; CARD_TOPO_SO_FOTOS=1 só tira os prints (o "antes").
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

const CHROME = encontrarChrome();
const FOTOS = process.env.CARD_TOPO_FOTOS;
const SO_FOTOS = process.env.CARD_TOPO_SO_FOTOS === '1';
const sem = { skip: !CHROME, timeout: 90_000 };
const T = Date.parse('2026-12-19T03:40:00Z');
const ID = '00000000-0000-4000-8000-000000000008';

async function subir(t) {
  const raiz = await mkdtemp(join(tmpdir(), 'card-topo-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos: { desenvolvedor: true } }));
  await writeFile(join(raiz, 'config', 'agentes.json'), JSON.stringify({ agentes: {
    desenvolvedor: { personagem: 'trabalho', instrucoes: '', contas: [], nome: 'Desenvolvedor', faz: 'Do pedido à PR', criadoEm: '2026-12-03T00:00:00Z', esteira: { etapas: { grill: true, produto: true, design: true, dev: true, qa: true, review: true } } },
  } }));
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true } }));
  definirSenha(raiz, 'ana', 'senha-da-ana-123');
  const conversa = { id: ID, titulo: 'Botão Publicar agora', agente: 'desenvolvedor', mensagens: [{ role: 'user', texto: 'Quero um botão Publicar agora no card.' }] };
  const conversas = { ocultar: async (d, ids) => ({ ocultas: ids.length }), donaDe: async () => 'ana', daPessoa: async (id) => (id === ID ? conversa : null),
    listar: async (q, o = {}) => (o.agente === 'desenvolvedor' ? [{ ...conversa, quando: new Date(T).toISOString() }] : []) };
  const agente = { estado: () => ({ dono: 'ana', disponivel: true }), andamento: () => [], falhas: () => [], cancelar: () => true, enviar: async () => ({ mensagem: 'ok' }) };
  const claudeCode = { estado: async () => ({ estado: 'logado', dica: '' }), contas: async () => [], enviar: async () => ({ mensagem: 'ok' }), escrita: () => false, navegador: () => 'nenhum', listarNavegadores: async () => [], andamento: () => [], cancelar: () => true, falhas: () => [] };
  const s = criarServidor({ raiz, senha: 'x', agora: () => T, env: { OPENCODE_API_KEY: 'k' }, agente, claudeCode, conversas, sincronizar: () => ({ status: 'ok' }), pausaSync: 0, uso: { listar: async () => [] } });
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
  t.after(() => new Promise((ok) => { s.closeAllConnections?.(); s.close(ok); }));
  return `http://127.0.0.1:${s.address().port}`;
}

// O card 8 da esteira ("Botão Publicar agora"): as 8 etapas e as 5 entregas que o Plano escreveu, no estado `n` de 5.
const TITULOS = ['Pedido de pular no estado do deploy', 'Rota "Publicar agora" e disparo do deploy', 'Botão na conversa do card', '"Situação agora" e resposta do agente', 'Linhas "Subindo agora" e "Está no ar"'];
const CRITERIOS = [[1, 2, 3, 4, 5], [6, 7, 8, 9, 10, 11, 12], [13, 14, 15], [16, 17], [18]];
const COMMITS = ['e41c0a7', 'e41c0a7', '9b2d5f3', '81d3ce5', '81d3ce5'];
function card8(n, { entregas = true } = {}) {
  const etapaAtual = n === 5 ? 'qa' : 'dev';
  const ordem = ['grill', 'produto', 'design', 'aprovacao', 'dev', 'qa', 'review', 'pr'], i = ordem.indexOf(etapaAtual);
  const itens = TITULOS.map((titulo, k) => ({ numero: k + 1, titulo, criterios: CRITERIOS[k], estado: k < n ? 'feita' : k === n ? 'fazendo' : 'falta', commit: k < n ? COMMITS[k] : null }));
  return {
    card: { numero: 8, titulo: 'Botão Publicar agora', repo: 'gustavocardoso/brain-motor', estado: 'fazendo', etapa: etapaAtual, conversa: ID, atualizado: '2026-12-19T03:40:00Z', pr: 'https://github.com/gustavocardoso/brain-motor/pull/170', motivo: null, esperandoVoce: false },
    etapas: ordem.map((etapa, k) => ({ etapa, estado: k < i ? 'feita' : k === i ? 'agora' : 'falta' })),
    arquivos: { decisoes: '- decidido', spec: '# Spec do card 8' }, perguntaAberta: null, podeMandarNaMain: false,
    entregas: entregas ? { total: 5, feitas: n, itens } : null,
  };
}

// O card 9 da VPS: rápida, sem Plano (produto, design, aprovação e QA pulados), então uma entrega só, a do pedido inteiro.
function card9({ feita = false } = {}) {
  const etapas = { grill: 'feita', produto: 'pulada', design: 'pulada', aprovacao: 'pulada', dev: feita ? 'feita' : 'agora', qa: 'pulada', review: feita ? 'agora' : 'falta', pr: 'falta' };
  return {
    card: { numero: 9, titulo: 'O pensamento do DeepSeek não aparece ao vivo', repo: 'gustavocardoso/brain-motor', estado: 'fazendo', etapa: feita ? 'review' : 'dev', conversa: ID, atualizado: '2026-12-19T03:40:00Z', pr: null, motivo: null, esperandoVoce: false },
    etapas: Object.entries(etapas).map(([etapa, estado]) => ({ etapa, estado })),
    arquivos: { decisoes: '- decidido', spec: '# Pensamento do DeepSeek ao vivo em "Ver passos"' }, perguntaAberta: null, podeMandarNaMain: false, nivel: 'rapida',
    entregas: { total: 1, feitas: feita ? 1 : 0, itens: [{ numero: 1, titulo: 'Pensamento do DeepSeek ao vivo em "Ver passos"', criterios: [1, 2, 3, 4], estado: feita ? 'feita' : 'fazendo', commit: feita ? '5d1e9a2' : null }] },
  };
}

let navegador;
test.after(async () => { await navegador?.close(); });
async function abrir(t, dados, { largura = 1440, altura = 900, tema = 'light' } = {}) {
  const url = await subir(t);
  const e = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'ana', senha: 'senha-da-ana-123' }) });
  const [nome, valor] = e.headers.get('set-cookie').split(';')[0].split('=');
  navegador ??= await chromium.launch({ executablePath: CHROME, headless: true });
  const ctx = await navegador.newContext({ viewport: { width: largura, height: altura }, locale: 'pt-BR', reducedMotion: 'reduce', colorScheme: tema });
  t.after(() => ctx.close());
  await ctx.addCookies([{ name: nome, value: valor, url }]);
  await ctx.addInitScript((tm) => { try { localStorage.setItem('revy-tema', tm); } catch {} }, tema);
  const p = await ctx.newPage();
  const erros = []; p.on('pageerror', (x) => erros.push(x.message));
  await p.route('**/api/esteira/**', (rota) => {
    const caminho = new URL(rota.request().url()).pathname;
    if (caminho === '/api/esteira/card') return rota.fulfill({ contentType: 'application/json', body: JSON.stringify(dados) });
    if (caminho === '/api/esteira/esperando') return rota.fulfill({ contentType: 'application/json', body: JSON.stringify({ itens: [] }) });
    return rota.fulfill({ contentType: 'application/json', body: JSON.stringify({ cards: [], ok: true }) });
  });
  await p.goto(`${url}/conversa?agente=desenvolvedor&abrir=${ID}`);
  await p.locator('#workspace:not(.carregando)').waitFor();
  await p.locator('#faixa-esteira').waitFor({ state: 'visible' });
  return { p, erros };
}
const foto = async (p, nome) => { if (!FOTOS) return; mkdirSync(FOTOS, { recursive: true }); await p.waitForTimeout(150); await p.screenshot({ path: join(FOTOS, nome) }); };
const caixa = (p, sel) => p.locator(sel).boundingBox();

test('prints: claro e escuro em 1920, 1440 e 390, com 2 de 5 entregas', { ...sem, timeout: 180_000, skip: !CHROME || !FOTOS }, async (t) => {
  for (const tema of ['light', 'dark']) for (const [largura, altura] of [[1920, 1080], [1440, 900], [390, 844]]) {
    const { p } = await abrir(t, card8(2), { largura, altura, tema });
    await foto(p, `${SO_FOTOS ? 'antes' : 'depois'}-${largura}-${tema === 'light' ? 'claro' : 'escuro'}.png`);
  }
});

test('prints: card rápida (1 entrega) e o foco do trilho pelo Tab, claro e escuro em 1440 e 390', { ...sem, timeout: 180_000, skip: !CHROME || !FOTOS || SO_FOTOS }, async (t) => {
  for (const tema of ['light', 'dark']) for (const [largura, altura] of [[1440, 900], [390, 844]]) {
    const nome = `${largura}-${tema === 'light' ? 'claro' : 'escuro'}`;
    const { p } = await abrir(t, card9(), { largura, altura, tema });
    await p.locator('#entregas-card').waitFor({ state: 'visible' });
    await foto(p, `rapida-${nome}.png`);
    await p.locator('#faixa-esteira .ps-abre').click(); await p.locator('#faixa-esteira .ps-abre').click(); await p.keyboard.press('Shift');
    await foto(p, `clique-${nome}.png`);
    await focarComTab(p, '#faixa-esteira .ps-abre');
    await foto(p, `tab-${nome}.png`);
  }
});

// Tab até o seletor ganhar o foco (o caminho de quem usa o teclado); falha se não chegar.
async function focarComTab(p, sel) {
  await p.locator('#pedido').focus(); await p.locator('#pedido').blur();
  for (let i = 0; i < 80; i++) {
    if (await p.locator(sel).evaluate((n) => n === document.activeElement)) return;
    await p.keyboard.press('Tab');
  }
  assert.fail(`o Tab não chegou em ${sel}`);
}
const anelDe = (p, sel) => p.locator(sel).evaluate((n) => { const cs = getComputedStyle(n); return { foco: n === document.activeElement, visivel: n.matches(':focus-visible'), outline: cs.outlineStyle === 'none' ? 'none' : `${cs.outlineWidth} ${cs.outlineStyle}`, offset: cs.outlineOffset, sombra: cs.boxShadow }; });

const soDepois = { ...sem, skip: !CHROME || SO_FOTOS };

test('stepper: centralizado, a etapa atual em destaque e a linha "Fazendo a entrega 3 de 5 · Etapa 5 de 8"', soDepois, async (t) => {
  const { p, erros } = await abrir(t, card8(2));
  const atual = p.locator('#faixa-esteira .ps-trilho [aria-current="step"]');
  assert.equal(await atual.innerText(), 'Fazer');
  const trilho = await caixa(p, '#faixa-esteira .ps-trilho'), pane = await caixa(p, '#painel-chat');
  const meioTrilho = trilho.x + trilho.width / 2, meioPane = pane.x + pane.width / 2;
  assert.ok(Math.abs(meioTrilho - meioPane) < 24, `trilho no meio: ${meioTrilho} x ${meioPane}`);
  const fundo = await atual.evaluate((n) => getComputedStyle(n).backgroundColor);
  assert.notEqual(fundo, 'rgba(0, 0, 0, 0)', 'a atual é uma pílula com fundo');
  assert.equal(await p.locator('#faixa-sub').innerText(), 'Fazendo a entrega 3 de 5 · Etapa 5 de 8');
  assert.deepEqual(erros, []);
});

test('entregas: 0, 2 e 5 de 5, com o estado e o commit de cada uma', soDepois, async (t) => {
  for (const [n, estados] of [[0, ['Fazendo', 'Falta', 'Falta', 'Falta', 'Falta']], [2, ['Feita', 'Feita', 'Fazendo', 'Falta', 'Falta']], [5, ['Feita', 'Feita', 'Feita', 'Feita', 'Feita']]]) {
    const dados = card8(n); if (n === 5) dados.entregas.itens.forEach((e) => { e.estado = 'feita'; });
    const { p, erros } = await abrir(t, dados);
    const painel = p.locator('#entregas-card');
    await painel.waitFor({ state: 'visible' });
    assert.equal(await painel.locator('.en-conta').innerText(), `${n} de 5`);
    assert.equal(await painel.locator('.en-abre').getAttribute('aria-expanded'), 'true', 'no desktop o painel vem aberto');
    assert.deepEqual(await painel.locator('.en-item .en-chip').allInnerTexts(), estados);
    assert.equal(await painel.locator('.en-barra i.feita').count(), n);
    const commits = await painel.locator('.en-item a.en-commit').evaluateAll((as) => as.map((a) => [a.textContent, a.getAttribute('href')]));
    assert.equal(commits.length, n);
    if (n) assert.deepEqual(commits[0], ['e41c0a7', 'https://github.com/gustavocardoso/brain-motor/commit/e41c0a7']);
    assert.equal(await painel.locator('.en-item').first().locator('.en-crit').innerText(), 'C1–C5');
    if (n === 0) assert.equal(await p.locator('#faixa-sub').innerText(), 'Fazendo a entrega 1 de 5 · Etapa 5 de 8');
    if (n === 5) assert.equal(await p.locator('#faixa-sub').innerText(), '5 de 5 entregas feitas · Etapa 6 de 8');
    assert.deepEqual(erros, []);
  }
});

test('"Ver as mudanças" no cabeçalho do painel, à direita, e 16 px até o chat; recolher esconde os cartões', soDepois, async (t) => {
  const { p, erros } = await abrir(t, card8(2));
  const pr = p.locator('#entregas-card .en-cab a.es-link-pr');
  assert.equal(await pr.count(), 1);
  assert.equal(await p.locator('#faixa-esteira a.es-link-pr').count(), 0, 'o link sai da faixa');
  assert.equal(await pr.getAttribute('href'), 'https://github.com/gustavocardoso/brain-motor/pull/170');
  const cab = await caixa(p, '#entregas-card .en-cab'), lk = await caixa(p, '#entregas-card .en-cab a.es-link-pr');
  assert.ok(cab.x + cab.width - (lk.x + lk.width) < 16, 'o link encosta na direita do cabeçalho');
  const painel = await caixa(p, '#entregas-card'), chat = await caixa(p, '#conversa');
  assert.ok(chat.y - (painel.y + painel.height) >= 15.5, `respiro até o chat: ${chat.y - (painel.y + painel.height)}`);
  await p.locator('#entregas-card .en-abre').click();
  assert.equal(await p.locator('#entregas-card .en-abre').getAttribute('aria-expanded'), 'false');
  assert.equal(await p.locator('#entregas-card .en-lista').isVisible(), false);
  assert.deepEqual(erros, []);
});

test('card antigo sem entregas: o painel não aparece, "Ver as mudanças" fica na faixa, com o mesmo respiro', soDepois, async (t) => {
  const { p, erros } = await abrir(t, card8(2, { entregas: false }));
  assert.equal(await p.locator('#entregas-card').isVisible(), false);
  assert.equal(await p.locator('#faixa-esteira a.es-link-pr').count(), 1);
  assert.equal(await p.locator('#faixa-sub').innerText(), 'Etapa 5 de 8');
  const sub = await caixa(p, '#faixa-sub'), chat = await caixa(p, '#conversa');
  assert.ok(chat.y - (sub.y + sub.height) >= 15.5, `respiro até o chat: ${chat.y - (sub.y + sub.height)}`);
  assert.deepEqual(erros, []);
});

test('celular: o painel começa recolhido, o trilho mostra só a etapa atual e o link vira ícone', soDepois, async (t) => {
  const { p, erros } = await abrir(t, card8(2), { largura: 390, altura: 844 });
  await p.locator('#entregas-card').waitFor({ state: 'visible' });
  assert.equal(await p.locator('#entregas-card .en-abre').getAttribute('aria-expanded'), 'false');
  assert.equal(await p.locator('#entregas-card .en-lista').isVisible(), false);
  const visiveis = await p.locator('#faixa-esteira .ps-trilho .ps-txt').evaluateAll((l) => l.filter((n) => n.offsetParent).map((n) => n.textContent));
  assert.deepEqual(visiveis, ['Fazer']);
  const pr = p.locator('#entregas-card a.es-link-pr');
  assert.equal(await pr.getAttribute('aria-label'), 'Ver as mudanças');
  const b = await pr.boundingBox();
  assert.ok(b.width >= 44 && b.height >= 44, `alvo de toque: ${b.width}x${b.height}`);
  const largura = await p.evaluate(() => document.documentElement.scrollWidth);
  assert.ok(largura <= 390, `sem rolagem lateral: ${largura}`);
  await p.locator('#entregas-card .en-abre').click();
  assert.equal(await p.locator('#entregas-card .en-lista').isVisible(), true);
  assert.deepEqual(erros, []);
});

test('card rápida, sem Plano: o painel mostra 0 de 1 com o Fazer andando e 1 de 1, com o commit, depois da checagem', soDepois, async (t) => {
  for (const feita of [false, true]) {
    const { p, erros } = await abrir(t, card9({ feita }));
    const painel = p.locator('#entregas-card');
    await painel.waitFor({ state: 'visible' });
    assert.equal(await painel.locator('.en-conta').innerText(), feita ? '1 de 1' : '0 de 1');
    assert.deepEqual(await painel.locator('.en-item .en-chip').allInnerTexts(), [feita ? 'Feita' : 'Fazendo']);
    assert.equal(await painel.locator('.en-item').first().innerText().then((x) => x.includes('Pensamento do DeepSeek ao vivo em "Ver passos"')), true);
    assert.equal(await painel.locator('.en-item a.en-commit').count(), feita ? 1 : 0);
    assert.match(await p.locator('#faixa-sub').innerText(), feita ? /^1 de 1 entregas feitas · Etapa \d+ de \d+$/ : /^Fazendo a entrega 1 de 1 · Etapa \d+ de \d+$/);
    assert.deepEqual(erros, []);
  }
});

test('trilho: o clique não deixa contorno na fileira, nem com uma tecla depois, e a pílula não some com o mouse; o Tab mostra o anel do painel, um só', soDepois, async (t) => {
  for (const tema of ['light', 'dark']) {
    const { p, erros } = await abrir(t, card8(2), { tema });
    const abre = '#faixa-esteira .ps-abre';
    await p.locator(abre).click();
    assert.equal(await p.locator(abre).getAttribute('aria-expanded'), 'true', 'o clique abre a lista');
    await p.keyboard.press('Shift'); // o atalho do print: antes, a tecla acendia o anel no botão focado pelo clique
    const clicado = await anelDe(p, abre);
    assert.equal(clicado.visivel, false, `${tema}: sem anel depois do clique`);
    const pilula = p.locator('#faixa-esteira .ps-passo.agora');
    const [cor, fundo] = await pilula.evaluate((n) => [getComputedStyle(n).color, getComputedStyle(n).backgroundColor]);
    assert.notEqual(cor, fundo, `${tema}: com o mouse em cima, o nome da etapa atual não some na pílula`);
    await p.locator(abre).click();
    assert.equal(await p.locator(abre).getAttribute('aria-expanded'), 'false', 'o segundo clique fecha');
    await focarComTab(p, abre);
    const tab = await anelDe(p, abre);
    assert.deepEqual([tab.visivel, tab.outline, tab.offset, tab.sombra], [true, '2px solid', '2px', 'none'], `${tema}: o anel do teclado, sem o --ring por cima`);
    await p.keyboard.press('Enter');
    assert.equal(await p.locator(abre).getAttribute('aria-expanded'), 'true', 'Enter abre');
    await p.keyboard.press('Escape');
    assert.equal(await p.locator(abre).getAttribute('aria-expanded'), 'false', 'Esc fecha');
    assert.equal((await anelDe(p, abre)).foco, true, 'e o foco fica no trilho');
    assert.deepEqual(erros, []);
  }
});

// Card com a PR pronta que o dono só chamou para conversar: o servidor manda `respondendo` e as etapas todas feitas. O topo
// fica na etapa real (todas feitas, "Respondendo" no fim) e não volta para "Etapa 5 de 8 · Fazer".
test('respondendo: com a PR pronta e só respondendo ao dono, o topo não volta para o Fazer', soDepois, async (t) => {
  const dados = card8(5);
  dados.card = { ...dados.card, etapa: 'dev', respondendo: true };
  dados.etapas = dados.etapas.map((e) => ({ ...e, estado: 'feita' }));
  for (const largura of [1440, 390]) {
    const { p, erros } = await abrir(t, dados, { largura, altura: largura === 390 ? 844 : 900 });
    assert.equal(await p.locator('#faixa-esteira .ps-trilho [aria-current="step"]').count(), 0, 'nenhuma etapa em andamento');
    assert.equal((await p.locator('#faixa-esteira .ps-fim').innerText()).trim(), 'Respondendo');
    assert.equal(await p.locator('#faixa-sub').innerText(), '5 de 5 entregas feitas');
    assert.doesNotMatch(await p.locator('#faixa-esteira').innerText(), /Etapa \d+ de \d+/);
    await foto(p, `card-topo-respondendo-${largura}.png`);
    assert.deepEqual(erros, []);
  }
});
