import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { arquivoConexao, arquivoIntegracoes, arquivoPessoas, relativo, pastaConexoes } from '../../ops/comum/caminhos.mjs';
import { CATALOGO as CATALOGO_COMPOSIO } from '../../ops/conexoes/composio.mjs';

const agora = Date.parse('2026-10-18T10:00:00Z');
const saude = async () => ({ json: async () => ({ ready: true, failing: [] }) });
const j = (corpo, status = 200, cab = {}) => ({ ok: status < 300, status, headers: new Headers(cab), json: async () => corpo, text: async () => typeof corpo === 'string' ? corpo : JSON.stringify(corpo), arrayBuffer: async () => Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>') });
const REGISTRO = { servers: [
  { server: { name: 'io.github.x/linear', remotes: [{ type: 'streamable-http', url: 'https://linear.app/mcp' }] } },
  { server: { name: 'app.linear/linear', remotes: [{ type: 'streamable-http', url: 'https://mcp.linear.app/mcp' }] } },
] };
const TOOLS = [{ name: 'list_issues', title: 'Listar tarefas', annotations: { readOnlyHint: true } }, { name: 'get_issue', annotations: { readOnlyHint: true } }, { name: 'save_issue', annotations: { readOnlyHint: false } }];
const rede = async (url, o = {}) => {
  if (url.startsWith('https://registry.modelcontextprotocol.io/')) return j(url.includes('search=nada') ? { servers: [] } : REGISTRO);
  if (url === 'https://linear.app/favicon.ico') return { ...j(''), headers: new Headers({ 'content-type': 'image/x-icon' }) };
  if (url === 'https://mcp.linear.app/mcp') {
    if (!o.headers.authorization) return j({}, 401, { 'www-authenticate': 'Bearer resource_metadata="https://mcp.linear.app/.well-known/oauth-protected-resource"' });
    const m = JSON.parse(o.body);
    return { ok: true, status: 200, headers: new Headers(), text: async () => m.id ? JSON.stringify({ jsonrpc: '2.0', id: m.id, result: m.method === 'tools/list' ? { tools: TOOLS } : {} }) : '' };
  }
  if (url.endsWith('/oauth-protected-resource')) return j({ resource: 'https://mcp.linear.app/mcp', authorization_servers: ['https://auth.linear.app'] });
  if (url.endsWith('/oauth-authorization-server')) return j({ authorization_endpoint: 'https://auth.linear.app/authorize', token_endpoint: 'https://auth.linear.app/token', registration_endpoint: 'https://auth.linear.app/register' });
  if (url.endsWith('/register')) return j({ client_id: 'c1' }, 201);
  if (url.endsWith('/token')) return j({ access_token: 'SEGREDO_A', refresh_token: 'SEGREDO_R', expires_in: 3600 });
  return j('', 404);
};

test('fontes: dono, CSRF, busca oficial, login OAuth, resumo e confirmação', async t => {
  const raiz = await mkdtemp(join(tmpdir(), 'fontes-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 })); await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true });
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true } })); await writeFile(arquivoIntegracoes(raiz), '{}'); await writeFile(join(raiz, '.env'), '');
  const { criarServidor } = await import('./server.mjs');
  const s = criarServidor({ raiz, senha: 'segredo', agora: () => agora, buscar: saude, buscarFontes: rede });
  await new Promise(r => s.listen(0, '127.0.0.1', r)); t.after(() => new Promise(r => s.close(r)));
  const url = `http://127.0.0.1:${s.address().port}`;
  const login = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'dono', senha: 'segredo' }) });
  const h = { cookie: login.headers.get('set-cookie').split(';')[0] };
  const { csrf } = await (await fetch(url + '/api/agente', { headers: h })).json();
  const post = (rota, corpo, cab = { 'x-painel-csrf': csrf }) => fetch(url + rota, { method: 'POST', headers: { ...h, 'content-type': 'application/json', ...cab }, body: JSON.stringify(corpo) });

  for (const rota of ['buscar', 'entrar', 'token', 'ferramentas', 'confirmar', 'descartar']) {
    assert.equal((await post('/api/fontes/' + rota, { nome: 'linear' }, {})).status, 403, rota);
    assert.equal((await fetch(url + '/api/fontes/' + rota, { method: 'POST', headers: { 'content-type': 'application/json', 'x-painel-csrf': csrf }, body: '{}' })).status, 401, rota);
  }
  assert.equal((await fetch(url + '/api/fontes/retorno?code=x&state=y', { redirect: 'manual' })).status, 401);

  const achou = await (await post('/api/fontes/buscar', { nome: 'Linear' })).json();
  assert.deepEqual([achou.achado, achou.tipo, achou.selo, achou.id, achou.marca], [true, 'mcp', 'oficial', 'linear', '/marcas/fontes/linear.ico']);
  const img = await fetch(url + achou.marca, { headers: h }); assert.equal(img.status, 200); assert.equal(img.headers.get('content-type'), 'image/x-icon');
  assert.equal((await fetch(url + achou.marca, { redirect: 'manual' })).status, 302);
  assert.deepEqual(await (await post('/api/fontes/buscar', { nome: 'nada' })).json(), { achado: false, mensagem: 'Ainda não dá para conectar este app pelo painel.' });
  assert.equal((await post('/api/fontes/buscar', { nome: 'x' })).status, 400);

  const e = await (await post('/api/fontes/entrar', { id: 'linear' })).json();
  const a = new URL(e.url); assert.equal(a.origin, 'https://auth.linear.app'); assert.equal(a.searchParams.get('redirect_uri'), url + '/api/fontes/retorno');
  assert.equal((await fetch(`${url}/api/fontes/retorno?code=C&state=errado`, { headers: h, redirect: 'manual' })).headers.get('location'), '/mapa?fonte_erro=1');
  const volta = await fetch(`${url}/api/fontes/retorno?code=C&state=${a.searchParams.get('state')}`, { headers: h, redirect: 'manual' });
  assert.equal(volta.headers.get('location'), '/mapa?fonte=linear');
  const infoConexao = await stat(arquivoConexao(raiz, 'linear'));
  assert.ok(infoConexao.isFile());
  if (process.platform !== 'win32') assert.equal(infoConexao.mode & 0o777, 0o600);

  const f = await (await post('/api/fontes/ferramentas', { id: 'linear' })).json();
  assert.equal(f.resumo, 'O agente vai poder: listar tarefas, get issue, save issue.'); assert.equal(f.ferramentas.length, 3);
  assert.deepEqual(f.ferramentas.map(x => x.titulo), ['Listar tarefas', 'Get issue', 'Save issue']); assert.equal(f.nome, 'Linear');
  await writeFile(arquivoConexao(raiz, 'outra'), '{}');
  for (const ruim of ['../x', 'A', 'x', 7]) assert.equal((await post('/api/fontes/descartar', { id: ruim })).status, 400, String(ruim));
  assert.equal((await stat(arquivoConexao(raiz, 'linear'))).isFile(), true);
  assert.deepEqual(await (await post('/api/fontes/descartar', { id: 'outra' })).json(), { id: 'outra' });
  await assert.rejects(stat(arquivoConexao(raiz, 'outra'))); assert.equal((await stat(arquivoConexao(raiz, 'linear'))).isFile(), true);
  assert.equal(await readFile(arquivoIntegracoes(raiz), 'utf8'), '{}');
  assert.ok(!JSON.stringify(f).includes('SEGREDO'));
  assert.deepEqual(await (await post('/api/fontes/confirmar', { id: 'linear' })).json(), { id: 'linear', liberadas: 3 });
  const manifesto = JSON.parse(await readFile(arquivoIntegracoes(raiz), 'utf8'));
  assert.deepEqual(manifesto.linear, { ativa: true, login: 'oauth', nome: 'Linear', url: 'https://mcp.linear.app/mcp', tools: ['acao_save_issue', 'get_issue', 'list_issues'] });
  const estado = await (await fetch(url + '/api/estado', { headers: h })).json(), c = estado.conexoes.find(x => x.id === 'linear');
  assert.deepEqual([c.nome, c.estado, c.marca], ['Linear', 'conectado', '/marcas/fontes/linear.ico']);
  assert.ok(!JSON.stringify(estado).includes('SEGREDO'));
});

