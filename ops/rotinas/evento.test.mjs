import { test } from "node:test";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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

test("executor: sem campo é agente; o claude-code vem normalizado", () => {
  assert.deepEqual(executorDe({}), { tipo: "agente" });
  assert.deepEqual(executorDe({ executor: { tipo: "agente" } }), { tipo: "agente" });
  assert.deepEqual(executorDe({ executor: { tipo: "claude-code", conta: "c", repo: "a/b" } }), { tipo: "claude-code", conta: "c", repo: "a/b" });
  assert.deepEqual(validarExecutor("/raiz", undefined, "ana"), { tipo: "agente" });
  assert.deepEqual(validarExecutor("/raiz", { tipo: "agente" }, "ana"), { tipo: "agente" });
  assert.throws(() => validarExecutor("/raiz", { tipo: "agente", x: 1 }, "ana"));
});

// Raiz com contasClaude ligado, a conta "trabalho", um dono e um colaborador.
function raizCom({ contas = true } = {}) {
  const r = mkdtempSync(join(tmpdir(), "evento-"));
  mkdirSync(join(r, "config"), { recursive: true });
  writeFileSync(join(r, "config", "cliente.json"), JSON.stringify({ modulos: { contasClaude: contas } }));
  writeFileSync(join(r, "config", "contas-claude.json"), JSON.stringify({ padrao: "pessoal", contas: [{ nome: "pessoal" }, { nome: "trabalho" }] }));
  writeFileSync(join(r, "config", "pessoas.json"), JSON.stringify({ dono1: { dono: true }, colab: {} }));
  return r;
}
const cc = (conta, repo) => ({ tipo: "claude-code", conta, repo });

test("claude-code só para o dono", () => {
  const r = raizCom();
  assert.throws(() => validarExecutor(r, cc("pessoal", "a/b"), "colab"), /só o dono/);
  assert.throws(() => validarExecutor(r, cc("pessoal", "a/b"), "ninguem"), /só o dono/);
});

test("conta precisa existir em contas-claude", () => {
  const r = raizCom();
  assert.throws(() => validarExecutor(r, cc("nao-tem", "a/b"), "dono1"), /conta/);
  assert.throws(() => validarExecutor(r, cc(undefined, "a/b"), "dono1"), /conta/);
  assert.throws(() => validarExecutor(r, cc("../x", "a/b"), "dono1"), /conta/);
  assert.deepEqual(validarExecutor(r, cc("trabalho", "a/b"), "dono1"), cc("trabalho", "a/b"));
  // com contasClaude desligado só a pessoal existe
  const off = raizCom({ contas: false });
  assert.throws(() => validarExecutor(off, cc("trabalho", "a/b"), "dono1"), /conta/);
  assert.deepEqual(validarExecutor(off, cc("pessoal", "a/b"), "dono1"), cc("pessoal", "a/b"));
});

test("repo validado como na esteira", () => {
  const r = raizCom();
  for (const repo of ["a", "../x", "a/b/c", "-a/b", "a/..", undefined, 5]) assert.throws(() => validarExecutor(r, cc("pessoal", repo), "dono1"), /repo/);
});

test("válido devolve o normalizado", () => {
  const r = raizCom();
  assert.deepEqual(validarExecutor(r, cc("pessoal", " AcmeLabs/repo-travado "), "dono1"), cc("pessoal", "AcmeLabs/repo-travado"));
  assert.throws(() => validarExecutor(r, { ...cc("pessoal", "a/b"), extra: 1 }, "dono1"), /extra/);
  assert.throws(() => validarExecutor(r, { tipo: "outro" }, "dono1"));
});

test("executorDe de claude-code torto não vira agente", () => {
  assert.equal(executorDe({ executor: cc("pessoal", "../x") }).tipo, "invalido");
  assert.equal(executorDe({ executor: cc(undefined, "a/b") }).tipo, "invalido");
});

test("executorDe falha fechado em qualquer executor torto", () => {
  for (const executor of ["claude-code", [], 5, true, { tipo: "Claude-Code" }, { tipo: "outro" }, { tipo: "agente", x: 1 }, {}, cc("pessoal", " a/b "), { ...cc("pessoal", "a/b"), x: 1 }]) {
    assert.equal(executorDe({ executor }).tipo, "invalido", JSON.stringify(executor));
  }
  assert.deepEqual(executorDe({ executor: null }), { tipo: "agente" });
  assert.deepEqual(executorDe({ executor: cc("pessoal", "a/b") }), cc("pessoal", "a/b"));
});

test("gatilho github aceita semRascunho e semBot booleanos e só os guarda quando verdadeiros", () => {
  const base = { tipo: "github", alvo: "prs", consulta: "is:open" };
  assert.deepEqual(validarGatilho({ ...base, semRascunho: true, semBot: true }), { ...base, semRascunho: true, semBot: true });
  assert.deepEqual(validarGatilho({ ...base, semRascunho: false }), base);
  assert.throws(() => validarGatilho({ ...base, semBot: "sim" }), /semBot/);
  assert.throws(() => validarGatilho({ tipo: "composio", semBot: true }), /./);
});
