import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { spawnSync } from "node:child_process";
import { PRAZO_MCP_MS, montarConfig } from "../agente/config.mjs";
import { validarIntegracoes } from "./integracoes.mjs";
import { arquivoIntegracoes, arquivoPessoas } from "../comum/caminhos.mjs";

const composio = () => ({ url: "${COMPOSIO_MCP_URL}", headers: { Authorization: "Bearer ${COMPOSIO_MCP_TOKEN}" }, tools: ["GMAIL_FETCH_EMAILS", "GOOGLEDRIVE_LIST_FILES"] });

test('Composio Connect usa um adaptador que só expõe leituras concretas', () => {
  const i = { composio: { ...composio(), modo: 'leitura', tools: ['GMAIL_FETCH_EMAILS', 'GOOGLEDRIVE_FIND_FILE'] } };
  const cfg = montarConfig({ gustavo: { dono: true }, ana: {} }, i);
  assert.equal(cfg.mcp.servers.composio, undefined);
  assert.deepEqual(cfg.mcp.servers.composio_gustavo, { command: 'node', args: ['${BRAIN_MOTOR}/ops/conexoes/composio-mcp.mjs'], env: { BRAIN_RAIZ: '${BRAIN_WORKSPACE}', BRAIN_PESSOA: 'gustavo', BRAIN_AGENTE: 'revy', BRAIN_FALANTE: 'gustavo', COMPOSIO_MCP_URL: '${COMPOSIO_MCP_URL}', COMPOSIO_MCP_TOKEN: '${COMPOSIO_MCP_TOKEN}' }, requestTimeoutMs: PRAZO_MCP_MS });
  assert.ok(cfg.agents.entries.gustavo.tools.allow.includes('composio_gustavo__*'));
  assert.ok(cfg.agents.entries.ana.tools.deny.includes('composio_gustavo__*'));
  for (const tool of ['COMPOSIO_MULTI_EXECUTE_TOOL', 'COMPOSIO_REMOTE_BASH_TOOL', 'GOOGLESHEETS_EXECUTE_SQL']) assert.throws(() => montarConfig({ gustavo: { dono: true } }, { composio: { ...i.composio, tools: [tool] } }));
});

test("MCPs externos entram só no perfil escolhido como dono e só com tools explícitas", () => {
  const config = montarConfig({ ana: { dono: true }, bia: { extra: { id: 2 } } }, { composio: composio() });
  assert.equal(config.mcp.servers.composio.url, "${COMPOSIO_MCP_URL}");
  assert.deepEqual(config.mcp.servers.composio.headers, { Authorization: "Bearer ${COMPOSIO_MCP_TOKEN}" });
  assert.equal(config.mcp.servers.composio.transport, "streamable-http");
  assert.ok(config.agents.entries.ana.tools.allow.includes("composio__GMAIL_FETCH_EMAILS"));
  assert.ok(config.agents.entries.ana.tools.allow.includes("composio__GOOGLEDRIVE_LIST_FILES"));
  assert.ok(!config.agents.entries.ana.tools.allow.includes("composio__*"));
  assert.ok(!config.agents.entries.ana.tools.allow.includes("composio__GMAIL_SEND_EMAIL"));
  assert.ok(config.agents.entries.bia.tools.deny.includes("composio__*"));
  assert.ok(!config.agents.entries.bia.tools.allow.some((t) => t.startsWith("composio__")));
});

test("ter outros campos ou nome dono não concede acesso aos MCPs externos", () => {
  assert.throws(() => montarConfig({ dono: { extra: { id: 1 } } }, { composio: composio() }), /dono/);
  assert.throws(() => montarConfig({ ana: { dono: "true" } }), /dono/);
});

test("integração desativada não ganha servidor nem permissão", () => {
  const config = montarConfig({ ana: { dono: true } }, { composio: { ...composio(), ativa: false } });
  assert.equal(config.mcp.servers.composio, undefined);
  assert.ok(!config.agents.entries.ana.tools.allow.some((t) => t.startsWith("composio__")));
});

test("segredos literais, wildcard, integração desconhecida e campos extras são recusados", () => {
  for (const integracoes of [
    { composio: { ...composio(), url: "https://exemplo.invalid/credencial" } },
    { composio: { ...composio(), headers: { Authorization: "Bearer valor-ficticio" } } },
    { composio: { ...composio(), tools: ["*"] } },
    { composio: { ...composio(), tools: [] } },
    { composio: { ...composio(), senha: "ficticia" } },
    { brain_ana: composio() },
    { composio: null },
  ]) assert.throws(() => montarConfig({ ana: { dono: true } }, integracoes), /integração/);
});