test('fontes: sem MCP oficial, cai na Composio e devolve o endereço de login dela', async t => {
  const raiz = await mkdtemp(join(tmpdir(), 'fontes-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 })); await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true });
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true } })); await writeFile(join(raiz, '.env'), '');
  await writeFile(arquivoIntegracoes(raiz), JSON.stringify({ composio: { ativa: true, modo: 'leitura', url: '${COMPOSIO_MCP_URL}', headers: { Authorization: 'Bearer ${COMPOSIO_MCP_TOKEN}' }, tools: ['GMAIL_FETCH_EMAILS'] } }));
  const rede2 = async (url, o = {}) => {
    if (url.startsWith('https://registry.')) return j({ servers: [] });
    if (url.startsWith('https://logos.composio.dev/')) return { ...j(''), headers: new Headers({ 'content-type': 'image/svg+xml' }) };
    const m = JSON.parse(o.body), a = m.params?.arguments?.toolkits?.[0];
    const dados = a?.action === 'add' ? { results: { trello: { redirect_url: 'https://connect.composio.dev/l' } } } : { results: { trello: { status: 'not_connected' } } };
    return { ok: true, status: 200, headers: new Headers(), text: async () => JSON.stringify({ jsonrpc: '2.0', id: m.id, result: m.method === 'tools/call' ? { structuredContent: { data: dados } } : {} }) };
  };
  const { criarServidor } = await import('./server.mjs');
  const s = criarServidor({ raiz, senha: 'segredo', agora: () => agora, buscar: saude, buscarFontes: rede2, env: { COMPOSIO_MCP_URL: 'http://fake', COMPOSIO_MCP_TOKEN: 't' } });
  await new Promise(r => s.listen(0, '127.0.0.1', r)); t.after(() => new Promise(r => s.close(r)));
  const url = `http://127.0.0.1:${s.address().port}`;
  const login = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'dono', senha: 'segredo' }) });
  const h = { cookie: login.headers.get('set-cookie').split(';')[0] };
  const { csrf } = await (await fetch(url + '/api/agente', { headers: h })).json();
  const post = (rota, corpo) => fetch(url + rota, { method: 'POST', headers: { ...h, 'content-type': 'application/json', 'x-painel-csrf': csrf }, body: JSON.stringify(corpo) }).then(r => r.json());
  const c = await post('/api/fontes/buscar', { nome: 'Trello' });
  assert.deepEqual([c.achado, c.tipo, c.selo, c.id, c.marca], [true, 'composio', 'via Composio', 'trello', '/marcas/composio/trello.svg']);
  assert.deepEqual(await post('/api/fontes/entrar', { id: 'trello' }), { url: 'https://connect.composio.dev/l' });
});

