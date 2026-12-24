// "Trocar a conta" no navegador: o menu "…" da tarefa, o botão no aviso de tarefa parada pela conta (quadro, popup e conversa do
// card) e o seletor do chat no card. Rotas /api/esteira stubadas. Prints: TROCA_CONTA_FOTOS=<pasta>.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { encontrarChrome } from '../../ops/arquivos/arquivos.mjs';
import { criarServidor } from './server.mjs';
import { arquivoPessoas } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';
import { AGORA, CONTAS, ID, abrirQuadro, detalhe, navegar, tarefa } from './teste/quadro-agentes.mjs';

const CHROME = encontrarChrome(), sem = { skip: !CHROME, timeout: 180_000 };
let nav; test.after(() => nav?.close());
const FOTOS = process.env.TROCA_CONTA_FOTOS;
const foto = async (p, nome) => { if (!FOTOS) return; mkdirSync(FOTOS, { recursive: true }); await p.waitForTimeout(200); await p.screenshot({ path: join(FOTOS, `${nome}.png`) }); };
const TELAS = { computador: [1440, 900], celular: [390, 844] };
const T = {
  pt: { trocar: 'Trocar a conta', limite: /O limite de uso acabou\. Continuo sozinho às/, uso: '5 horas 12% usado, semana 30% usado', titulo: 'Exportar o relatório em CSV', frase: 'Esperando o limite', login: 'O login do Claude expirou. Entre de novo em Ajustes, Modelos.' },
  en: { trocar: 'Switch account', limite: /The usage limit ran out\. I'll continue on my own at/, uso: '5 hours 12% used, week 30% used', titulo: 'Export the report as CSV', frase: 'Waiting for the limit', login: 'The Claude sign-in expired. Sign in again in Settings, Models.' },
};
const parado = (i, extra = {}) => tarefa(7, 'na-fila', { titulo: T[i].titulo, contaParada: 'limite', podeTrocarConta: true, motivo: 'limite da conta pessoal', retomarEm: new Date(AGORA + 3 * 3600000).toISOString(), papeis: [], podeTrocarNivel: false, progresso: { pct: 40, corrigindo: false, frase: T[i].frase }, ...extra });
const travado = (i) => tarefa(8, 'travou', { titulo: T[i].titulo, contaParada: 'login', podeTrocarConta: true, motivo: T[i].login, acao: { tipo: 'retomar' }, esperandoVoce: true, progresso: { pct: 40, corrigindo: false, frase: T[i].login } });
const itens = (p) => p.locator('.tf-menu [role^=menuitem]');
// Cada linha do menu: altura, recuo do texto e do ícone, contados da borda do menu.
const linhas = (p) => p.evaluate(() => { const m = document.querySelector('.tf-menu').getBoundingClientRect(); return [...document.querySelectorAll('.tf-menu [role^=menuitem]')].map((x) => { const r = x.getBoundingClientRect(), de = (el) => (el ? Math.round(el.getBoundingClientRect().left - m.left) : null); return { texto: x.querySelector('b').textContent, altura: Math.round(r.height), linha: de(x), icone: de(x.querySelector('svg.tf-i')), rotulo: de(x.querySelector('b')) }; }); });
async function menuInteiro(p, altura) {
  const l = await linhas(p), [um] = l;
  assert.ok(l.length >= 4, String(l.length));
  for (const x of l) assert.deepEqual([x.altura, x.linha, x.icone, x.rotulo], [altura, um.linha, um.icone, um.rotulo], x.texto);
  assert.ok(um.icone >= 14, `o ícone encosta na borda: ${um.icone}`);
}
// O menu aberto num aviso: alinhado à esquerda do botão e dentro da área da conversa.
async function dentroDaConversa(p, botao, largura) {
  const [m, b, c] = [await p.locator('.tf-menu').boundingBox(), await botao.boundingBox(), await p.locator('#conversa').boundingBox()];
  assert.ok(m.x >= c.x && m.x + m.width <= Math.min(largura, c.x + c.width), `menu ${m.x}+${m.width} fora de ${c.x}+${c.width}`);
  assert.ok(Math.abs(m.x - b.x) <= 1 || m.x + m.width >= c.x + c.width - 10, `menu em ${m.x}, botão em ${b.x}`);
}

for (const idioma of ['pt', 'en']) for (const [tela, [largura, altura]] of Object.entries(TELAS)) {
  test(`quadro e popup: aviso com o botão, menu com o uso e a troca (${idioma}, ${tela})`, sem, async (t) => {
    const x = T[idioma];
    const { p, estado } = await abrirQuadro(t, nav ??= await navegar(CHROME), { largura, altura, idioma, cards: [parado(idioma), travado(idioma)] });
    await p.locator('[data-k=col-fila]').click();
    const cartao = p.locator('.qa-tc[data-n="7"]');
    assert.match(await cartao.locator('.qa-fr').innerText(), x.limite);
    await cartao.scrollIntoViewIfNeeded(); await foto(p, `quadro-aviso-${tela}-${idioma}`);
    await p.locator('[data-k=menu-7]').click(); assert.ok((await itens(p).allInnerTexts()).includes(x.trocar)); await p.keyboard.press('Escape');
    await p.locator('[data-k=abre-7]').click(); await p.locator('.ta-trilha').waitFor();
    assert.match(await p.locator('.ta-conta .ta-pede').innerText(), x.limite); await foto(p, `popup-aviso-${tela}-${idioma}`);
    await p.locator('[data-k=mais]').click(); await menuInteiro(p, tela === 'celular' ? 44 : 36); await foto(p, `popup-menu-inteiro-${tela}-${idioma}`);
    await itens(p).filter({ hasText: x.trocar }).click();
    await p.locator('.tf-menu [role=menuitemradio]').first().waitFor();
    assert.deepEqual(await p.locator('.tf-menu [role=menuitemradio]').evaluateAll((l) => l.map((b) => [b.querySelector('b').textContent, b.getAttribute('aria-checked')])), [[idioma === 'en' ? 'personal' : 'pessoal', 'true'], ['trabalho', 'false']]);
    assert.match(await p.locator('.tf-menu [role=menuitemradio]').nth(1).innerText(), new RegExp(x.uso));
    await foto(p, `popup-menu-${tela}-${idioma}`);
    await p.keyboard.press('Escape'); assert.equal(await p.locator('.tf-menu').count(), 0);
    await p.locator('.ta-conta [data-k=trocar-conta]').click(); await p.locator('.tf-menu [role=menuitemradio]').nth(1).click();
    await p.waitForFunction(() => !document.querySelector('.ta-conta'));
    assert.deepEqual(estado.posts.at(-1), ['conta', { numero: 7, conta: 'trabalho' }]);
    assert.deepEqual(estado.erros, []);
  });
}

// ---- A conversa do card ----
const CARD = ID(8);
async function conversa(t, idioma, card, { largura, altura }, chat = null) {
  const raiz = await mkdtemp(join(tmpdir(), 'troca-conta-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos: { desenvolvedor: true, contasClaude: true } }));
  await writeFile(join(raiz, 'config', 'agentes.json'), JSON.stringify({ agentes: { desenvolvedor: { personagem: 'trabalho', instrucoes: '', modelo: 'claude', contas: [], nome: 'Desenvolvedor', faz: 'Do pedido à PR', criadoEm: '2026-12-03T00:00:00Z', esteira: chat ? { chat: true } : {} } } }));
  await writeFile(join(raiz, 'config', 'contas-claude.json'), JSON.stringify({ padrao: 'pessoal', contas: [{ nome: 'pessoal' }, { nome: 'trabalho' }] }));
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true } })); definirSenha(raiz, 'ana', 'senha-da-ana-123');
  const c = { id: CARD, titulo: card.titulo, agente: 'desenvolvedor', mensagens: [{ role: 'user', texto: card.titulo }] };
  const conversas = { ocultar: async () => ({ ocultas: 0 }), donaDe: async () => 'ana', daPessoa: async (id) => (id === CARD ? c : null), listar: async () => [{ ...c, quando: new Date(AGORA).toISOString() }] };
  const agente = { estado: () => ({ dono: 'ana', disponivel: true }), andamento: () => [], falhas: () => [], cancelar: () => true, enviar: async () => ({ mensagem: 'ok' }) };
  const contas = CONTAS.map((x) => ({ ...x, dica: '' }));
  const claudeCode = { estado: async () => ({ estado: 'logado', dica: '', padrao: 'pessoal', contas, contasLigadas: true }), contas: async () => contas, enviar: async () => ({ mensagem: 'ok' }), escrita: () => false, navegador: () => 'nenhum', listarNavegadores: async () => [], andamento: () => [], cancelar: () => true, falhas: () => [] };
  const s = criarServidor({ raiz, senha: 'x', agora: () => AGORA, env: { OPENCODE_API_KEY: 'k' }, agente, claudeCode, conversas, sincronizar: () => ({ status: 'ok' }), pausaSync: 0, uso: { listar: async () => [] } });
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok)); t.after(() => new Promise((ok) => { s.closeAllConnections?.(); s.close(ok); }));
  const url = `http://127.0.0.1:${s.address().port}`;
  const e = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'ana', senha: 'senha-da-ana-123' }) });
  const [nome, valor] = e.headers.get('set-cookie').split(';')[0].split('=');
  nav ??= await navegar(CHROME);
  const ctx = await nav.newContext({ viewport: { width: largura, height: altura }, locale: idioma === 'en' ? 'en-US' : 'pt-BR', reducedMotion: 'reduce', serviceWorkers: 'block' }); t.after(() => ctx.close());
  await ctx.addCookies([{ name: nome, value: valor, url }, ...(idioma === 'en' ? [{ name: 'painel_idioma', value: 'en', url }] : [])]);
  const p = await ctx.newPage(), estado = { card, posts: [], erros: [] };
  p.on('pageerror', (x) => estado.erros.push(x.message));
  await p.clock.setFixedTime(new Date(AGORA));
  await p.route('**/api/esteira/**', (rota) => {
    const caminho = new URL(rota.request().url()).pathname, json = (corpo) => rota.fulfill({ contentType: 'application/json', body: JSON.stringify(corpo) });
    if (rota.request().method() === 'POST') {
      const corpo = rota.request().postDataJSON(); estado.posts.push([caminho, corpo]);
      if (caminho === '/api/esteira/conta') Object.assign(estado.card, { conta: corpo.conta, contaParada: null, retomarEm: null, motivo: null, estado: 'fazendo' });
      return json({ card: estado.card });
    }
    if (chat && caminho === '/api/esteira/card') return rota.fulfill({ status: 404, contentType: 'application/json', body: '{"erro":"Card não encontrado."}' });
    if (chat && caminho === '/api/esteira/conversa') return json({ agora: new Date(AGORA).toISOString(), tarefas: [estado.card], confirmacoes: [], avisos: [{ id: 'criada-7', numero: estado.card.numero, titulo: estado.card.titulo, tipo: 'criada', quando: new Date(AGORA - 60000).toISOString() }] });
    if (caminho === '/api/esteira/card') return json(detalhe(estado.card));
    if (caminho === '/api/esteira/contas') return json({ atual: estado.card.conta, contas: CONTAS });
    if (caminho === '/api/esteira/esperando') return json({ itens: [] });
    return json({ cards: [], modelos: [], ok: true });
  });
  await p.goto(`${url}/conversa?agente=desenvolvedor&abrir=${CARD}`);
  await p.locator('#workspace:not(.carregando)').waitFor(); await p.locator(chat ? '.ch-ct' : '#faixa-esteira').first().waitFor({ state: 'visible' });
  return { p, estado };
}

