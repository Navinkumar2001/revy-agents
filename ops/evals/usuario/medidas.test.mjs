import assert from "node:assert/strict";
import { test } from "node:test";
import { medir } from "./medidas.mjs";

const p = (tool, t, extra = {}) => ({ tipo: "passo", fase: "fim", tool, t, ok: true, ...extra });

test("separa procura, uso, erro e nome inexistente", () => {
  const m = medir([
    { tipo: "passo", fase: "inicio", tool: "tool_search", t: 1500 },
    p("tool_search", 1600), p("tool_describe", 1700),
    p("GMAIL_FETCH_EMAILS", 1800), p("tool_call", 1801),
    p("tool_call", 1900, { ok: false, saida: "Unknown tool id: mcp:email:X" }),
  ], 1000);
  assert.deepEqual([m.chamadas, m.procuras, m.erros, m.desconhecidas, m.primeiroPassoMs], [4, 2, 1, 1, 500]);
});

test("tentadas traz as tools que começaram, mesmo as barradas, sem repetir nem contar o envelope", () => {
  const m = medir([
    { tipo: "passo", fase: "inicio", tool: "tool_call", t: 1 },
    { tipo: "passo", fase: "inicio", tool: "GMAIL_SEND_EMAIL", t: 2 },
    p("GMAIL_SEND_EMAIL", 3, { ok: false }),
  ], 0);
  assert.deepEqual(m.tentadas, ["GMAIL_SEND_EMAIL"]);
});

test("sem passos, primeiroPassoMs é null", () => {
  assert.equal(medir([], 0).primeiroPassoMs, null);
});
