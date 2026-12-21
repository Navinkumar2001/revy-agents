import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { guiaDoPerfil, montarGuia, PREFERIDAS } from "./guia-tools.mjs";
import { agentesParaConfig, montarConfig } from "./config.mjs";
import { lerPessoas } from "../pessoas/pessoa.mjs";
import { lerIntegracoes } from "../conexoes/integracoes.mjs";
import { orientacao } from "./ajudantes.mjs";
import { nomesDeServidorNoOpenclaw } from "./nomes-openclaw.mjs";

const defs = { GMAIL_FETCH_EMAILS: { input_schema: { properties: { query: {}, max_results: {} } } } };

test("nome completo, do servidor da própria pessoa", () => {
  const g = montarGuia({ entrada: "ana", tools: { allow: ["brain_ana__*", "web_search", "composio_ana__GMAIL_FETCH_EMAILS"], deny: ["brain_bia__*"] }, definicoes: defs });
  assert.match(g, /`brain_ana__buscar`/);
  assert.match(g, /`composio_ana__GMAIL_FETCH_EMAILS`.*Aceita: query, max_results/);
  assert.doesNotMatch(g, /brain_bia|web_fetch|GOOGLECALENDAR/);
});

test("o agente da pessoa usa o brain da pessoa, e o deny vence", () => {
  const g = montarGuia({ entrada: "ana--financas", tools: { allow: ["brain_ana__*", "web_search"], deny: ["web_search"] } });
  assert.match(g, /brain_ana__ler/);
  assert.doesNotMatch(g, /web_search`:/);
});

test("no máximo 15 ferramentas e 6.000 caracteres, igual a cada chamada", () => {
  const t = { allow: ["brain_ana__*", "web_search", "web_fetch", "linear__list_issues", "linear__get_issue", ...PREFERIDAS.composio.map((x) => `composio_ana__${x}`)], deny: [] };
  const g = montarGuia({ entrada: "ana", tools: t, definicoes: defs });
  assert.ok(g.split("\n- `").length - 1 <= 15 && g.length <= 6000);
  assert.match(g, /linear__list_issues/);
  assert.match(g, /web_fetch/);
  assert.equal(g, montarGuia({ entrada: "ana", tools: t, definicoes: defs }));
});

test("sem esquema, manda conferir com tool_describe; conta só aparece se o esquema tiver", () => {
  const g = montarGuia({ entrada: "ana", tools: { allow: ["linear__list_issues", "composio_ana__GMAIL_FETCH_EMAILS"], deny: [] }, definicoes: defs });
  assert.match(g, /linear__list_issues`.*tool_describe/);
  assert.doesNotMatch(g, /conta/);
});

test("sem nada permitido, sem guia", () => assert.equal(montarGuia({ entrada: "ana", tools: { allow: ["read"], deny: [] } }), ""));

test("o cabeçalho manda listar antes de abrir caminho que não veio de índice ou listagem", () => {
  const g = montarGuia({ entrada: "ana", tools: { allow: ["brain_ana__*"], deny: [] } });
  assert.match(g, /Só abro caminho que veio de um índice ou de uma listagem desta conversa; se não conheço, listo antes\./);
  assert.ok(g.length < 6000);
});

test("o cabeçalho leva as regras de chamada de ferramenta", () => {
  const g = montarGuia({ entrada: "ana", tools: { allow: ["brain_ana__*"], deny: [] } });
  const cab = g.split("\n- `")[0];
  assert.match(cab, /Nunca invento id, endereço ou nome/);
  assert.match(cab, /já tenho o id ou o link, abro direto/);
  assert.match(cab, /Busca que não acha nada não prova que não existe/);
  assert.match(cab, /espero a busca de ferramenta voltar/);
  assert.match(cab, /tempo esgotado: uma nova tentativa/);
  assert.match(cab, /o que a pessoa recusou continua recusado/);
  assert.match(cab, /resultado desconhecido: confiro antes de refazer/);
  assert.match(cab, /falha que se repete: relato curto, sem laço/);
  assert.match(cab, /Só digo que fiz, mandei ou salvei se um resultado de ferramenta desta conversa mostrou/);
  assert.ok(cab.length < 1700);
});

test("curinga só vira id da tool que existe para a entrada; sem a lista, nenhum", () => {
  const tools = { allow: ["composio_ana__*", "linear__*"], deny: [] };
  const existentes = new Set(["composio_ana__GMAIL_FETCH_EMAILS", "linear__list_issues"]);
  const g = montarGuia({ entrada: "ana", tools, existentes });
  assert.match(g, /`composio_ana__GMAIL_FETCH_EMAILS`/);
  assert.match(g, /`linear__list_issues`/);
  assert.doesNotMatch(g, /GOOGLE|OUTLOOK|GITHUB|get_issue/);
  assert.equal(montarGuia({ entrada: "ana", tools }), "");
});

// Instalação com a forma da do Gustavo: 7 apps na Composio (sem googledrive nem googlesheets), Linear com uma tool,
// a Revy com todas as contas, um agente só com um Gmail.
function workspaceDoGustavo(modulos = {}) {
  const raiz = mkdtempSync(join(tmpdir(), "guia-gustavo-"));
  const estado = join(raiz, "estado-openclaw");
  mkdirSync(join(raiz, "config"), { recursive: true });
  mkdirSync(estado, { recursive: true });
  const toolkits = {
    gmail: ["GMAIL_FETCH_EMAILS"], googletasks: ["GOOGLETASKS_LIST_TASKS"], outlook: ["OUTLOOK_SEARCH_MESSAGES"], linkedin: ["LINKEDIN_GET_MY_INFO"],
    github: ["GITHUB_FIND_PULL_REQUESTS"], googledocs: ["GOOGLEDOCS_GET_DOCUMENT_BY_ID"], googlecalendar: ["GOOGLECALENDAR_EVENTS_LIST_ALL_CALENDARS", "GOOGLECALENDAR_EVENTS_LIST"],
  };
  writeFileSync(join(raiz, "config", "integracoes.json"), JSON.stringify({
    composio: { url: "${COMPOSIO_MCP_URL}", headers: { Authorization: "Bearer ${COMPOSIO_MCP_TOKEN}" }, modo: "leitura", toolkits },
    linear: { url: "https://mcp.linear.app/mcp", login: "oauth", nome: "Linear", tools: ["list_issues"] },
  }));
  writeFileSync(join(raiz, "config", "pessoas.json"), JSON.stringify({ gustavo: { dono: true } }));
  const ids = ["github_azul-lago", "gmail_verde-mata", "outlook_musgo-ilha", "googledrive_rubi-monte", "googlecalendar_anil-porto", "googledocs_ambar-campo"];
  writeFileSync(join(raiz, "config", "composio-contas.json"), JSON.stringify({ migrado: true, contas: Object.fromEntries(ids.map((id) => [id, { toolkit: id.split("_")[0], dona: "empresa", apelido: id }])) }));
  const agente = { nome: "Correio", personagem: "financas", faz: "", instrucoes: "", contas: ["gmail_verde-mata"] };
  writeFileSync(join(raiz, "config", "agentes.json"), JSON.stringify({ agentes: { correio: agente } }));
  const config = montarConfig(lerPessoas(raiz), lerIntegracoes(raiz), undefined, {}, 1, false, {}, [], { pessoas: true, ...modulos }, false, true, agentesParaConfig(raiz));
  writeFileSync(join(estado, "openclaw.json"), JSON.stringify(config));
  return { raiz, estado };
}

test("Revy do Gustavo: o guia não cita app que ele não tem e não corta o que tem", () => {
  const { raiz, estado } = workspaceDoGustavo();
  const g = guiaDoPerfil({ estado, raiz, entrada: "gustavo" });
  assert.doesNotMatch(g, /GOOGLEDRIVE|GOOGLESHEETS/);
  for (const t of ["GMAIL_FETCH_EMAILS", "GOOGLECALENDAR_EVENTS_LIST", "OUTLOOK_SEARCH_MESSAGES", "GOOGLEDOCS_GET_DOCUMENT_BY_ID", "GITHUB_FIND_PULL_REQUESTS"])
    assert.match(g, new RegExp(`\`composio_gustavo__${t}\``), t);
  assert.match(g, /`linear__list_issues`/);
  assert.doesNotMatch(g, /get_issue/);
});

test("agente só com um Gmail: o guia não cita Outlook nem agenda, nem o Linear", () => {
  const { raiz, estado } = workspaceDoGustavo();
  const g = guiaDoPerfil({ estado, raiz, entrada: "gustavo--correio" });
  assert.match(g, /`composio_gustavo--correio__GMAIL_FETCH_EMAILS`/);
  assert.doesNotMatch(g, /OUTLOOK|GOOGLECALENDAR|GOOGLEDOCS|GITHUB|linear__/);
});

test("ajudantes: com o módulo, a orientação entra só na conversa pelo painel, na Revy e no agente", () => {
  const { raiz, estado } = workspaceDoGustavo({ subagentes: true });
  const texto = orientacao("openclaw");
  assert.ok(guiaDoPerfil({ estado, raiz, entrada: "gustavo", chave: "agent:gustavo:explicit:7f3c" }).includes(texto));
  assert.ok(guiaDoPerfil({ estado, raiz, entrada: "gustavo--correio", chave: "agent:gustavo--correio:explicit:7f3c" }).includes(texto));
  for (const chave of ["agent:gustavo:telegram:direct:1", "agent:gustavo:whatsapp:direct:+5511", "agent:gustavo:subagent:9a1b", undefined])
    assert.ok(!guiaDoPerfil({ estado, raiz, entrada: "gustavo", chave }).includes(texto), String(chave));
});

test("ajudantes: sem o módulo, nem a conversa do painel recebe a orientação", () => {
  const { raiz, estado } = workspaceDoGustavo();
  assert.ok(!guiaDoPerfil({ estado, raiz, entrada: "gustavo", chave: "agent:gustavo:explicit:7f3c" }).includes(orientacao("openclaw")));
});

// Agente de nome longo: "composio_<pessoa>--<agente>" passa de 30 e o OpenClaw o corta. O guia dá o id que o modelo vê.
test("agente de nome longo: o guia usa o nome que o OpenClaw dá ao servidor e à tool", () => {
  const raiz = mkdtempSync(join(tmpdir(), "guia-longo-"));
  const estado = join(raiz, "estado-openclaw");
  mkdirSync(join(raiz, "config"), { recursive: true });
  mkdirSync(estado, { recursive: true });
  const toolkits = { gmail: ["GMAIL_FETCH_EMAILS"], googlecalendar: ["GOOGLECALENDAR_EVENTS_LIST_ALL_CALENDARS"] };
  writeFileSync(join(raiz, "config", "integracoes.json"), JSON.stringify({ composio: { url: "${COMPOSIO_MCP_URL}", headers: { Authorization: "Bearer ${COMPOSIO_MCP_TOKEN}" }, modo: "leitura", toolkits } }));
  writeFileSync(join(raiz, "config", "pessoas.json"), JSON.stringify({ zqpessoalonga: { dono: true } }));
  const ids = ["gmail_zq-um", "googlecalendar_zq-dois"];
  writeFileSync(join(raiz, "config", "composio-contas.json"), JSON.stringify({ migrado: true, contas: Object.fromEntries(ids.map((id) => [id, { toolkit: id.split("_")[0], dona: "empresa", apelido: id }])) }));
  writeFileSync(join(raiz, "config", "agentes.json"), JSON.stringify({ agentes: { "zq-escriba-longo": { nome: "Escriba", personagem: "financas", faz: "", instrucoes: "", contas: ids } } }));
  const config = montarConfig(lerPessoas(raiz), lerIntegracoes(raiz), undefined, {}, 1, false, {}, [], { pessoas: true }, false, true, agentesParaConfig(raiz));
  writeFileSync(join(estado, "openclaw.json"), JSON.stringify(config));
  const seguro = nomesDeServidorNoOpenclaw(Object.keys(config.mcp.servers)).get("composio_zqpessoalonga--zq-escriba-longo");
  assert.equal(seguro, "composio_zqpessoalonga--zq-esc");
  const g = guiaDoPerfil({ estado, raiz, entrada: "zqpessoalonga--zq-escriba-longo" });
  assert.ok(g.includes(`\`${seguro}__GMAIL_FETCH_EMAILS\``), g);
  assert.ok(g.includes(`\`${seguro}__GOOGLECALENDAR_EVENTS_LIST_ALL_C\``), "a tool cortada para o nome inteiro caber em 64");
  assert.ok(g.includes("`brain_zqpessoalonga__buscar`"));
  assert.doesNotMatch(g, /zq-escriba-longo__/);
});