test('fontes: registro fora do ar, a Composio em paralelo responde no lugar', async t => {
  const raiz = await mkdtemp(join(tmpdir(), 'fontes-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 })); await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true });
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true } })); await writeFile(join(raiz, '.env'), '');
  await writeFile(arquivoIntegracoes(raiz), JSON.stringify({ composio: { ativa: true, modo: 'leitura', url: '${COMPOSIO_MCP_URL}', headers: { Authorization: 'Bearer ${COMPOSIO_MCP_TOKEN}' }, tools: ['GMAIL_FETCH_EMAILS'] } }));
  const rede2 = async (url, o = {}) => {
    if (url.startsWith('https://registry.')) throw Object.assign(new Error('t'), { name: 'TimeoutError' });
    if (url.startsWith('https://logos.composio.dev/')) return { ...j(''), headers: new Headers({ 'content-type': 'image/svg+xml' }) };
    const m = JSON.parse(o.body), a = m.params?.arguments?.toolkits?.[0];
    const dados = a?.action === 'add' ? { results: { trello: { redirect_url: 'https://connect.composio.dev/l' } } } : { results: { trello: { status: 'not_connected' } } };
    return { ok: true, status: 200, headers: new Headers(), text: async () => JSON.stringify({ jsonrpc: '2.0', id: m.id, result: m.method === 'tools/call' ? { structuredContent: { data: dados } } : {} }) };
  };
  const { criarServidor } = await import('./server.mjs');
  const s = criarServidor({ raiz, senha: 'segredo', agora: () => agora, buscar: saude, buscarFontes: rede2, env: { COMPOSIO_MCP_URL: 'http://fake', COMPOSIO_MCP_TOKEN: 't' } });
  await new Promise(r => s.listen(0, '127.0.0.1', r)); t.after(() => new Promise(r => s.close(r)));
  const url = `http://127.0.0.1:${s.address().port}`;
  const login = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'dono', senha: 'segredo' }) });
  const h = { cookie: login.headers.get('set-cookie').split(';')[0] };
  const { csrf } = await (await fetch(url + '/api/agente', { headers: h })).json();
  const post = (rota, corpo) => fetch(url + rota, { method: 'POST', headers: { ...h, 'content-type': 'application/json', 'x-painel-csrf': csrf }, body: JSON.stringify(corpo) }).then(r => r.json());
  const c = await post('/api/fontes/buscar', { nome: 'Trello' });
  assert.deepEqual([c.achado, c.tipo, c.selo, c.id, c.marca], [true, 'composio', 'via Composio', 'trello', '/marcas/composio/trello.svg']);
  assert.deepEqual(await post('/api/fontes/entrar', { id: 'trello' }), { url: 'https://connect.composio.dev/l' });
});

// Busca com dois catálogos falsos: a Composio responde pelo endereço fake; o registro, pelo endereço do registro. Conta o que foi chamado.
async function subirBusca(t, { integracoes, env, chamadas, naComposio }) {
  const raiz = await mkdtemp(join(tmpdir(), 'fontes-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 })); await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true });
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true } })); await writeFile(join(raiz, '.env'), '');
  await writeFile(arquivoIntegracoes(raiz), JSON.stringify(integracoes));
  const rede3 = async (url, o = {}) => {
    if (url.startsWith('https://registry.')) { chamadas.push('registro'); return j(REGISTRO); }
    if (url.startsWith('https://logos.composio.dev/')) return { ...j(''), headers: new Headers({ 'content-type': 'image/svg+xml' }) };
    const m = JSON.parse(o.body), a = m.params?.arguments?.toolkits?.[0];
    if (m.method === 'tools/call') chamadas.push('composio');
    const dados = a?.action === 'list' && naComposio ? { results: { linear: { status: 'connected' } } } : { results: { linear: { error: 'não encontrado' } } };
    return { ok: true, status: 200, headers: new Headers(), text: async () => JSON.stringify({ jsonrpc: '2.0', id: m.id, result: m.method === 'tools/call' ? { structuredContent: { data: dados } } : {} }) };
  };
  const { criarServidor } = await import('./server.mjs');
  const s = criarServidor({ raiz, senha: 'segredo', agora: () => agora, buscar: saude, buscarFontes: rede3, env });
  await new Promise(r => s.listen(0, '127.0.0.1', r)); t.after(() => new Promise(r => s.close(r)));
  const url = `http://127.0.0.1:${s.address().port}`;
  const login = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'dono', senha: 'segredo' }) });
  const h = { cookie: login.headers.get('set-cookie').split(';')[0] };
  const { csrf } = await (await fetch(url + '/api/agente', { headers: h })).json();
  return (rota, corpo) => fetch(url + rota, { method: 'POST', headers: { ...h, 'content-type': 'application/json', 'x-painel-csrf': csrf }, body: JSON.stringify(corpo) }).then(r => r.json());
}
const COMPOSIO_LIGADA = { composio: { ativa: true, modo: 'leitura', url: '${COMPOSIO_MCP_URL}', headers: { Authorization: 'Bearer ${COMPOSIO_MCP_TOKEN}' }, tools: ['GMAIL_FETCH_EMAILS'] } };
const ENV_COMPOSIO = { COMPOSIO_MCP_URL: 'http://fake', COMPOSIO_MCP_TOKEN: 't' };

test('busca: app nos dois catálogos, vem o da Composio e o registro nem é consultado', async t => {
  const chamadas = [];
  const post = await subirBusca(t, { integracoes: COMPOSIO_LIGADA, env: ENV_COMPOSIO, chamadas, naComposio: true });
  const c = await post('/api/fontes/buscar', { nome: 'Linear' });
  assert.deepEqual([c.achado, c.tipo, c.selo, c.id], [true, 'composio', 'via Composio', 'linear']);
  assert.deepEqual(chamadas, ['composio']);
});

test('busca: fora da Composio, cai no registro oficial com login direto', async t => {
  const chamadas = [];
  const post = await subirBusca(t, { integracoes: COMPOSIO_LIGADA, env: ENV_COMPOSIO, chamadas, naComposio: false });
  const c = await post('/api/fontes/buscar', { nome: 'Linear' });
  assert.deepEqual([c.achado, c.tipo, c.selo, c.id], [true, 'mcp', 'oficial', 'linear']);
  assert.deepEqual(chamadas, ['composio', 'registro']);
});

test('busca: Composio não ligada, vai direto ao registro', async t => {
  const chamadas = [];
  const post = await subirBusca(t, { integracoes: {}, env: {}, chamadas, naComposio: true });
  const c = await post('/api/fontes/buscar', { nome: 'Linear' });
  assert.deepEqual([c.achado, c.tipo, c.selo, c.id], [true, 'mcp', 'oficial', 'linear']);
  assert.deepEqual(chamadas, ['registro']);
});

