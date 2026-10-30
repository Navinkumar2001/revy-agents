import test from 'node:test';
import assert from 'node:assert/strict';
import { criarLeituras } from './composio-mcp.mjs';

test('o adaptador nunca deixa o agente escolher um executor nem tool fora da lista', async () => {
  const chamadas = [];
  const tools = ['GMAIL_FETCH_EMAILS', 'GOOGLEDRIVE_FIND_FILE'];
  const leituras = criarLeituras({ tools, chamar: async (name, args) => {
    chamadas.push({ name, args });
    return { content: [{ type: 'text', text: JSON.stringify({ data: { tool_schemas: Object.fromEntries(tools.map(t => [t, { input_schema: { type: 'object' }, description: 'Consulta' }])) } }) }] };
  } });
  assert.deepEqual((await leituras.listar()).map(t => t.name), tools);
  for (const name of ['GMAIL_SEND_EMAIL', 'COMPOSIO_MULTI_EXECUTE_TOOL', 'COMPOSIO_REMOTE_BASH_TOOL', '__proto__']) await assert.rejects(leituras.executar(name, {}), /permitida/);
  assert.equal(chamadas.length, 1);
  await leituras.executar('GMAIL_FETCH_EMAILS', { query: 'is:unread' });
  assert.deepEqual(chamadas[1], { name: 'COMPOSIO_MULTI_EXECUTE_TOOL', args: { tools: [{ tool_slug: 'GMAIL_FETCH_EMAILS', arguments: { query: 'is:unread' } }], sync_response_to_workbench: false } });
  for (const t of ['COMPOSIO_REMOTE_BASH_TOOL', 'COMPOSIO_MULTI_EXECUTE_TOOL', 'GOOGLESHEETS_EXECUTE_SQL']) assert.throws(() => criarLeituras({ tools: [t] }), /explícitas/, t);
});

test('escrita escolhida aparece marcada como ação com efeito', async () => {
  const tools = ['GMAIL_FETCH_EMAILS', 'GMAIL_SEND_EMAIL'];
  const lista = await criarLeituras({ tools, chamar: async () => ({ content: [{ type: 'text', text: JSON.stringify({ data: { tool_schemas: Object.fromEntries(tools.map(t => [t, { input_schema: { type: 'object' }, description: 'x' }])) } }) }] }) }).listar();
  assert.deepEqual(lista.map(t => [t.name, t.annotations.readOnlyHint, t.annotations.destructiveHint]), [['GMAIL_FETCH_EMAILS', true, false], ['GMAIL_SEND_EMAIL', false, true]]);
  assert.match(lista[1].description, /sim/);
});
