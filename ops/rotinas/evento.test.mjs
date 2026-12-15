import { test } from "node:test";
import assert from "node:assert/strict";
import { ehDeEvento, executorDe, validarExecutor, validarGatilho } from "./evento.mjs";

const composio = { tipo: "composio", toolkit: "GMAIL", tool: "GMAIL_FETCH_EMAILS", args: {}, lista: "messages", campoId: "messageId", resumo: ["subject"], conta: "c1" };

test("gatilho github válido", () => {
  assert.deepEqual(validarGatilho({ tipo: "github", alvo: "prs", consulta: "repo:a/b is:open review-requested:@me" }),
    { tipo: "github", alvo: "prs", consulta: "repo:a/b is:open review-requested:@me" });
  assert.equal(validarGatilho({ tipo: "github", alvo: "issues", consulta: "repo:a/b is:open" }).alvo, "issues");
});

test("consulta github recusada", () => {
  for (const consulta of ["", "-repo:a/b", "a\u0007b", "x".repeat(257), 5, undefined]) assert.throws(() => validarGatilho({ tipo: "github", alvo: "prs", consulta }));
  assert.throws(() => validarGatilho({ tipo: "github", alvo: "repos", consulta: "x" }));
});

test("gatilho composio só aceita leitura do toolkit", () => {
  assert.equal(validarGatilho(composio).tool, "GMAIL_FETCH_EMAILS");
  assert.deepEqual(validarGatilho(composio), composio);
  assert.throws(() => validarGatilho({ ...composio, tool: "GMAIL_SEND_EMAIL" }), /leitura/);
  assert.throws(() => validarGatilho({ ...composio, tool: "SLACK_LIST_MESSAGES" }));
  assert.throws(() => validarGatilho({ ...composio, campoId: "" }));
});

test("gatilho composio: lista na raiz, resumo, args e conta", () => {
  assert.equal(validarGatilho({ ...composio, lista: "" }).lista, "");
  assert.throws(() => validarGatilho({ ...composio, lista: "a b" }));
  assert.throws(() => validarGatilho({ ...composio, resumo: ["a", "a"] }));
  assert.throws(() => validarGatilho({ ...composio, resumo: ["a", "b", "c", "d", "e", "f"] }));
  assert.throws(() => validarGatilho({ ...composio, args: [] }));
  assert.throws(() => validarGatilho({ ...composio, args: { x: "y".repeat(2100) } }));
  assert.throws(() => validarGatilho({ ...composio, conta: "a b" }));
  assert.throws(() => validarGatilho({ ...composio, toolkit: "gmail" }));
});

test("campo desconhecido e tipo desconhecido são recusados", () => {
  assert.throws(() => validarGatilho({ tipo: "github", alvo: "prs", consulta: "x", outro: 1 }));
  assert.throws(() => validarGatilho({ ...composio, outro: 1 }));
  assert.throws(() => validarGatilho({ tipo: "rss" }));
  assert.throws(() => validarGatilho("github"));
  assert.throws(() => validarGatilho(null));
});

test("ehDeEvento só com gatilho objeto", () => {
  assert.equal(ehDeEvento({ gatilho: { tipo: "github" } }), true);
  assert.equal(ehDeEvento({ horario: "0 8 * * *" }), false);
  assert.equal(ehDeEvento({ gatilho: "github" }), false);
  assert.equal(ehDeEvento({ gatilho: null }), false);
});

test("executor: sem campo é agente; claude-code é recusado nesta entrega", () => {
  assert.deepEqual(executorDe({}), { tipo: "agente" });
  assert.deepEqual(executorDe({ executor: { tipo: "agente" } }), { tipo: "agente" });
  assert.deepEqual(executorDe({ executor: { tipo: "claude-code", conta: "c", repo: "a/b" } }), { tipo: "claude-code", conta: "c", repo: "a/b" });
  assert.deepEqual(validarExecutor("/raiz", undefined, "ana"), { tipo: "agente" });
  assert.deepEqual(validarExecutor("/raiz", { tipo: "agente" }, "ana"), { tipo: "agente" });
  assert.throws(() => validarExecutor("/raiz", { tipo: "claude-code", conta: "c", repo: "a/b" }, "ana"));
  assert.throws(() => validarExecutor("/raiz", { tipo: "agente", x: 1 }, "ana"));
});
