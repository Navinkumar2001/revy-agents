// Tela Conexões no servidor de verdade: uma linha por conta, os rostos de quem usa, o painel de contas ao clicar e "Conectar nova".
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { encontrarChrome } from '../../ops/arquivos/arquivos.mjs';
import { arquivoAgentes, arquivoPessoas, arquivoIntegracoes, pastaConexoes } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';
import { criarServidor } from './server.mjs';

const CHROME = encontrarChrome();
const resp = o => ({ ok: true, status: 200, headers: new Headers({ 'content-type': 'application/json' }), text: async () => JSON.stringify(o) });

async function subir(t, { dono = true, largura = 1280, altura = 900, linear = false } = {}) {
  const raiz = await mkdtemp(join(tmpdir(), 'conexoes-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos: { pessoas: true } }));
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true } }));
  await writeFile(arquivoIntegracoes(raiz), JSON.stringify({ composio: { ativa: true, modo: 'leitura', url: '${COMPOSIO_MCP_URL}', headers: { Authorization: 'Bearer ${COMPOSIO_MCP_TOKEN}' }, toolkits: { gmail: ['GMAIL_FETCH_EMAILS'] } }, ...(linear && { linear: { login: 'oauth', nome: 'Linear', url: 'https://mcp.linear.app/mcp', tools: ['ler'] } }) }));
  if (linear) { await mkdir(pastaConexoes(raiz), { recursive: true }); await writeFile(join(pastaConexoes(raiz), 'linear.json'), '{}'); }
  await writeFile(arquivoAgentes(raiz), JSON.stringify({ agentes: { financas: { nome: 'Finanças', personagem: 'financas', faz: 'Cuida do dinheiro.', instrucoes: '', modelo: 'claude', contas: ['gmail_a'], criadoEm: '2026-12-01T00:00:00.000Z' } } }));
  definirSenha(raiz, 'ana', 'senha-da-ana-123');
  const rede = async (u, o) => {
    const m = JSON.parse(o.body);
    if (m.method !== 'tools/call') return resp({ jsonrpc: '2.0', id: m.id, result: {} });
    const r = m.params.arguments.toolkits[0].action === 'list'
      ? { data: { results: { gmail: { status: 'active', accounts: [{ id: 'gmail_a', alias: 'pessoal', status: 'active', user_info: { email: 'a@x.com' } }] } } } } : { data: {} };
    return resp({ jsonrpc: '2.0', id: m.id, result: { content: [{ type: 'text', text: JSON.stringify(r) }] } });
  };
  const s = criarServidor({ raiz, senha: 'x', agora: () => Date.now(), sincronizar: () => ({ status: 'ok' }), pausaSync: 0, buscarContas: rede, buscarFontes: rede, buscarMarcas: async () => ({ ok: false, headers: new Headers() }), env: { COMPOSIO_MCP_URL: 'http://fake', COMPOSIO_MCP_TOKEN: 't' } });
  await new Promise(r => s.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${s.address().port}`;
  const entrada = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'ana', senha: 'senha-da-ana-123' }) });
  const cookie = entrada.headers.get('set-cookie').split(';')[0], [nome, valor] = cookie.split('=');
  const csrf = (await (await fetch(url + '/api/agente', { headers: { cookie } })).json()).csrf;
  await fetch(url + '/api/composio/atualizar', { method: 'POST', headers: { cookie, 'content-type': 'application/json', 'x-painel-csrf': csrf }, body: '{}' });
  if (!dono) await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: {} })); // rebaixada depois de entrar
  const navegador = await chromium.launch({ executablePath: CHROME, headless: true }); t.after(async () => { await navegador.close(); s.closeAllConnections(); await new Promise(r => s.close(r)); });
  const ctx = await navegador.newContext({ viewport: { width: largura, height: altura }, reducedMotion: 'reduce' });
  await ctx.addCookies([{ name: nome, value: valor, url }]);
  const p = await ctx.newPage(); p.erros = [];
  // As consultas /api/* do trilho e da página dão 403/503 para quem não é dono: esperado. Arquivo estático falho ou erro de script conta.
  p.on('response', r => r.status() >= 400 && !new URL(r.url()).pathname.startsWith('/api/') && p.erros.push(r.status() + ' ' + r.url()));
  p.on('pageerror', e => p.erros.push(e.message)); p.on('console', m => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && p.erros.push(m.text()));
  await p.goto(url + '/conexoes');
  return p;
}

test('dono: "Gmail · pessoal" com 2 rostos (Revy e Finanças); o clique abre o painel de contas', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t);
  assert.equal(await p.locator('h1').textContent(), 'Conexões');
  const linha = p.locator('.conexoes-lista .linha', { hasText: 'Gmail · pessoal' });
  await linha.waitFor();
  assert.equal(await linha.locator('.usam .ag-av').count(), 2);
  assert.equal(await linha.locator('.usam').getAttribute('title'), 'Usada por Revy, Finanças');
  assert.equal(await p.locator('.contas-app').count(), 0);
  await linha.focus(); await p.keyboard.press('Enter');
  await p.locator('.contas-app').waitFor();
  assert.equal(await linha.getAttribute('aria-expanded'), 'true');
  assert.ok(await p.locator('.contas-app', { hasText: 'pessoal' }).isVisible());
});

test('app conectado sem lista de contas aparece como linha do app', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, { linear: true });
  const l = p.locator('.conexoes-lista .linha', { hasText: 'Linear' });
  await l.waitFor();
  assert.equal(await l.locator('.tag').textContent(), 'conectado');
  assert.equal(await l.locator('.brand-chip').count(), 1);
  assert.equal(await p.locator('.conexoes-vazio').count(), 0);
});

test('desktop: "Conectar nova" à direita da lista', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t);
  await p.locator('.conexoes-lista .linha').first().waitFor();
  assert.equal(await p.locator('h2#t-nova').textContent(), 'Conectar nova');
  const { lista, lado } = await p.evaluate(() => ({ lista: document.querySelector('.conexoes-lista').getBoundingClientRect(), lado: document.querySelector('aside').getBoundingClientRect() }));
  assert.ok(lado.left >= lista.right, `aside (${lado.left}) à direita da lista (${lista.right})`);
});

test('celular 390x844: "Conectar nova" abaixo da lista', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, { largura: 390, altura: 844 });
  await p.locator('.conexoes-lista .linha').first().waitFor();
  const { fundo, topo } = await p.evaluate(() => ({ fundo: document.querySelector('.conexoes-lista').getBoundingClientRect().bottom, topo: document.querySelector('aside').getBoundingClientRect().top }));
  assert.ok(topo > fundo, `aside (${topo}) abaixo da lista (${fundo})`);
});

test('colaborador: sem o item Conexões no trilho, estado vazio honesto e nenhum erro de script', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, { dono: false });
  await p.locator('.conexoes-vazio').waitFor();
  assert.equal(await p.locator('h1').textContent(), 'Conexões');
  assert.equal(await p.locator('#trilho a[href="/conexoes"]').count(), 0);
  assert.deepEqual(p.erros, []);
});
