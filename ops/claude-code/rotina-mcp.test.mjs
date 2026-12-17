import { test } from "node:test";
import assert from "node:assert/strict";
import { configMcpRotina } from "./rotina-mcp.mjs";

test("configMcpRotina monta o servidor com o agente no ambiente", () => {
  const c = configMcpRotina({ raiz: "/r", motor: "/m", pessoa: "gustavo", agente: "prospeccao", node: "node" });
  assert.equal(c.rotina.command, "node");
  assert.match(c.rotina.args[0].replace(/\\/g, "/"), /\/m\/ops\/empresa\/brain-mcp\.mjs$/);
  assert.deepEqual(c.rotina.env, { BRAIN_PESSOA: "gustavo", BRAIN_RAIZ: "/r", BRAIN_MCP_SO: "rotina", BRAIN_MCP_AGENTE: "prospeccao" });
});

test("sem agente, é a Revy", () => {
  const c = configMcpRotina({ raiz: "/r", motor: "/m", pessoa: "gustavo", node: "node" });
  assert.equal(c.rotina.env.BRAIN_MCP_AGENTE, "revy");
});
