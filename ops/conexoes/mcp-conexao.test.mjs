import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { clienteMcp, cabecalhoDaConexao, criarLeituras, listarTools, soLeitura } from './mcp-conexao.mjs';
import { gravarConexao, lerConexao } from './mcp-login.mjs';

const TOOLS = [
  { name: 'ler_pagina', description: 'Lê', inputSchema: { type: 'object' }, annotations: { readOnlyHint: true } },
  { name: 'buscar', annotations: { readOnlyHint: true } },
  { name: 'apagar', annotations: { readOnlyHint: false } },
  { name: 'sem_nota' },
];
function mcpFalso({ exigir = 'A1' } = {}) {
  const visto = [];
  const buscar = async (url, o) => {
    if (url === 'https://auth.test/token') { visto.push('refresh'); return { ok: true, status: 200, headers: new Headers(), json: async () => ({ access_token: 'A2', expires_in: 3600 }) }; }
    const auth = o.headers.authorization, m = JSON.parse(o.body);
    visto.push(m.method + ':' + auth);
    if (auth !== 'Bearer ' + exigir) return { ok: false, status: 401, headers: new Headers() };
    const r = m.method === 'tools/list' ? { tools: TOOLS } : m.method === 'tools/call' ? { content: [{ type: 'text', text: 'ok ' + m.params.name }] } : {};
    return { ok: true, status: 200, headers: new Headers(), text: async () => m.id ? 'event: message\ndata: ' + JSON.stringify({ jsonrpc: '2.0', id: m.id, result: r }) : '' };
  };
  return { buscar, visto };
}

test('o adaptador só lista e executa leituras confirmadas', async () => {
  const { buscar } = mcpFalso({ exigir: 'T' });
  const rpc = clienteMcp({ url: 'https://mcp.test/mcp', cabecalho: async () => ({ authorization: 'Bearer T' }), buscar });
  assert.deepEqual(soLeitura(await listarTools(rpc)).map(t => t.name), ['ler_pagina', 'buscar']);
  const l = criarLeituras({ tools: ['ler_pagina', 'apagar', 'sem_nota'], rpc });
  assert.deepEqual((await l.listar()).map(t => t.name), ['ler_pagina']);
  assert.match((await l.listar())[0].description, /^Somente leitura/);
  assert.equal((await l.executar('ler_pagina', {})).content[0].text, 'ok ler_pagina');
  for (const n of ['apagar', 'sem_nota', 'buscar', 'inexistente']) await assert.rejects(l.executar(n, {}), /não permitida/);
  assert.throws(() => criarLeituras({ tools: [], rpc }));
});

test('401 renova o token com o refresh_token e repete o pedido', async () => {
  const raiz = mkdtempSync(join(tmpdir(), 'adapt-'));
  gravarConexao(raiz, 'app', { url: 'https://mcp.test/mcp', clientId: 'c', token: 'https://auth.test/token', recurso: 'https://mcp.test/mcp', access: 'A0', refresh: 'R1', expira: Date.now() + 3_600_000 });
  const { buscar, visto } = mcpFalso({ exigir: 'A2' });
  const rpc = clienteMcp({ url: 'https://mcp.test/mcp', buscar, ...cabecalhoDaConexao({ raiz, nome: 'app', buscar }) });
  assert.equal((await listarTools(rpc)).length, 4);
  assert.ok(visto.includes('refresh')); assert.equal(lerConexao(raiz, 'app').access, 'A2');
});

test('token vencido é renovado antes do pedido; token colado vai como Bearer', async () => {
  const raiz = mkdtempSync(join(tmpdir(), 'adapt-'));
  gravarConexao(raiz, 'aa', { url: 'https://mcp.test/mcp', token: 'https://auth.test/token', clientId: 'c', recurso: 'r', access: 'A0', refresh: 'R1', expira: 1 });
  const { buscar, visto } = mcpFalso({ exigir: 'A2' });
  assert.deepEqual(await cabecalhoDaConexao({ raiz, nome: 'aa', buscar }).cabecalho(), { authorization: 'Bearer A2' }); assert.deepEqual(visto, ['refresh']);
  gravarConexao(raiz, 'bb', { url: 'https://x', bearer: 'COLADO' });
  assert.deepEqual(await cabecalhoDaConexao({ raiz, nome: 'bb', buscar }).cabecalho(), { authorization: 'Bearer COLADO' });
});

test('login direto: tool sem readOnlyHint true sai como acao_<nome>; a de leitura mantém o nome', async () => {
  const { buscar } = mcpFalso({ exigir: 'T' });
  const rpc = clienteMcp({ url: 'https://mcp.test/mcp', cabecalho: async () => ({ authorization: 'Bearer T' }), buscar });
  const l = criarLeituras({ tools: ['ler_pagina', 'buscar', 'acao_apagar', 'acao_sem_nota'], rpc });
  const lista = await l.listar();
  assert.deepEqual(lista.map(t => t.name), ['ler_pagina', 'buscar', 'acao_apagar', 'acao_sem_nota']);
  assert.match(lista[0].description, /^Somente leitura\./);
  assert.ok(lista[2].description.startsWith('Ação com efeito: pede o "sim" da pessoa antes.'));
  assert.equal(lista[2].annotations.readOnlyHint, false);
  // registro antigo (só leituras): escritas ficam de fora
  const antigo = criarLeituras({ tools: ['ler_pagina'], rpc });
  assert.deepEqual((await antigo.listar()).map(t => t.name), ['ler_pagina']);
});

test('login direto: chamar acao_x repassa x ao app; nome fora da lista é recusado', async () => {
  const { buscar } = mcpFalso({ exigir: 'T' });
  const rpc = clienteMcp({ url: 'https://mcp.test/mcp', cabecalho: async () => ({ authorization: 'Bearer T' }), buscar });
  const l = criarLeituras({ tools: ['ler_pagina', 'acao_apagar', 'acao_sem_nota'], rpc });
  assert.equal((await l.executar('acao_apagar', {})).content[0].text, 'ok apagar');
  assert.equal((await l.executar('ler_pagina', {})).content[0].text, 'ok ler_pagina');
  // sem burlar por renomeação: leitura chamada com acao_, escrita sem acao_, nome desconhecido
  for (const n of ['acao_ler_pagina', 'apagar', 'sem_nota', 'acao_inexistente', 'acao_acao_apagar', 'buscar']) await assert.rejects(l.executar(n, {}), /não permitida/, n);
});

test('nome exposto repetido (leitura acao_x e escrita x) é recusado', async () => {
  const tools = [{ name: 'acao_x', annotations: { readOnlyHint: true } }, { name: 'x', annotations: { readOnlyHint: false } }];
  const rpc = async () => ({ tools });
  const l = criarLeituras({ tools: ['acao_x'], rpc });
  await assert.rejects(l.listar());
});

test('app que redireciona para dentro da rede não é seguido, nem com o token', async () => {
  const raiz = mkdtempSync(join(tmpdir(), 'adapt-')), pedidos = [];
  gravarConexao(raiz, 'app', { url: 'https://mcp.test/mcp', bearer: 'COLADO' });
  const buscar = async (url, o) => {
    pedidos.push(url);
    if (o.redirect !== 'manual') pedidos.push('http://127.0.0.1:8787/api');
    return { ok: false, status: 307, headers: new Headers({ location: 'http://127.0.0.1:8787/api' }) };
  };
  await assert.rejects(listarTools(clienteMcp({ url: 'https://mcp.test/mcp', ...cabecalhoDaConexao({ raiz, nome: 'app', buscar }) })), /não público/);
  assert.deepEqual(pedidos, ['https://mcp.test/mcp']);
});