import { humanizarTool } from './fontes.mjs';
test('humanizarTool: título do app ou nome em frase', () => {
  assert.equal(humanizarTool({ name: 'notion-search' }), 'Notion search');
  assert.equal(humanizarTool({ name: 'a', annotations: { title: 'Buscar no Notion' } }), 'Buscar no Notion');
  assert.equal(humanizarTool({ name: 'search_notion', title: 'Ler' }), 'Ler');
  assert.equal(humanizarTool({ name: 'fetch__x-y' }), 'Fetch x y');
});

test('fontes/remover: só oauth, só o dono com CSRF, tira só essa entrada e os arquivos, revoga se der', async t => {
  const raiz = await mkdtemp(join(tmpdir(), 'rem-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, relativo.conexoes), { recursive: true }); await mkdir(join(raiz, 'estado/marcas/fontes'), { recursive: true });
  const oauth = u => ({ ativa: true, login: 'oauth', nome: 'X', url: u, tools: ['a'] });
  const outras = { composio: { ativa: true, modo: 'leitura', url: '${COMPOSIO_MCP_URL}', tools: ['GMAIL_FETCH_EMAILS'] }, linear: oauth('https://mcp.linear.app/mcp'), notion: oauth('https://mcp.notion.com/mcp') };
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true } })); await writeFile(arquivoIntegracoes(raiz), JSON.stringify(outras, null, 2) + '\n'); await writeFile(join(raiz, '.env'), '');
  await writeFile(arquivoConexao(raiz, 'linear'), JSON.stringify({ clientId: 'c1', refresh: 'R', revogacao: 'https://auth.linear.app/revoke' }));
  await writeFile(arquivoConexao(raiz, 'notion'), JSON.stringify({ clientId: 'c2', refresh: 'R2' }));
  await writeFile(join(raiz, 'estado/marcas/fontes/linear.ico'), 'x'); await writeFile(join(raiz, 'estado/marcas/fontes/notion.ico'), 'x');
  const chamadas = []; let revogaOk = true;
  const rede2 = async (u, o) => { chamadas.push([u, String(o.body)]); return revogaOk ? j({}) : Promise.reject(new Error('fora')); };
  const { criarServidor } = await import('./server.mjs');
  const s = criarServidor({ raiz, senha: 'segredo', agora: () => agora, buscar: saude, buscarFontes: rede2 });
  await new Promise(r => s.listen(0, '127.0.0.1', r)); t.after(() => new Promise(r => s.close(r)));
  const url = `http://127.0.0.1:${s.address().port}`;
  const post = (rota, corpo, cab) => fetch(url + rota, { method: 'POST', headers: { ...cab, 'content-type': 'application/json' }, body: JSON.stringify(corpo) });
  assert.equal((await post('/api/fontes/remover', { id: 'linear' }, {})).status, 401);
  const login = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'dono', senha: 'segredo' }) });
  const h = { cookie: login.headers.get('set-cookie').split(';')[0] };
  const { csrf } = await (await fetch(url + '/api/agente', { headers: h })).json();
  assert.equal((await post('/api/fontes/remover', { id: 'linear' }, h)).status, 403);
  const ok = { ...h, 'x-painel-csrf': csrf };
  for (const ruim of ['composio', 'nada', '../x', 'A', 7]) assert.equal((await post('/api/fontes/remover', { id: ruim }, ok)).status, 400, String(ruim));
  assert.equal(chamadas.length, 0);
  assert.deepEqual(await (await post('/api/fontes/remover', { id: 'linear' }, ok)).json(), { id: 'linear', revogado: true });
  assert.equal(chamadas.length, 1); assert.equal(chamadas[0][0], 'https://auth.linear.app/revoke'); assert.match(chamadas[0][1], /token=R&client_id=c1/);
  const { linear, ...resto } = outras;
  assert.equal(await readFile(arquivoIntegracoes(raiz), 'utf8'), JSON.stringify(resto, null, 2) + '\n');
  await assert.rejects(stat(arquivoConexao(raiz, 'linear'))); await assert.rejects(stat(join(raiz, 'estado/marcas/fontes/linear.ico')));
  await stat(arquivoConexao(raiz, 'notion')); await stat(join(raiz, 'estado/marcas/fontes/notion.ico'));
  // sem endpoint: remove sem revogar; endpoint que falha: ignora
  assert.deepEqual(await (await post('/api/fontes/remover', { id: 'notion' }, ok)).json(), { id: 'notion', revogado: false });
  assert.equal(chamadas.length, 1);
});

