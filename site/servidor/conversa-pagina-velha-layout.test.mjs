// Mensagem perdida (21 dez 2026): a Conversa abriu sem a lista de conversas na barra e o envio sumiu com a mensagem.
// A página veio do guardado do service worker, de antes de um deploy: o HTML citava /trilho.js com o `?v=` velho e o
// conversa.js (novo) importava o de agora. O navegador rodava dois trilho.js; o que não sabia do agente aberto refazia a
// lista de agentes e levava junto a caixa da lista de conversas (#cv-hist), e o renderHist da abertura e do envio quebrava.
// Servidor real, agente falso; o HTML velho é simulado trocando o `?v=` do trilho.js na resposta da página.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { encontrarChrome } from '../../ops/arquivos/arquivos.mjs';
import { arquivoPessoas } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';
import { criarServidor } from './server.mjs';

const CHROME = encontrarChrome();
const sem = { skip: !CHROME, timeout: 60_000 };
const T = Date.parse('2026-12-21T17:00:00Z');
const ID = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const msg = (texto) => [{ role: 'user', texto }, { role: 'assistant', texto: `re: ${texto}` }];
const BANCO = [
  { id: ID(1), titulo: 'Conversa da Revy', agente: null, mensagens: msg('revy') },
  { id: ID(2), titulo: 'Outra da Revy', agente: null, mensagens: msg('antiga') },
  { id: ID(3), titulo: 'Card X', agente: 'desenvolvedor', mensagens: [{ role: 'user', texto: 'Fazer a tela X' }] },
];

let navegador;
test.after(async () => { await navegador?.close(); });

async function abrir(t, { velho = false } = {}) {
  const raiz = await mkdtemp(join(tmpdir(), 'pagina-velha-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
  await writeFile(join(raiz, 'config', 'agentes.json'), JSON.stringify({ agentes: { desenvolvedor: { personagem: 'trabalho', instrucoes: '', contas: [], nome: 'Desenvolvedor', faz: 'Do pedido à PR', criadoEm: '2026-12-03T00:00:00Z' } } }));
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true } }));
  definirSenha(raiz, 'ana', 'senha-da-ana-123');
  const envios = [];
  const agente = { estado: () => ({ dono: 'ana', disponivel: true }), andamento: () => [], falhas: () => [], cancelar: () => true,
    enviar: async (a) => { envios.push(a); return { mensagem: 'feito', custo: null, modelo: a.escolha?.modelo, uso: null }; } };
  const conversas = { ocultar: async () => ({}), renomear: async () => ({}), donaDe: async () => 'ana', registrar: async () => ({}),
    daPessoa: async (id) => { const g = BANCO.find((x) => x.id === id); return g ? { id: g.id, agente: g.agente } : null; },
    salvar: async (q, c) => ({ id: c.id, quando: new Date(T).toISOString() }),
    listar: async (q, o = {}) => BANCO.filter((c) => c.agente === (o.agente && o.agente !== 'revy' ? o.agente : null)).map((c) => ({ ...c, quando: new Date(T).toISOString() })) };
  const s = criarServidor({ raiz, senha: 'x', agora: () => T, env: { OPENCODE_API_KEY: 'k' }, agente, conversas, sincronizar: () => ({ status: 'ok' }), pausaSync: 0, uso: { listar: async () => [] }, push: { avisar: async () => ({}), chavePublica: () => 'k' } });
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
  t.after(() => new Promise((ok) => { s.closeAllConnections?.(); s.close(ok); }));
  const url = `http://127.0.0.1:${s.address().port}`;
  const e = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'ana', senha: 'senha-da-ana-123' }) });
  const [nome, valor] = e.headers.get('set-cookie').split(';')[0].split('=');
  navegador ??= await chromium.launch({ executablePath: CHROME, headless: true });
  // Sem o service worker: a rota abaixo precisa ver a página (pedido que o worker atende o Playwright não intercepta).
  const ctx = await navegador.newContext({ viewport: { width: 1440, height: 900 }, locale: 'pt-BR', serviceWorkers: 'block' });
  t.after(() => ctx.close());
  await ctx.addCookies([{ name: nome, value: valor, url }]);
  const p = await ctx.newPage();
  const erros = [], posts = [];
  p.on('pageerror', (x) => erros.push(x.message));
  p.on('request', (r) => { if (r.method() === 'POST') posts.push({ url: new URL(r.url()).pathname, corpo: JSON.parse(r.postData() || '{}') }); });
  // A página guardada de antes do deploy: o HTML cita o trilho.js de outra versão; o conversa.js importa o de agora.
  if (velho) await p.route((u) => u.pathname === '/conversa', async (r) => {
    const resp = await r.fetch();
    await r.fulfill({ response: resp, body: (await resp.text()).replace(/\/trilho\.js\?v=[0-9a-f]+/, '/trilho.js?v=000000000000') });
  });
  return { p, url, erros, posts, envios };
}
const pronta = (p) => p.locator('#workspace:not(.carregando)').waitFor();

