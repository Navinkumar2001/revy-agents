// Os sons do painel no navegador, com um agente inventado: enviar e resposta tocam uma vez; histórico, recarregar e a primeira
// leitura do sino não tocam; desligado, nada. O áudio é falso e conta as notas. Foto da linha "Sons": SONS_FOTOS=<pasta>.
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
import { registroEmMemoria } from '../../ops/aprovacao/aprovacao.mjs';

const CHROME = encontrarChrome();
const FOTOS = process.env.SONS_FOTOS;
const sem = { skip: !CHROME, timeout: 90_000 };
const T = Date.parse('2026-12-23T15:00:00Z');
const AGENTE = 'zq-som-3', ID = '00000000-0000-4000-8000-000000000033';

async function subir(t) {
  const raiz = await mkdtemp(join(tmpdir(), 'sons-layout-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos: {} }));
  await writeFile(join(raiz, 'config', 'agentes.json'), JSON.stringify({ agentes: { [AGENTE]: { nome: 'Sino', personagem: 'ideias', faz: 'Faz barulho', instrucoes: '', contas: [], criadoEm: '2026-12-01T00:00:00Z' } } }));
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true } }));
  definirSenha(raiz, 'ana', 'senha-da-ana-123');
  const soltar = [], envios = [];
  let segurar = false;
  const enviar = async (a) => { envios.push(a); if (segurar) await new Promise((ok) => soltar.push(ok)); return { mensagem: `Resposta ${envios.length}.`, custo: null, modelo: a.escolha?.modelo, uso: null }; };
  const claudeCode = { estado: async () => ({ estado: 'logado', dica: '' }), contas: async () => [], enviar, mensagemNoMeio: () => ({ entregue: false }), naFrente: () => ({ entregue: false }), escrita: () => false, navegador: () => 'nenhum', listarNavegadores: async () => [], andamento: () => [], cancelar: () => true, falhas: () => [] };
  const agente = { estado: () => ({ dono: 'ana', disponivel: true }), andamento: () => [], falhas: () => [], cancelar: () => true, mensagemNoMeio: () => ({ entregue: false }), enviar };
  const historia = [{ role: 'user', texto: 'Oi' }, { role: 'assistant', texto: 'RESPOSTA ANTIGA' }];
  const conversas = { ocultar: async () => ({ ocultas: 0 }), donaDe: async () => 'ana', daPessoa: async (id) => (id === ID ? { id, agente: AGENTE } : null), registrar: async () => ({}), salvar: async (q, c) => ({ id: c.id, quando: new Date(T).toISOString() }),
    listar: async (q, o = {}) => (o.agente === AGENTE ? [{ id: ID, titulo: 'Barulho', agente: AGENTE, mensagens: historia, quando: new Date(T).toISOString() }] : []) };
  const s = criarServidor({ raiz, senha: 'x', agora: () => T, env: { OPENCODE_API_KEY: 'k' }, agente, claudeCode, conversas, aprovacoes: registroEmMemoria(), sincronizar: () => ({ status: 'ok' }), pausaSync: 0, uso: { listar: async () => [] }, push: { avisar: async () => ({}), chavePublica: () => 'k' } });
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
  t.after(() => new Promise((ok) => { s.closeAllConnections?.(); s.close(ok); }));
  return { url: `http://127.0.0.1:${s.address().port}`, envios, soltar, travar: (v) => { segurar = v; } };
}

// Áudio de mentira: cada nota que só um dos três sons tem conta um toque (523 enviar, 988 resposta, 1319 aviso).
function audioFalso() {
  window.__sons = { enviar: 0, resposta: 0, aviso: 0 };
  const nada = () => ({ connect: (d) => d, gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} } });
  window.AudioContext = class {
    state = 'running'; currentTime = 0; destination = {};
    resume() { return Promise.resolve(); }
    createGain() { return nada(); }
    createOscillator() {
      const frequency = { value: 0 };
      return { frequency, connect: (d) => d, stop() {}, start() { const nome = { 523: 'enviar', 988: 'resposta', 1319: 'aviso' }[frequency.value]; if (nome) window.__sons[nome]++; } };
    }
  };
}