test('fontes/remover composio e integracao: lista, remove só o toolkit, recusa mantém, núcleo rejeitado, dono+CSRF', async t => {
  const raiz = await mkdtemp(join(tmpdir(), 'remc-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true });
  const integ = { composio: { ativa: true, modo: 'leitura', url: '${COMPOSIO_MCP_URL}', tools: ['GMAIL_FETCH_EMAILS'] }, plaud: { ativa: true, url: '${PLAUD_MCP_URL}', tools: ['a'] } };
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true } })); await writeFile(arquivoIntegracoes(raiz), JSON.stringify(integ, null, 2) + '\n'); await writeFile(join(raiz, '.env'), '');
  const chamadas = []; let recusa = false;
  const resp = o => ({ ok: true, status: 200, headers: new Headers({ 'content-type': 'application/json' }), text: async () => JSON.stringify(o), json: async () => o });
  const contasRede = async (u, o) => {
    const m = JSON.parse(o.body);
    if (m.method !== 'tools/call') return resp({ jsonrpc: '2.0', id: m.id, result: {} });
    const a = m.params.arguments; chamadas.push(a.toolkits);
    const r = a.toolkits[0].action === 'list'
      ? { data: { results: Object.fromEntries(a.toolkits.map(k => [k.name, { status: 'active', accounts: [{ id: 'ca_1', status: 'active' }, { id: 'ca_old', status: 'expired' }, { account_id: 'ca_2', status: 'active' }] }])) } }
      : { data: {} };
    return resp({ jsonrpc: '2.0', id: m.id, result: { isError: recusa && a.toolkits[0].action === 'remove', content: [{ type: 'text', text: JSON.stringify(r) }] } });
  };
  const { criarServidor } = await import('./server.mjs');
  const s = criarServidor({ raiz, senha: 'segredo', agora: () => agora, buscar: saude, buscarContas: contasRede, buscarFontes: contasRede, env: { COMPOSIO_MCP_URL: 'http://fake', COMPOSIO_MCP_TOKEN: 't' }, buscarMarcas: async () => ({ ok: true, headers: new Headers({ 'content-type': 'text/html' }), arrayBuffer: async () => Buffer.from('x') }) });
  await new Promise(r => s.listen(0, '127.0.0.1', r)); t.after(() => new Promise(r => s.close(r)));
  const url = `http://127.0.0.1:${s.address().port}`;
  const post = (rota, corpo, cab) => fetch(url + rota, { method: 'POST', headers: { ...cab, 'content-type': 'application/json' }, body: JSON.stringify(corpo) });
  assert.equal((await post('/api/fontes/remover', { id: 'gmail', tipo: 'composio' }, {})).status, 401);
  const login = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'dono', senha: 'segredo' }) });
  const h = { cookie: login.headers.get('set-cookie').split(';')[0] };
  const { csrf } = await (await fetch(url + '/api/agente', { headers: h })).json();
  assert.equal((await post('/api/fontes/remover', { id: 'gmail', tipo: 'composio' }, h)).status, 403);
  const ok = { ...h, 'x-painel-csrf': csrf };
  // sem estar listado (ou fora do catálogo): nada vai à Composio
  assert.equal((await post('/api/fontes/remover', { id: 'gmail', tipo: 'composio' }, ok)).status, 404);
  assert.equal((await post('/api/fontes/remover', { id: 'qualquer', tipo: 'composio' }, ok)).status, 404);
  assert.equal(chamadas.length, 0);
  const contasAchadas = async () => { chamadas.length = 0; return (await post('/api/composio/atualizar', {}, ok)).json(); };
  // contasRede responde "active" a qualquer toolkit do catálogo: serve para listar
  const antes = (await contasAchadas()).contas.map(c => c.toolkit);
  assert.ok(antes.includes('gmail') && antes.includes('googledrive'));
  chamadas.length = 0;
  recusa = true;
  const r1 = await post('/api/fontes/remover', { id: 'gmail', tipo: 'composio' }, ok);
  assert.equal(r1.status, 502);
  assert.ok((await (await post('/api/composio/atualizar', {}, ok)).json()).contas.some(c => c.toolkit === 'gmail'));
  const snap = async () => (await (await fetch(url + '/api/estado', { headers: h })).json());
  recusa = false; chamadas.length = 0;
  assert.deepEqual(await (await post('/api/fontes/remover', { id: 'gmail', tipo: 'composio' }, ok)).json(), { id: 'gmail', tipo: 'composio' });
  assert.deepEqual(chamadas, [[{ name: 'gmail', action: 'list' }], [{ name: 'gmail', action: 'remove', account_id: 'ca_1' }, { name: 'gmail', action: 'remove', account_id: 'ca_2' }]]);
  // saiu da lista em memória: nova remoção é 404
  assert.equal((await post('/api/fontes/remover', { id: 'gmail', tipo: 'composio' }, ok)).status, 404);
  // integracao: tira só a entrada, formato preservado; núcleo e tipos inválidos rejeitados
  for (const ruim of [{ id: 'brain', tipo: 'integracao' }, { id: 'whatsapp', tipo: 'integracao' }, { id: 'github', tipo: 'integracao' }, { id: 'modelo', tipo: 'integracao' }, { id: 'plaud', tipo: 'xis' }]) assert.equal((await post('/api/fontes/remover', ruim, ok)).status, 400, ruim.id);
  assert.deepEqual(await (await post('/api/fontes/remover', { id: 'plaud', tipo: 'integracao' }, ok)).json(), { id: 'plaud', tipo: 'integracao' });
  const { plaud, ...resto } = integ;
  assert.equal(await readFile(arquivoIntegracoes(raiz), 'utf8'), JSON.stringify(resto, null, 2) + '\n');
  assert.equal((await post('/api/fontes/remover', { id: 'composio', tipo: 'integracao' }, ok)).status, 200);
  assert.equal(await readFile(arquivoIntegracoes(raiz), 'utf8'), '{}\n');
});