test('página velha (dois trilho.js): a lista de conversas fica na barra, embaixo da Revy, e a abertura não quebra', sem, async (t) => {
  const r = await abrir(t, { velho: true });
  await r.p.goto(r.url + '/conversa?agente=desenvolvedor');
  await pronta(r.p);
  await r.p.goto(r.url + '/conversa?agente=revy');
  await pronta(r.p);
  // As duas leituras da barra (uma por trilho.js) já voltaram; o "Carregando" já saiu.
  await r.p.waitForFunction(() => document.querySelectorAll('#sb-lista > .sb-ag').length === 2 && !document.querySelector('#sb-lista .sb-ag:not([data-id])'));
  await r.p.waitForTimeout(300);
  assert.equal(await r.p.evaluate(() => performance.getEntriesByType('resource').filter((e) => /\/trilho\.js\?/.test(e.name)).length), 2, 'a página carregou os dois trilho.js');
  assert.deepEqual(r.erros, []);
  assert.equal(await r.p.locator('#sb-lista .sb-ag[data-id="revy"] #cv-hist #historico').count(), 1, 'a lista mora embaixo da Revy');
  assert.deepEqual(await r.p.locator('#historico .hist-titulo').allTextContents(), ['Conversa da Revy', 'Outra da Revy']);
  // E dá para conversar: a mensagem vai para a conversa da tela e volta respondida.
  await r.p.locator(`#historico li[data-id="${ID(2)}"] .hist-abrir`).click();
  await r.p.locator('.cv-msg.assistant', { hasText: 're: antiga' }).waitFor();
  await r.p.fill('#pedido', 'oi depois do deploy');
  await r.p.press('#pedido', 'Enter');
  await r.p.locator('.cv-msg.assistant', { hasText: 'feito' }).last().waitFor();
  const envio = r.posts.find((x) => x.url === '/api/agente/mensagem');
  assert.equal(envio?.corpo.texto, 'oi depois do deploy');
  assert.equal(envio.corpo.conversa, ID(2));
  assert.equal(await r.p.evaluate(() => document.querySelector('#historico .hist-abrir[aria-current="true"]')?.closest('li').dataset.id), ID(2));
  assert.deepEqual(r.erros, []);
});

test('a lista de conversas quebrando no envio não perde a mensagem: ela vai, aparece e volta respondida', sem, async (t) => {
  const r = await abrir(t);
  await r.p.goto(r.url + '/conversa');
  await pronta(r.p);
  await r.p.locator(`#historico li[data-id="${ID(2)}"] .hist-abrir`).click();
  await r.p.locator('.cv-msg.assistant', { hasText: 're: antiga' }).waitFor();
  await r.p.evaluate(() => { document.getElementById('historico').replaceChildren = () => { throw new Error('lista quebrada'); }; });
  await r.p.fill('#pedido', 'não pode sumir');
  await r.p.press('#pedido', 'Enter');
  await r.p.locator('.cv-msg.user', { hasText: 'não pode sumir' }).waitFor();
  await r.p.locator('.cv-msg.assistant', { hasText: 'feito' }).last().waitFor();
  const envio = r.posts.find((x) => x.url === '/api/agente/mensagem');
  assert.equal(envio?.corpo.texto, 'não pode sumir');
  // A conversa do envio é a da tela, não outra guardada; o servidor recebeu a mensagem.
  assert.equal(envio.corpo.conversa, ID(2));
  assert.equal(r.envios.length, 1);
  assert.equal(await r.p.locator('.cv-msg.assistant', { hasText: 're: antiga' }).count(), 1, 'a tela segue na conversa do envio');
});

test('abertura que quebrou no meio: Enter não manda para uma conversa que não está na tela; a mensagem fica no campo com o motivo', sem, async (t) => {
  const r = await abrir(t);
  // Uma resposta torta do andamento quebra a abertura depois de o agente já estar lido (o campo fica liberado).
  await r.p.route((u) => u.pathname === '/api/agente/andamento', (rota) => rota.fulfill({ status: 200, contentType: 'application/json', body: '{"andamento":null}' }));
  await r.p.goto(r.url + '/conversa');
  await pronta(r.p);
  await r.p.fill('#pedido', 'guarda isso');
  await r.p.press('#pedido', 'Enter');
  await r.p.locator('#chat-erro:not([hidden])').waitFor();
  assert.match(await r.p.locator('#chat-erro').innerText(), /não foi enviada/);
  assert.equal(await r.p.inputValue('#pedido'), 'guarda isso');
  assert.equal(r.posts.filter((x) => x.url === '/api/agente/mensagem' || x.url === '/api/conversas/salvar').length, 0, 'nada foi a conversa nenhuma');
});
