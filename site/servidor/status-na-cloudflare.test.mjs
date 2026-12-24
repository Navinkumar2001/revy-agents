// Pela Cloudflare, a recusa do painel chega à pessoa com a frase dela.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { criarServidor } from './server.mjs';
import { criarTela } from './tela-vps.mjs';
import { statusNaCloudflare } from './status-na-cloudflare.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';
import { arquivoIntegracoes, arquivoPessoas } from '../../ops/comum/caminhos.mjs';

const CF = { 'cf-ray': '9b2f1c0a7d3e4f56-GRU' };

test('statusNaCloudflare: só 502 e 504, e só no pedido que passou por ela', () => {
  for (const s of [502, 504]) { assert.equal(statusNaCloudflare({ headers: CF }, s), 500); assert.equal(statusNaCloudflare({ headers: {} }, s), s); }
  for (const s of [200, 304, 400, 403, 404, 409, 429, 500, 503]) assert.equal(statusNaCloudflare({ headers: CF }, s), s);
});

test('a falha do serviço de fora chega com a frase pela Cloudflare, e com o status de verdade sem ela', async (t) => {
  const raiz = await mkdtemp(join(tmpdir(), 'cf-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true } })); definirSenha(raiz, 'ana', 'senha-da-ana-123');
  await writeFile(arquivoIntegracoes(raiz), JSON.stringify({ composio: { ativa: true, modo: 'leitura', url: '${COMPOSIO_MCP_URL}', headers: { Authorization: 'Bearer ${COMPOSIO_MCP_TOKEN}' }, toolkits: { gmail: ['GMAIL_FETCH_EMAILS'] } } }));
  const fora = async () => { throw new Error('fora do ar'); };
  const s = criarServidor({ raiz, senha: 'x', env: { COMPOSIO_MCP_URL: 'https://composio.exemplo/mcp', COMPOSIO_MCP_TOKEN: 't' }, sincronizar: () => ({ status: 'ok' }), pausaSync: 0, buscar: async () => ({ json: async () => ({}) }), buscarContas: fora, buscarMarcas: fora, telaVps: criarTela({ buscar: fora }) });
  await new Promise((r) => s.listen(0, '127.0.0.1', r)); t.after(() => { s.closeAllConnections(); return new Promise((r) => s.close(r)); });
  const url = `http://127.0.0.1:${s.address().port}`;
  const e = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'ana', senha: 'senha-da-ana-123' }) });
  const cookie = e.headers.get('set-cookie').split(';')[0], csrf = (await (await fetch(url + '/api/agente', { headers: { cookie } })).json()).csrf;
  const atualizar = (headers) => fetch(url + '/api/composio/atualizar', { method: 'POST', headers: { cookie, 'content-type': 'application/json', 'x-painel-csrf': csrf, ...headers }, body: '{}' });
  for (const [headers, status] of [[{}, 502], [CF, 500]]) {
    const r = await atualizar(headers);
    assert.equal(r.status, status); assert.match((await r.json()).erro, /^Não foi possível consultar a Composio agora\./);
    // A tela da VPS escreve a resposta dela sem passar pela saída comum.
    const tela = await fetch(url + '/tela/vnc.html', { headers: { cookie, ...headers } });
    assert.equal(tela.status, status); assert.equal(await tela.text(), 'A tela da VPS não respondeu.');
  }
});