test('fontes/navegador: fonte fixa do dono, token colado fica fora do git por perfil, troca e remoção', async t => {
  const raiz = await mkdtemp(join(tmpdir(), 'nav-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 })); await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true });
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: {}, gustavo: { dono: true } })); await writeFile(arquivoIntegracoes(raiz), '{}'); await writeFile(join(raiz, '.env'), '');
  const { criarServidor } = await import('./server.mjs');
  const religou = []; let falhar = false;
  const s = criarServidor({ raiz, senha: 'segredo', agora: () => agora, buscar: saude, buscarFontes: rede, env: {}, regenerarConfig: async () => { religou.push('config'); }, reiniciar: async (nomes) => { religou.push(nomes.join()); if (falhar) throw new Error('x'); } });
  await new Promise(r => s.listen(0, '127.0.0.1', r)); t.after(() => new Promise(r => s.close(r)));
  const url = `http://127.0.0.1:${s.address().port}`;
  const post = (rota, corpo, cab) => fetch(url + rota, { method: 'POST', headers: { ...cab, 'content-type': 'application/json' }, body: JSON.stringify(corpo) });
  assert.equal((await post('/api/fontes/navegador', { token: 'tok-abc12345' }, {})).status, 401);
  const login = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'dono', senha: 'segredo' }) });
  const h = { cookie: login.headers.get('set-cookie').split(';')[0] };
  const { csrf } = await (await fetch(url + '/api/agente', { headers: h })).json();
  const ok = { ...h, 'x-painel-csrf': csrf };
  const fonte = async () => (await (await fetch(url + '/api/estado', { headers: h })).json()).conexoes.find(c => c.id === 'navegador');
  const sem = await fonte();
  assert.deepEqual([sem.nome, sem.estado, sem.navegador, !!sem.removivel], ['Navegador', 'sem token', true, false]);
  assert.equal((await post('/api/fontes/navegador', { token: 'tok-abc12345' }, h)).status, 403);
  for (const ruim of ['', 'curto', 'com espaço aqui', 7]) assert.equal((await post('/api/fontes/navegador', { token: ruim }, ok)).status, 400, String(ruim));
  assert.deepEqual(religou, []);
  // Salvar gera a config e reinicia o gateway na hora: o agente já usa o navegador.
  assert.deepEqual(await (await post('/api/fontes/navegador', { token: ' tok-abc12345 ' }, ok)).json(), { id: 'navegador', reiniciar: false });
  assert.deepEqual(religou, ['config', 'gateway']);
  assert.deepEqual(JSON.parse(await readFile(arquivoConexao(raiz, 'navegador'), 'utf8')), { tokens: { gustavo: 'tok-abc12345' } });
  if (process.platform !== 'win32') assert.equal((await stat(arquivoConexao(raiz, 'navegador'))).mode & 0o777, 0o600);
  const com = await fonte();
  assert.deepEqual([com.estado, com.removivel, com.remocao], ['configurado', true, { tipo: 'navegador', id: 'navegador' }]);
  const estado = await (await fetch(url + '/api/estado', { headers: h })).text();
  assert.ok(!estado.includes('tok-abc12345'));
  // Reinício que falha: o token fica salvo e a tela diz que vale quando o agente reiniciar.
  falhar = true;
  assert.deepEqual(await (await post('/api/fontes/navegador', { token: 'tok-trocado-99' }, ok)).json(), { id: 'navegador', reiniciar: true });
  falhar = false;
  assert.deepEqual(JSON.parse(await readFile(arquivoConexao(raiz, 'navegador'), 'utf8')), { tokens: { gustavo: 'tok-trocado-99' } });
  // O nome é reservado: fonte OAuth não pode ocupar o arquivo do navegador.
  assert.equal((await post('/api/fontes/descartar', { id: 'navegador' }, ok)).status, 400);
  assert.equal((await post('/api/fontes/remover', { id: 'navegador' }, ok)).status, 400);
  assert.deepEqual(await (await post('/api/fontes/remover', { id: 'navegador', tipo: 'navegador' }, ok)).json(), { id: 'navegador', tipo: 'navegador', reiniciar: false });
  await assert.rejects(stat(arquivoConexao(raiz, 'navegador')));
  assert.equal((await fonte()).estado, 'sem token');
  assert.equal((await post('/api/fontes/remover', { id: 'navegador', tipo: 'navegador' }, ok)).status, 404);
});

test('fontes/navegador: token só no .env aparece como configurado, sem remoção pelo painel; sem dono, não há fonte', async t => {
  const { snapshot } = await import('./estado.mjs');
  const raiz = await mkdtemp(join(tmpdir(), 'nav-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 })); await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true });
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ gustavo: { dono: true } }));
  const f = (await snapshot({ raiz, agora, buscar: saude, ambiente: { PLAYWRIGHT_MCP_EXTENSION_TOKEN: 'do-env-123' } })).conexoes.find(c => c.id === 'navegador');
  assert.deepEqual([f.estado, !!f.removivel], ['configurado', false]); assert.match(f.nota, /instalação/); assert.doesNotMatch(f.nota, /token|\.env/);
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ gustavo: {} }));
  assert.equal((await snapshot({ raiz, agora, buscar: saude, ambiente: {} })).conexoes.find(c => c.id === 'navegador'), undefined);
});

test('fontes/navegador: diz quando o token foi salvo e se o gateway já subiu com ele', async t => {
  const raiz = await mkdtemp(join(tmpdir(), 'nav-')), oc = await mkdtemp(join(tmpdir(), 'oc-'));
  t.after(() => Promise.all([rm(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }), rm(oc, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 })]));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, relativo.conexoes), { recursive: true });
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ gustavo: { dono: true } })); await writeFile(arquivoIntegracoes(raiz), '{}');
  const { snapshot } = await import('./estado.mjs');
  const { utimes } = await import('node:fs/promises');
  const fonte = async () => (await snapshot({ raiz, agora, buscar: saude, ambiente: {}, estadoOpenClaw: oc })).conexoes.find(c => c.id === 'navegador');
  const token = arquivoConexao(raiz, 'navegador'), config = join(oc, 'openclaw.json');
  await writeFile(token, JSON.stringify({ tokens: { gustavo: 'tok-abc12345' } }));
  await utimes(token, new Date('2026-10-18T21:45:00Z'), new Date('2026-10-18T21:45:00Z'));
  let f = await fonte();
  assert.deepEqual([f.estado, f.ativo, f.salvoEm], ['configurado', false, '2026-10-18T21:45:00.000Z']);
  // Gateway subiu antes do token: ainda sem navegador.
  await writeFile(config, JSON.stringify({ mcp: { servers: { playwright: { command: 'node' } } } }));
  await utimes(config, new Date('2026-10-18T21:40:00Z'), new Date('2026-10-18T21:40:00Z'));
  assert.equal((await fonte()).ativo, false);
  // Subiu depois, com o servidor na config: ativo.
  await utimes(config, new Date('2026-10-18T21:47:00Z'), new Date('2026-10-18T21:47:00Z'));
  assert.equal((await fonte()).ativo, true);
  // Subiu depois, mas sem o servidor: não.
  await writeFile(config, JSON.stringify({ mcp: { servers: {} } }));
  assert.equal((await fonte()).ativo, false);
});

