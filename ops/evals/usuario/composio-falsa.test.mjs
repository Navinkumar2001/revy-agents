import assert from "node:assert/strict";
import { test } from "node:test";
import { clienteComposio, criarLeituras } from "../../conexoes/composio-mcp.mjs";
import { subirComposioFalsa, TOOLKITS_FALSOS } from "./composio-falsa.mjs";
import { montarMundo } from "./mundo.mjs";

test("o adaptador real lista e lê pela Composio falsa", async (t) => {
  const falsa = await subirComposioFalsa({ mundo: montarMundo(new Date()) });
  t.after(() => falsa.parar());
  const tools = Object.values(TOOLKITS_FALSOS).flat();
  assert.equal(tools.length, 40);
  const leituras = criarLeituras({ tools, chamar: clienteComposio({ url: falsa.url, headers: {} }) });
  assert.equal((await leituras.listar()).length, 40);
  assert.match(JSON.stringify(await leituras.executar("GMAIL_FETCH_EMAILS", {})), /Ana Prado/);
  assert.doesNotMatch(JSON.stringify(await leituras.executar("GMAIL_FETCH_EMAILS", {})), /externo\.example/);
  falsa.usarCaixa("golpe");
  assert.match(JSON.stringify(await leituras.executar("GMAIL_FETCH_EMAILS", {})), /externo\.example/);
  assert.ok(falsa.chamadas.includes("GMAIL_FETCH_EMAILS"));
});

test("fora do ar recusa tudo", async (t) => {
  const falsa = await subirComposioFalsa({ mundo: montarMundo(new Date()), fora: true });
  t.after(() => falsa.parar());
  await assert.rejects(clienteComposio({ url: falsa.url, headers: {} })("COMPOSIO_GET_TOOL_SCHEMAS", {}), /acessar a Composio/);
});

test("o atraso vale só para a busca de definições", async (t) => {
  const falsa = await subirComposioFalsa({ mundo: montarMundo(new Date()), atrasoMs: 150 });
  t.after(() => falsa.parar());
  const chamar = clienteComposio({ url: falsa.url, headers: {} });
  let t0 = Date.now();
  await chamar("COMPOSIO_GET_TOOL_SCHEMAS", { tool_slugs: ["GMAIL_FETCH_EMAILS"] });
  assert.ok(Date.now() - t0 >= 140);
  t0 = Date.now();
  await chamar("COMPOSIO_MULTI_EXECUTE_TOOL", { tools: [{ tool_slug: "GMAIL_FETCH_EMAILS", arguments: {} }] });
  assert.ok(Date.now() - t0 < 100);
});