test("CLI lê integrações ao gerar a config, sem resolver credenciais do ambiente", () => {
  const r = mkdtempSync(join(tmpdir(), "integracoes-"));
  mkdirSync(dirname(arquivoPessoas(r)), { recursive: true });
  writeFileSync(arquivoPessoas(r), JSON.stringify({ ana: { dono: true }, bia: {} }));
  writeFileSync(arquivoIntegracoes(r), JSON.stringify({ composio: composio() }));
  const res = spawnSync(process.execPath, [join(import.meta.dirname, "..", "agente", "config.mjs"), "--raiz", r], { encoding: "utf8", env: { ...process.env, COMPOSIO_MCP_TOKEN: "credencial-ficticia-no-ambiente" } });
  assert.equal(res.status, 0, res.stderr);
  const config = JSON.parse(res.stdout);
  assert.equal(config.mcp.servers.composio.headers.Authorization, "Bearer ${COMPOSIO_MCP_TOKEN}");
  assert.doesNotMatch(res.stdout, /credencial-ficticia-no-ambiente/);
});

test('nomes livres e modo oauth com URL literal https; segredos literais seguem recusados', () => {
  const oauth = { login: 'oauth', nome: 'Linear', url: 'https://mcp.linear.app/mcp', tools: ['ler', 'buscar'] };
  const ok = validarIntegracoes({ linear: oauth });
  assert.deepEqual(ok.linear, { url: oauth.url, transport: 'streamable-http', login: 'oauth', nome: 'Linear', tools: ['buscar', 'ler'] });
  assert.ok(validarIntegracoes({ outro_app: { url: '${OUTRO_URL}', tools: ['x'] } }).outro_app);
  for (const ruim of [
    { ...oauth, url: 'http://mcp.linear.app/mcp' }, { ...oauth, url: 'https://x.test/mcp?token=abc' }, { ...oauth, headers: { Authorization: 'Bearer ${X}' } },
    { ...oauth, login: 'senha' }, { ...oauth, modo: 'leitura' }, { ...oauth, tools: [] }, { url: 'https://mcp.linear.app/mcp', tools: ['x'] }, { ...oauth, nome: '<b>' },
  ]) assert.throws(() => validarIntegracoes({ linear: ruim }));
  for (const nome of ['L', 'Linear', '1app', 'a-b', 'a'.repeat(32)]) assert.throws(() => validarIntegracoes({ [nome]: oauth }));
  assert.throws(() => validarIntegracoes({ composio: oauth }));
  assert.throws(() => validarIntegracoes({ outro: { url: '${U}', headers: { Authorization: 'Bearer literal' }, tools: ['x'] } }));
  const cfg = montarConfig({ ana: { dono: true } }, { linear: oauth });
  assert.deepEqual(cfg.mcp.servers.linear, { command: 'node', args: ['${BRAIN_MOTOR}/ops/conexoes/mcp-conexao.mjs'], env: { BRAIN_RAIZ: '${BRAIN_WORKSPACE}', CONEXAO: 'linear' }, requestTimeoutMs: PRAZO_MCP_MS });
  assert.ok(cfg.agents.entries.ana.tools.allow.includes('linear__*'));
});

import { ehLeituraComposio } from "./integracoes.mjs";

test('regra de leitura da Composio: verbo de leitura, sem escrita, sem meta-tools', () => {
  for (const t of ['GMAIL_FETCH_EMAILS', 'GOOGLESHEETS_BATCH_GET', 'CUSTOM_RD_STATION_CRM_DEALS_LIST', 'GOOGLECALENDAR_FIND_FREE_SLOTS', 'FIGMA_GET_FILE_NODES', 'GOOGLEDRIVE_LIST_PERMISSIONS']) assert.equal(ehLeituraComposio(t), true, t);
  for (const t of ['GMAIL_SEND_EMAIL', 'GMAIL_CREATE_EMAIL_DRAFT', 'GOOGLEDRIVE_DELETE_FILE', 'GOOGLESHEETS_UPDATE_VALUES_BATCH', 'GMAIL_GET_AND_DELETE', 'CUSTOM_RD_STATION_CRM_DEALS_CREATE', 'GOOGLECALENDAR_CALENDAR_LIST_WATCH', 'GMAIL_DOWNLOAD_THING', 'GMAIL_MODIFY_THING', 'COMPOSIO_SEARCH_TOOLS', 'COMPOSIO_GET_TOOL_SCHEMAS', 'COMPOSIO_MULTI_EXECUTE_TOOL', 'COMPOSIO_REMOTE_WORKBENCH', 'COMPOSIO_REMOTE_BASH_TOOL', 'GMAIL_GET_EXECUTE', 'GMAIL_THING', '', 'get emails']) assert.equal(ehLeituraComposio(t), false, t);
  assert.equal(ehLeituraComposio('GMAIL_FETCH_EMAILS', 'gmail'), true);
  assert.equal(ehLeituraComposio('GMAIL_FETCH_EMAILS', 'googledrive'), false);
});