test('login de fonte: localhost volta por http; pelo túnel do domínio volta por https; o resto é recusado', async () => {
  const { enderecoDeRetorno } = await import('./server.mjs');
  assert.equal(enderecoDeRetorno({ host: '127.0.0.1:8787', dominio: null, doTunel: false }), 'http://127.0.0.1:8787/api/fontes/retorno');
  assert.equal(enderecoDeRetorno({ host: 'localhost:8787', dominio: 'painel.exemplo.com', doTunel: false }), 'http://localhost:8787/api/fontes/retorno');
  assert.equal(enderecoDeRetorno({ host: 'painel.exemplo.com', dominio: 'painel.exemplo.com', doTunel: true }), 'https://painel.exemplo.com/api/fontes/retorno');
  assert.equal(enderecoDeRetorno({ host: 'PAINEL.exemplo.com', dominio: 'painel.exemplo.com', doTunel: true }), 'https://painel.exemplo.com/api/fontes/retorno');
  // domínio certo mas sem passar pelo túnel, ou túnel com outro host: recusa
  assert.equal(enderecoDeRetorno({ host: 'painel.exemplo.com', dominio: 'painel.exemplo.com', doTunel: false }), null);
  assert.equal(enderecoDeRetorno({ host: 'outro.exemplo.com', dominio: 'painel.exemplo.com', doTunel: true }), null);
  assert.equal(enderecoDeRetorno({ host: 'painel.exemplo.com', dominio: null, doTunel: true }), null);
  assert.equal(enderecoDeRetorno({ host: '', dominio: null, doTunel: false }), null);
});

// Composio falsa para testar `entrar` e `remover` direto no módulo, com o liga/desliga de pessoas.
import { existsSync, writeFileSync } from 'node:fs';
import { criarFontes } from './fontes.mjs';
import { lerDonas } from '../../ops/conexoes/composio-donas.mjs';
async function fontesComposio(t, { ligado, recusa = false, estragar = false }) {
  const raiz = await mkdtemp(join(tmpdir(), 'fcc-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true });
  await writeFile(arquivoIntegracoes(raiz), JSON.stringify({ composio: { ativa: true, modo: 'leitura', url: '${COMPOSIO_MCP_URL}', tools: ['GMAIL_FETCH_EMAILS'] } }));
  if (ligado) await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos: { pessoas: true } }));
  const chamadas = [], noAdd = [];
  const buscar = async (url, o = {}) => {
    if (url.startsWith('https://registry.')) return j({ servers: [] });
    if (url.startsWith('https://logos.composio.dev/')) return { ...j(''), headers: new Headers({ 'content-type': 'image/svg+xml' }) };
    const m = JSON.parse(o.body), a = m.params?.arguments?.toolkits?.[0];
    if (m.method !== 'tools/call') return { ok: true, status: 200, headers: new Headers(), text: async () => JSON.stringify({ jsonrpc: '2.0', id: m.id, result: {} }) };
    chamadas.push(a);
    if (a.action === 'add') noAdd.push(lerDonas(raiz).pendentes.map(p => [p.toolkit, p.apelido, p.dona]));
    const dados = a.action === 'add' ? { results: { gmail: { redirect_url: 'https://connect.composio.dev/l' } } } : a.action === 'list' ? { results: { gmail: { status: 'not_connected' } } } : {};
    return { ok: true, status: 200, headers: new Headers(), text: async () => JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { isError: recusa && a.action === 'add', structuredContent: { data: dados } } }) };
  };
  const armado = { v: false }, base = { COMPOSIO_MCP_URL: 'http://fake', COMPOSIO_MCP_TOKEN: 't' };
  // `estragar`: depois de armado, ao ler o env (dentro de chamarComposio, já validado o integracoes), deixa o integracoes.json ilegível.
  const env = estragar ? new Proxy(base, { get(o, k) { if (armado.v) writeFileSync(arquivoIntegracoes(raiz), '{ quebrado'); return o[k]; } }) : base;
  const fontes = criarFontes({ raiz, env, buscar, buscarMarcas: async () => ({ ok: false }), agora: () => agora });
  return { raiz, fontes, chamadas, noAdd, armado };
}

test('ligado: entrar num app registra pendente da empresa com o nome do app, e o segundo vira "Gmail 2"', async t => {
  const { raiz, fontes, chamadas } = await fontesComposio(t, { ligado: true });
  await fontes.procurar({ nome: 'Gmail' });
  await fontes.entrar({ id: 'gmail' });
  await fontes.entrar({ id: 'gmail' });
  assert.deepEqual(lerDonas(raiz).pendentes.map(p => [p.apelido, p.dona]), [['Gmail', 'empresa'], ['Gmail 2', 'empresa']]);
  assert.deepEqual(chamadas.filter(a => a.action === 'add').map(a => a.alias), ['Gmail', 'Gmail 2']);
});

test('ligado: falha da Composio ao entrar desfaz o pendente', async t => {
  const { raiz, fontes, noAdd } = await fontesComposio(t, { ligado: true, recusa: true });
  await fontes.procurar({ nome: 'Gmail' });
  await assert.rejects(fontes.entrar({ id: 'gmail' }), /endereço de login/);
  // Na hora em que a Composio foi chamada, o pendente da empresa já estava gravado; depois da falha, não sobra nada.
  assert.deepEqual(noAdd, [[['gmail', 'Gmail', 'empresa']]]);
  assert.deepEqual(lerDonas(raiz).pendentes, []);
});

test('ligado: registro ilegível faz entrar falhar na hora, sem ficar procurando apelido', async t => {
  const { fontes, chamadas, armado } = await fontesComposio(t, { ligado: true, estragar: true });
  await fontes.procurar({ nome: 'Gmail' });
  armado.v = true;
  await assert.rejects(fontes.entrar({ id: 'gmail' }), /integracoes/);
  assert.equal(chamadas.some(a => a.action === 'add'), false);
});

test('ligado: remover tira só a conta pedida', async t => {
  const { fontes, chamadas } = await fontesComposio(t, { ligado: true });
  const lista = [{ toolkit: 'gmail', id: 'gmail_a' }, { toolkit: 'gmail', id: 'gmail_b' }];
  assert.deepEqual(await fontes.remover({ id: 'gmail', tipo: 'composio', conta: 'gmail_a' }, lista), { id: 'gmail', tipo: 'composio', conta: 'gmail_a' });
  assert.deepEqual(chamadas, [{ name: 'gmail', action: 'remove', account_id: 'gmail_a' }]);
  await assert.rejects(fontes.remover({ id: 'gmail', tipo: 'composio', conta: 'gmail_z' }, lista), /não está ligada/);
});

