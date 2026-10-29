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
