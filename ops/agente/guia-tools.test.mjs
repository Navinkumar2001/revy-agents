import test from "node:test";
import assert from "node:assert/strict";
import { montarGuia, PREFERIDAS } from "./guia-tools.mjs";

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