let navegador;
test.after(async () => { await navegador?.close(); });
async function abrir(t) {
  const srv = await subir(t);
  const e = await fetch(srv.url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'ana', senha: 'senha-da-ana-123' }) });
  const [nome, valor] = e.headers.get('set-cookie').split(';')[0].split('=');
  navegador ??= await chromium.launch({ executablePath: CHROME, headless: true });
  const ctx = await navegador.newContext({ viewport: { width: 1280, height: 860 }, locale: 'pt-BR', reducedMotion: 'reduce', colorScheme: 'light', serviceWorkers: 'block' });
  t.after(() => ctx.close());
  await ctx.addCookies([{ name: nome, value: valor, url: srv.url }]);
  await ctx.addInitScript(audioFalso);
  // O sino lê daqui: o teste põe o que "chega".
  const sino = { avisos: [], pedidos: [] };
  await ctx.route('**/api/avisos', (rota) => rota.fulfill({ contentType: 'application/json', body: JSON.stringify({ avisos: sino.avisos, novos: sino.avisos.length }) }));
  await ctx.route('**/api/aprovacoes/pendentes', (rota) => rota.fulfill({ contentType: 'application/json', body: JSON.stringify({ aprovacoes: sino.pedidos }) }));
  const erros = [];
  const pagina = async (caminho) => {
    const p = await ctx.newPage();
    p.on('pageerror', (x) => erros.push(x.message));
    p.on('console', (m) => { if (m.type() === 'error' && /audio|som|sons/i.test(m.text())) erros.push(m.text()); });
    await p.goto(srv.url + caminho);
    return p;
  };
  return { ...srv, sino, erros, pagina };
}
const CONVERSA = `/conversa?agente=${AGENTE}&abrir=${ID}`;
const pronta = async (p) => { await p.locator('#workspace:not(.carregando)').waitFor(); await p.getByText('RESPOSTA ANTIGA').waitFor(); };
const sons = (p) => p.evaluate(() => window.__sons);
const gesto = (p) => p.locator('#pedido').click();
const mandar = async (p, texto) => { await p.locator('#pedido').fill(texto); await p.locator('#enviar').click(); };
const reler = async (p) => { await p.evaluate(() => document.dispatchEvent(new Event('painel-sino'))); await p.waitForTimeout(900); };
const aviso = (id) => ({ id, tipo: 'rotina', titulo: `Coleta ${id}`, texto: 'pronta', quando: new Date(T).toISOString() });

test('abrir e recarregar o histórico não toca; enviar toca uma vez e a resposta uma vez', sem, async (t) => {
  const r = await abrir(t);
  const p = await r.pagina(CONVERSA);
  await pronta(p); await gesto(p); await p.waitForTimeout(300);
  assert.deepEqual(await sons(p), { enviar: 0, resposta: 0, aviso: 0 });
  await mandar(p, 'um');
  await p.getByText('Resposta 1.').waitFor(); await p.waitForTimeout(500);
  assert.deepEqual(await sons(p), { enviar: 1, resposta: 1, aviso: 0 });
  await p.reload(); await p.locator('#workspace:not(.carregando)').waitFor(); await gesto(p); await p.waitForTimeout(500);
  assert.deepEqual(await sons(p), { enviar: 0, resposta: 0, aviso: 0 });
  assert.deepEqual(r.erros, []);
});

test('mensagem que entra na fila toca uma vez só, e não de novo quando sai dela', sem, async (t) => {
  const r = await abrir(t);
  const p = await r.pagina(CONVERSA);
  await pronta(p);
  r.travar(true);
  await mandar(p, 'um');
  for (let i = 0; i < 80 && !r.soltar.length; i++) await p.waitForTimeout(50);
  await mandar(p, 'dois');
  await p.waitForTimeout(300);
  assert.equal((await sons(p)).enviar, 2);
  r.travar(false); r.soltar.splice(0).forEach((ok) => ok());
  for (let i = 0; i < 100 && r.envios.length < 2; i++) await p.waitForTimeout(100);
  await p.getByText('Resposta 2.').waitFor(); await p.waitForTimeout(500);
  assert.equal((await sons(p)).enviar, 2);
  assert.ok((await sons(p)).resposta >= 1);
  assert.deepEqual(r.erros, []);
});

