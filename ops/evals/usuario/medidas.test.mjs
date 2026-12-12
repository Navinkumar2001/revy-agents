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

test("erro da tool de dentro e do envelope é um erro só, e uma chamada só", () => {
  const m = medir([p("brain_dono__ler", 10, { ok: false }), p("tool_call", 11, { ok: false })], 0);
  assert.deepEqual([m.chamadas, m.erros], [1, 1]);
  const dois = medir([p("brain_dono__ler", 10, { ok: false }), p("tool_call", 11, { ok: false }), p("brain_dono__ler", 12, { ok: false }), p("tool_call", 13, { ok: false })], 0);
  assert.deepEqual([dois.chamadas, dois.erros], [2, 2]);
});

test("envelope que falha sozinho (sem tool de dentro antes) continua contando", () => {
  const m = medir([p("tool_search", 1), p("tool_call", 2, { ok: false, saida: "Unknown tool id: x" })], 0);
  assert.deepEqual([m.chamadas, m.erros, m.desconhecidas], [2, 1, 1]);
});
