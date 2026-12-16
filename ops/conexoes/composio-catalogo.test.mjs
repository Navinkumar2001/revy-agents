import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { lerCatalogo, salvarCatalogo } from './composio-catalogo.mjs';
import { lerCatalogo as reexportado } from './composio.mjs';
import { comCatalogo, validarIntegracoes } from './integracoes.mjs';
import { precisaDeSim } from '../aprovacao/aprovacao.mjs';
import { criarLeituras } from './composio-mcp.mjs';
import { montarConfig } from '../agente/config.mjs';

const U = '${COMPOSIO_MCP_URL}';

test('catálogo: salvar e ler; composio.mjs reexporta o mesmo leitor', () => {
  const raiz = mkdtempSync(join(tmpdir(), 'cat-'));
  assert.deepEqual(lerCatalogo(raiz), {});
  salvarCatalogo(raiz, { gmail: [{ slug: 'GMAIL_FETCH_EMAILS' }] });
  assert.deepEqual(lerCatalogo(raiz), { gmail: [{ slug: 'GMAIL_FETCH_EMAILS' }] });
  assert.equal(reexportado, lerCatalogo);
});

test('comCatalogo junta catálogo e lista antiga, sem executor nem COMPOSIO_*', () => {
  const r = comCatalogo({ composio: { url: U, modo: 'leitura', toolkits: { gmail: ['GMAIL_FETCH_EMAILS'] } } },
    { gmail: [{ slug: 'GMAIL_SEND_EMAIL', escrita: true }, { slug: 'GMAIL_RUN_SCRIPT' }, { slug: 'COMPOSIO_MULTI_EXECUTE_TOOL' }, { slug: 'GMAIL_FETCH_EMAILS' }], _escritas: ['gmail'] });
  assert.deepEqual(r.composio.toolkits.gmail, ['GMAIL_FETCH_EMAILS', 'GMAIL_SEND_EMAIL']);
  assert.equal(r.composio.toolkits._escritas, undefined);
});

test('comCatalogo é pura e ignora catálogo sem Composio', () => {
  const i = { composio: { url: U, modo: 'leitura', toolkits: { gmail: ['GMAIL_FETCH_EMAILS'] } } };
  const antes = JSON.stringify(i);
  comCatalogo(i, { gmail: [{ slug: 'GMAIL_SEND_EMAIL' }] });
  assert.equal(JSON.stringify(i), antes);
  assert.deepEqual(comCatalogo({ github: { url: U, tools: ['x'] } }, { gmail: [{ slug: 'GMAIL_SEND_EMAIL' }] }), { github: { url: U, tools: ['x'] } });
});

test('Composio sem tool nenhuma é válida (instalação nova), formato novo sem modo', () => {
  const novo = { composio: { ativa: true, url: U, headers: { 'x-consumer-api-key': '${COMPOSIO_MCP_TOKEN}' } } };
  const v = validarIntegracoes(novo);
  assert.deepEqual(v.composio.toolkits, {});
  assert.deepEqual(v.composio.tools, []);
  assert.equal(v.composio.modo, 'leitura');
  assert.doesNotThrow(() => validarIntegracoes(comCatalogo(novo, {})));
  const cfg = montarConfig({ gustavo: { dono: true } }, comCatalogo(novo, {}));
  assert.ok(cfg.mcp.servers.composio_gustavo);
  const com = validarIntegracoes(comCatalogo(novo, { gmail: [{ slug: 'GMAIL_FETCH_EMAILS' }, { slug: 'GMAIL_SEND_EMAIL', escrita: true }] }));
  assert.deepEqual(com.composio.tools, ['GMAIL_FETCH_EMAILS', 'GMAIL_SEND_EMAIL']);
});

test('toda escrita que o catálogo põe na lista ainda pede "sim"', () => {
  const com = validarIntegracoes(comCatalogo({ composio: { url: U, headers: {} } }, { gmail: [{ slug: 'GMAIL_FETCH_EMAILS' }, { slug: 'GMAIL_SEND_EMAIL', escrita: true }, { slug: 'GMAIL_DELETE_MESSAGE', escrita: true }] }));
  assert.ok(com.composio.tools.includes('GMAIL_SEND_EMAIL'));
  for (const t of com.composio.tools.filter(t => !/FETCH/.test(t))) {
    assert.ok(precisaDeSim(`composio__${t}`, {}), t);
    assert.ok(precisaDeSim(`composio_gustavo__${t}`, {}), t);
  }
  assert.equal(precisaDeSim('composio__GMAIL_FETCH_EMAILS', {}), null);
});

test('instalação do Gustavo: as tools ligadas hoje continuam todas na lista ativa', () => {
  const toolkits = {
    gmail: ['GMAIL_FETCH_EMAILS', 'GMAIL_SEND_EMAIL'], googlecalendar: ['GOOGLECALENDAR_EVENTS_LIST', 'GOOGLECALENDAR_CREATE_EVENT'],
    googledrive: ['GOOGLEDRIVE_FIND_FILE'], googlesheets: ['GOOGLESHEETS_BATCH_GET'], github: ['GITHUB_LIST_COMMITS'],
    notion: ['NOTION_FETCH_DATA'], linear: ['LINEAR_LIST_LINEAR_ISSUES'],
  };
  const antigo = { composio: { url: U, headers: { Authorization: 'Bearer ${COMPOSIO_MCP_TOKEN}' }, modo: 'leitura', toolkits, contas: [{ app: 'gmail', conta: 'ca_1', rotulo: 'pessoal' }] } };
  const hoje = validarIntegracoes(antigo).composio;
  const depois = validarIntegracoes(comCatalogo(antigo, {})).composio;
  assert.deepEqual(depois.tools, hoje.tools);
  assert.deepEqual(depois.toolkits, hoje.toolkits);
  assert.deepEqual(depois.contas, hoje.contas);
  assert.equal(depois.modo, 'leitura');
  for (const t of Object.values(toolkits).flat()) assert.ok(depois.tools.includes(t), t);
});

test('formato antigo só com tools + modo leitura segue aceito com catálogo', () => {
  const r = validarIntegracoes(comCatalogo({ composio: { url: U, modo: 'leitura', tools: ['GMAIL_FETCH_EMAILS'] } }, { gmail: [{ slug: 'GMAIL_SEND_EMAIL' }] })).composio;
  assert.deepEqual(r.tools, ['GMAIL_FETCH_EMAILS', 'GMAIL_SEND_EMAIL']);
});

test('adaptador com lista vazia lista [] e não cai', async () => {
  const chamar = async () => { throw new Error('não deve chamar'); };
  const l = criarLeituras({ tools: [], chamar });
  assert.deepEqual(await l.listar(), []);
  await assert.rejects(l.executar('GMAIL_SEND_EMAIL', {}), /permitida/);
  assert.throws(() => criarLeituras({ tools: ['COMPOSIO_MULTI_EXECUTE_TOOL'], chamar }), /explícitas/);
});

test('catálogo com chave herdada do Object (constructor) não derruba a leitura', () => {
  const r = comCatalogo({ composio: { url: '${U}', modo: 'leitura', toolkits: {} } }, { constructor: [{ slug: 'CONSTRUCTOR_GET_X' }] });
  assert.doesNotThrow(() => validarIntegracoes(r));
});