for (const idioma of ['pt', 'en']) for (const [tela, [largura, altura]] of Object.entries(TELAS)) {
  test(`conversa do card: o botão no aviso do limite troca a conta (${idioma}, ${tela})`, sem, async (t) => {
    const x = T[idioma], card = { ...parado(idioma, { numero: 8 }), numero: 8, conversa: CARD };
    const { p, estado } = await conversa(t, idioma, card, { largura, altura });
    const botao = p.locator('.es-troca-conta button');
    assert.equal(await botao.innerText(), x.trocar);
    assert.match(await p.locator('#esteira-ponta .es-espera').innerText(), x.limite);
    await botao.scrollIntoViewIfNeeded(); await foto(p, `conversa-aviso-${tela}-${idioma}`);
    await botao.click(); await p.locator('.tf-menu [role=menuitemradio]').first().waitFor(); await dentroDaConversa(p, botao, largura); await foto(p, `conversa-menu-${tela}-${idioma}`);
    await p.locator('.tf-menu [role=menuitemradio]').nth(1).click();
    await p.waitForFunction(() => !document.querySelector('.es-troca-conta'));
    assert.deepEqual(estado.posts.at(-1), ['/api/esteira/conta', { numero: 8, conta: 'trabalho' }]);
    assert.deepEqual(estado.erros, []);
  });
}