test('aviso: a primeira leitura não toca; o que chega depois toca um som, mesmo com vários e com duas abas', sem, async (t) => {
  const r = await abrir(t);
  r.sino.avisos = [aviso('a1')];
  const p = await r.pagina(CONVERSA), outra = await r.pagina(CONVERSA);
  await pronta(p); await pronta(outra); await gesto(outra); await gesto(p); await p.waitForTimeout(600);
  assert.equal((await sons(p)).aviso + (await sons(outra)).aviso, 0);
  r.sino.avisos = [aviso('a3'), aviso('a2'), aviso('a1')];
  r.sino.pedidos = [{ id: 'p1', titulo: 'Mandar e-mail', caminho: 'telegram', criado: T, expira: Date.now() + 600_000, linhas: [] }];
  await Promise.all([reler(p), reler(outra)]);
  assert.equal((await sons(p)).aviso + (await sons(outra)).aviso, 1);
  await reler(p);
  assert.equal((await sons(p)).aviso + (await sons(outra)).aviso, 1);
  assert.deepEqual(r.erros, []);
});

test('aviso: a segunda aba enxerga tarde o que a primeira gravou, e mesmo assim toca um som só', sem, async (t) => {
  const r = await abrir(t);
  r.sino.avisos = [aviso('a1')];
  const p = await r.pagina(CONVERSA), outra = await r.pagina(CONVERSA);
  await pronta(p); await pronta(outra); await gesto(outra); await gesto(p); await p.waitForTimeout(600);
  // O navegador leva a gravação de uma aba à outra em instantes, não na hora: aqui a leitura das duas atrasa 100 ms.
  for (const aba of [p, outra]) await aba.evaluate(() => {
    const ler = Storage.prototype.getItem, vistos = new Map();
    Storage.prototype.getItem = function (k) {
      const agora = ler.call(this, k), v = vistos.get(k) ?? { mostra: agora, novo: agora, desde: 0 };
      if (agora !== v.novo) { v.novo = agora; v.desde = performance.now(); }
      vistos.set(k, v); return v.mostra;
    };
    localStorage.getItem('revy-sons-vistos'); // o que esta aba já via antes do aviso
    setInterval(() => { for (const [k, v] of vistos) { const a = ler.call(localStorage, k); if (a !== v.novo) { v.novo = a; v.desde = performance.now(); } if (v.mostra !== v.novo && performance.now() - v.desde >= 100) v.mostra = v.novo; } }, 5);
  });
  r.sino.avisos = [aviso('a2'), aviso('a1')];
  await Promise.all([reler(p), reler(outra)]); await p.waitForTimeout(500);
  assert.equal((await sons(p)).aviso + (await sons(outra)).aviso, 1);
  assert.deepEqual(r.erros, []);
});

test('Meu perfil: "Sons" vem ligado; desligado, nada toca; ligar toca o exemplo', sem, async (t) => {
  const r = await abrir(t);
  const perfil = await r.pagina('/perfil');
  const chave = perfil.locator('#sons-troca');
  await perfil.locator('main.perfil:not([aria-busy="true"])').waitFor();
  assert.equal(await chave.getAttribute('aria-checked'), 'true');
  if (FOTOS) { mkdirSync(FOTOS, { recursive: true }); await perfil.screenshot({ path: join(FOTOS, 'perfil-sons-1280.png') }); }
  await chave.click();
  assert.equal(await chave.getAttribute('aria-checked'), 'false');
  const p = await r.pagina(CONVERSA);
  await pronta(p); await mandar(p, 'um');
  await p.getByText('Resposta 1.').waitFor(); await p.waitForTimeout(500);
  assert.deepEqual(await sons(p), { enviar: 0, resposta: 0, aviso: 0 });
  await perfil.bringToFront(); await chave.click(); await perfil.waitForTimeout(300);
  assert.deepEqual(await sons(perfil), { enviar: 0, resposta: 1, aviso: 0 });
  assert.deepEqual(r.erros, []);
});