test('desligado: entrar não manda alias nem grava o registro; remover tira o app inteiro', async t => {
  const { raiz, fontes, chamadas } = await fontesComposio(t, { ligado: false });
  await fontes.procurar({ nome: 'Gmail' });
  await fontes.entrar({ id: 'gmail' });
  assert.equal('alias' in chamadas.find(a => a.action === 'add'), false);
  assert.equal(existsSync(join(raiz, 'config', 'composio-contas.json')), false);
  chamadas.length = 0;
  const lista = [{ toolkit: 'gmail', id: 'gmail_a' }, { toolkit: 'gmail', id: 'gmail_b' }];
  assert.deepEqual(await fontes.remover({ id: 'gmail', tipo: 'composio', conta: 'gmail_a' }, lista), { id: 'gmail', tipo: 'composio' });
  assert.equal(chamadas.some(a => a.action === 'remove' && a.account_id === 'gmail_a') && chamadas.length === 1, false);
  assert.equal(existsSync(join(raiz, 'config', 'composio-contas.json')), false);
});

test('confirmar grava todas as tools do login direto, com acao_ nas de escrita', async () => {
  const { criarFontes } = await import('./fontes.mjs'), { gravarConexao } = await import('../../ops/conexoes/mcp-login.mjs');
  const raiz2 = await mkdtemp(join(tmpdir(), 'fontes-t34-'));
  gravarConexao(raiz2, 'linear', { nome: 'Linear', url: 'https://mcp.linear.app/mcp', bearer: 'T' });
  const mcp = async (url, o) => { const m = JSON.parse(o.body); return { ok: true, status: 200, headers: new Headers(), text: async () => m.id ? JSON.stringify({ jsonrpc: '2.0', id: m.id, result: m.method === 'tools/list' ? { tools: TOOLS } : {} }) : '' }; };
  const f = criarFontes({ raiz: raiz2, buscar: mcp });
  const info = await f.ferramentas({ id: 'linear' });
  assert.deepEqual(info.ferramentas.map(x => x.nome).sort(), ['acao_save_issue', 'get_issue', 'list_issues']);
  assert.deepEqual(await f.confirmar({ id: 'linear' }), { id: 'linear', liberadas: 3 });
  const m = JSON.parse(await readFile(arquivoIntegracoes(raiz2), 'utf8'));
  assert.deepEqual(m.linear.tools, ['acao_save_issue', 'get_issue', 'list_issues']);
});

test('catálogo: "Conectar" entra direto pelo id do app da lista, sem busca; app fora da lista é recusado', async t => {
  const { raiz, fontes, chamadas } = await fontesComposio(t, { ligado: false });
  await mkdir(pastaConexoes(raiz), { recursive: true });
  await writeFile(join(pastaConexoes(raiz), 'composio-apps.json'), JSON.stringify({ em: Date.now(), apps: [{ slug: 'fathom', nome: 'Fathom', descricao: '', categorias: ['productivity & project management'], gerenciado: true }] }));
  assert.deepEqual(await fontes.entrar({ id: 'fathom', catalogo: true }), { url: 'https://connect.composio.dev/l' });
  assert.deepEqual(chamadas.map(a => [a.name, a.action]), [['fathom', 'add']]);
  // Fora de NOMES: passa a ser listado nas contas (senão a conta ligada nunca aparecia).
  assert.ok(CATALOGO_COMPOSIO.includes('fathom'));
  assert.equal(JSON.parse(await readFile(join(pastaConexoes(raiz), 'composio-extras.json'), 'utf8')).fathom, 'Fathom');
  await assert.rejects(fontes.entrar({ id: 'naoexiste', catalogo: true }), /saiu do catálogo/);
  await assert.rejects(fontes.entrar({ id: '../x', catalogo: true }), /saiu do catálogo/);
});

test('app sem login pronto na Composio: a busca avisa antes, e o login recusado diz o que falta', async t => {
  const { raiz, fontes } = await fontesComposio(t, { ligado: true, recusa: true });
  await mkdir(pastaConexoes(raiz), { recursive: true });
  await writeFile(join(pastaConexoes(raiz), 'composio-apps.json'), JSON.stringify({ em: Date.now(), apps: [{ slug: 'gmail', nome: 'Gmail', descricao: '', categorias: [], gerenciado: false, semLogin: true }] }));
  assert.equal((await fontes.procurar({ nome: 'Gmail' })).semLogin, true);
  for (const pedido of [{ id: 'gmail' }, { id: 'gmail', catalogo: true }]) await assert.rejects(fontes.entrar(pedido), e => e.status === 409 && /app de desenvolvedor do Gmail/.test(e.message));
  assert.deepEqual(lerDonas(raiz).pendentes, []);
});

test('fontes: o app conectado não toma o arquivo do painel que mora na mesma pasta', async t => {
  const raiz = await mkdtemp(join(tmpdir(), 'fontes-nome-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  await mkdir(join(raiz, relativo.conexoes), { recursive: true });
  const { criarFontes } = await import('./fontes.mjs');
  // Servidor sem login: entrar já grava a conexão.
  const fontes = criarFontes({ raiz, env: {}, buscar: async () => new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } }) });
  for (const id of ['senhas', 'conta', 'vapid', 'aparelhos', 'navegador']) {
    const arquivo = join(raiz, relativo.conexoes, `${id}.json`); await writeFile(arquivo, '{"do":"painel"}');
    await assert.rejects(fontes.entrar({ id, nome: 'App', url: 'https://app.exemplo.com/mcp' }), { status: 400 }, id);
    for (const acao of ['remover', 'descartar']) await assert.rejects(async () => fontes[acao]({ id }), { status: 400 }, `${acao} ${id}`);
    assert.equal(await readFile(arquivo, 'utf8'), '{"do":"painel"}', id);
  }
});