test('toolkits: cada tool pertence a um app; leitura e escrita do app passam, executor não', () => {
  const base = { url: '${COMPOSIO_MCP_URL}', modo: 'leitura' };
  const ok = validarIntegracoes({ composio: { ...base, toolkits: { custom_rd_station_crm: ['CUSTOM_RD_STATION_CRM_DEALS_LIST'], gmail: ['GMAIL_LIST_LABELS', 'GMAIL_FETCH_EMAILS'] } } }).composio;
  assert.deepEqual(ok.tools, ['CUSTOM_RD_STATION_CRM_DEALS_LIST', 'GMAIL_FETCH_EMAILS', 'GMAIL_LIST_LABELS']);
  assert.deepEqual(Object.keys(ok.toolkits).sort(), ['custom_rd_station_crm', 'gmail']);
  const legado = validarIntegracoes({ composio: { ...base, tools: ['GMAIL_FETCH_EMAILS'] } }).composio;
  assert.deepEqual(legado.toolkits, { gmail: ['GMAIL_FETCH_EMAILS'] });
  assert.deepEqual(validarIntegracoes({ composio: { ...base, toolkits: { gmail: ['GMAIL_SEND_EMAIL', 'GMAIL_FETCH_EMAILS'] } } }).composio.tools, ['GMAIL_FETCH_EMAILS', 'GMAIL_SEND_EMAIL']);
  for (const toolkits of [{ gmail: ['GMAIL_RUN_SCRIPT'] }, { gmail: ['GOOGLEDRIVE_FIND_FILE'] }, []]) assert.throws(() => validarIntegracoes({ composio: { ...base, toolkits } }), /inválida/);
  // Sem tool nenhuma a Composio vale (o catálogo preenche depois): app com lista vazia some, não recusa.
  assert.deepEqual(validarIntegracoes({ composio: { ...base, toolkits: { gmail: [] } } }).composio.tools, []);
  assert.throws(() => validarIntegracoes({ composio: { ...base, toolkits: { gmail: ['GMAIL_FETCH_EMAILS'] }, tools: ['GMAIL_FETCH_EMAILS'] } }), /inválida/);
  assert.throws(() => validarIntegracoes({ outra: { url: '${X}', toolkits: { gmail: ['GMAIL_FETCH_EMAILS'] }, tools: undefined } }), /inválida/);
});

test('contas: mais de uma por app, com id e rótulo; sem a lista nada muda', () => {
  const base = { url: '${COMPOSIO_MCP_URL}', modo: 'leitura', toolkits: { gmail: ['GMAIL_FETCH_EMAILS'], outlook: ['OUTLOOK_LIST_EVENTS'] } };
  const sem = validarIntegracoes({ composio: base }).composio;
  assert.equal('contas' in sem, false);
  const contas = [{ app: 'gmail', conta: 'ca_aaa', rotulo: 'pessoal1' }, { app: 'gmail', conta: 'ca_bbb', rotulo: 'pessoal2' }, { app: 'outlook', conta: 'ca_ccc', rotulo: 'trabalho' }];
  assert.deepEqual(validarIntegracoes({ composio: { ...base, contas } }).composio.contas, contas);
  assert.deepEqual(validarIntegracoes({ composio: { ...base, contas: [] } }).composio.contas, undefined);
  for (const ruim of [
    [{ app: 'gmail', conta: 'ca_aaa', rotulo: 'x' }, { app: 'gmail', conta: 'ca_bbb', rotulo: 'x' }], // rótulo repetido no app
    [{ app: 'gmail', conta: 'ca_aaa', rotulo: 'a1' }, { app: 'outlook', conta: 'ca_aaa', rotulo: 'a2' }], // mesma conta duas vezes
    [{ app: 'github', conta: 'ca_aaa', rotulo: 'a1' }], // app que não está nos toolkits
    [{ app: 'gmail', conta: 'ca aaa', rotulo: 'a1' }], [{ app: 'gmail', conta: 'ca_aaa', rotulo: 'Pessoal 1' }],
    [{ app: 'gmail', conta: 'ca_aaa', rotulo: 'a1', senha: 'x' }], [{ app: 'gmail', conta: 'ca_aaa' }], {}, 'gmail',
  ]) assert.throws(() => validarIntegracoes({ composio: { ...base, contas: ruim } }), /inválida/);
  assert.throws(() => validarIntegracoes({ composio: { url: '${X}', tools: ['GMAIL_FETCH_EMAILS'], contas } }), /inválida/); // formato sem modo leitura
  assert.throws(() => validarIntegracoes({ outra: { url: '${X}', tools: ['x'], contas } }), /inválida/);
});

test("login direto não pode se chamar composio_x", async () => {
  const { validarIntegracoes } = await import("./integracoes.mjs");
  assert.throws(() => validarIntegracoes({ composio_x: { login: "oauth", url: "https://x.test/mcp", tools: ["a"] } }));
});