test('conversa do card com o login vencido: o botão fica no card que travou, e o seletor do chat também troca', sem, async (t) => {
  const card = { ...travado('pt'), conversa: CARD };
  const { p, estado } = await conversa(t, 'pt', card, { largura: 1440, altura: 900 });
  await p.locator('.es-troca-conta button').waitFor(); await foto(p, 'conversa-login-computador-pt');
  await p.locator('#seletor').click(); await p.locator('.cv-conta[role=radio]').filter({ hasText: 'trabalho' }).click();
  await p.waitForFunction(() => !document.querySelector('.es-troca-conta'));
  assert.deepEqual(estado.posts.at(-1), ['/api/esteira/conta', { numero: 8, conta: 'trabalho' }]);
  assert.deepEqual(estado.erros, []);
});

for (const idioma of ['pt', 'en']) for (const [tela, [largura, altura]] of Object.entries(TELAS)) for (const motivo of ['limite', 'login']) {
  test(`conversa principal: a tarefa parada (${motivo}) pede a troca de conta, e o bloco some quando ela anda (${idioma}, ${tela})`, sem, async (t) => {
    const x = T[idioma], de = { conversa: ID(7), desde: new Date(AGORA - 30000).toISOString() };
    const card = motivo === 'limite' ? parado(idioma, de) : parado(idioma, { ...de, contaParada: 'login', retomarEm: null, motivo: 'login da conta pessoal expirado' });
    const { p, estado } = await conversa(t, idioma, card, { largura, altura }, true);
    const bloco = p.locator('.ch-pede'), botao = bloco.locator('[data-k=conta]');
    assert.equal(await botao.innerText(), x.trocar);
    assert.match(await bloco.locator('p').innerText(), motivo === 'limite' ? x.limite : idioma === 'en' ? /the personal account expired/ : /da conta pessoal expirou/);
    await bloco.scrollIntoViewIfNeeded(); await foto(p, `chat-${motivo === 'limite' ? 'aviso' : 'login'}-${tela}-${idioma}`);
    await botao.click(); await p.locator('.tf-menu [role=menuitemradio]').first().waitFor(); await dentroDaConversa(p, botao, largura);
    await foto(p, `chat-menu-${motivo}-${tela}-${idioma}`);
    await p.locator('.tf-menu [role=menuitemradio]').nth(1).click();
    await p.waitForFunction(() => !document.querySelector('.ch-pede'));
    assert.deepEqual(estado.posts.at(-1), ['/api/esteira/conta', { numero: 7, conta: 'trabalho' }]);
    assert.deepEqual(estado.erros, []);
  });
}
