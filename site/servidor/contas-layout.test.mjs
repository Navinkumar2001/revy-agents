// Ficha de uma fonte da Composio: a seção Contas aparece no painel, no desktop e no celular. A Composio é um dublê.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { criarServidor } from './server.mjs';
import { arquivoPessoas, arquivoIntegracoes } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';
import { encontrarChrome } from '../../ops/arquivos/arquivos.mjs';

const CHROME = encontrarChrome();
// Um Chrome por arquivo e um contexto por teste: abrir o Chrome a cada teste era boa parte do tempo da checagem.
let navegador;
test.after(async () => { await navegador?.close(); });
const AGORA = Date.parse('2026-11-11T15:00:00Z');
const resp = o => ({ ok: true, status: 200, headers: new Headers({ 'content-type': 'application/json' }), text: async () => JSON.stringify(o) });

async function subir(t, { ligado = true } = {}) {
  const raiz = await mkdtemp(join(tmpdir(), 'contas-layout-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
  if (ligado) await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos: { pessoas: true } }));
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ gustavo: { dono: true }, ana: { dono: true }, bia: {} }));
  await writeFile(arquivoIntegracoes(raiz), JSON.stringify({ composio: { ativa: true, modo: 'leitura', url: '${COMPOSIO_MCP_URL}', headers: { Authorization: 'Bearer ${COMPOSIO_MCP_TOKEN}' }, toolkits: { gmail: ['GMAIL_FETCH_EMAILS'] } } }));
  definirSenha(raiz, 'gustavo', 'senha-do-gustavo-123'); definirSenha(raiz, 'ana', 'senha-da-ana-123');
  const vivas = [{ id: 'gmail_empresa', alias: 'Contato' }, { id: 'gmail_antiga' }];
  const rede = async (u, o) => {
    const m = JSON.parse(o.body);
    if (m.method !== 'tools/call') return resp({ jsonrpc: '2.0', id: m.id, result: {} });
    const a = m.params.arguments, acao = a.toolkits[0].action;
    if (acao === 'list') {
      const r = { data: { results: { gmail: { status: 'active', accounts: vivas.map(v => ({ ...v, status: 'active', user_info: { email: `${v.id}@x.com` } })) } } } };
      return resp({ jsonrpc: '2.0', id: m.id, result: { content: [{ type: 'text', text: JSON.stringify(r) }] } });
    }
    const r = acao === 'add' ? { data: { results: { gmail: { redirect_url: 'https://accounts.google.com/login' } } } } : { data: {} };
    return resp({ jsonrpc: '2.0', id: m.id, result: { content: [{ type: 'text', text: JSON.stringify(r) }] } });
  };
  const s = criarServidor({ raiz, senha: 'x', agora: () => AGORA, sincronizar: () => ({ status: 'ok' }), pausaSync: 0, buscarContas: rede, buscarFontes: rede, buscarMarcas: async () => ({ ok: false, headers: new Headers() }), env: { COMPOSIO_MCP_URL: 'http://fake', COMPOSIO_MCP_TOKEN: 't' } });
  await new Promise(r => s.listen(0, '127.0.0.1', r)); t.after(() => { s.closeAllConnections(); return new Promise((r) => s.close(r)); });
  const url = `http://127.0.0.1:${s.address().port}`;
  const entrar = async (usuario, senha) => {
    const r = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario, senha }) });
    const cookie = r.headers.get('set-cookie').split(';')[0];
    const csrf = (await (await fetch(url + '/api/agente', { headers: { cookie } })).json()).csrf;
    return { cookie, csrf, post: (rota, corpo = {}) => fetch(url + rota, { method: 'POST', headers: { cookie, 'content-type': 'application/json', 'x-painel-csrf': csrf }, body: JSON.stringify(corpo) }), get: rota => fetch(url + rota, { headers: { cookie } }) };
  };
  return { raiz, url, entrar };
}

// Entra como a dona, atualiza a lista de contas (as duas nascem da empresa) e abre a ficha do Email/Gmail.
async function abrir(t, { largura, ligado = true } = {}) {
  const { url, entrar } = await subir(t, { ligado });
  if (ligado) assert.equal((await (await entrar('gustavo', 'senha-do-gustavo-123')).post('/api/composio/atualizar')).status, 200);
  navegador ??= await chromium.launch({ executablePath: CHROME, headless: true });
  const contexto = await navegador.newContext({ viewport: { width: largura, height: largura === 390 ? 844 : 900 }, reducedMotion: 'reduce' });
  t.after(() => contexto.close());
  const page = await contexto.newPage();
  await page.goto(url + '/entrar');
  await page.fill('#usuario', 'gustavo');
  await page.fill('#senha', 'senha-do-gustavo-123');
  await Promise.all([page.waitForURL(url + '/'), page.click('button[type=submit]')]);
  await page.goto(url + '/mapa');   // / abre a Equipe; o Mapa mora em /mapa
  await page.waitForSelector('#nos-do-mapa [data-k="fonte:email"]', { state: 'attached' });
  await page.evaluate(() => document.querySelector('#nos-do-mapa [data-k="fonte:email"]').click());
  await page.waitForSelector('.ficha.on');
  return page;
}

for (const largura of [1440, 390]) test(`contas do Gmail na ficha da fonte a ${largura} px`, { skip: !CHROME }, async (t) => {
  const page = await abrir(t, { largura });
  await page.waitForSelector('.contas-lista li');
  assert.deepEqual(await page.$$eval('.contas-lista li', (ls) => ls.map((l) => l.textContent.includes('Da equipe'))), [true, true]);
  assert.equal(await page.locator('.contas-n').textContent(), '2');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'sem rolagem horizontal');
});

test('desligado: a ficha da fonte não tem seção Contas', { skip: !CHROME }, async (t) => {
  const page = await abrir(t, { largura: 1440, ligado: false });
  assert.equal(await page.locator('.contas-app').count(), 0);
});
