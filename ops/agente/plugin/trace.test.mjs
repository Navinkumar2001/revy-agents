// Trace do painel pelo gateway: o plugin grava, além dos passos, uma linha `modelo` por volta do modelo (llm_input até
// llm_output, com os tokens do usage da resposta), o `desde` no fim de cada tool e o `resumo` antes do `fim`.
// Mesmo molde de whatsapp.test.mjs: um subprocesso registra o plugin com uma api de mentira.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { raizDoMotor } from "../../comum/raizes.mjs";

const PLUGIN = pathToFileURL(join(raizDoMotor(), "ops", "agente", "plugin", "index.js")).href;

test("turno no gateway: inicio, modelo por volta, desde no fim da tool, resumo e fim, nessa ordem", (t) => {
  const ws = mkdtempSync(join(tmpdir(), "plugin-trace-"));
  t.after(() => rmSync(ws, { recursive: true, force: true }));
  for (const p of ["config", "estado", "estado-perfil"]) mkdirSync(join(ws, p), { recursive: true });
  writeFileSync(join(ws, "config", "cliente.json"), JSON.stringify({ modulos: {} }));
  writeFileSync(join(ws, "config", "pessoas.json"), "{}");
  const ctx = { sessionId: "sessao-trace", sessionKey: "agent:revy:painel:x", agentId: "revy", runId: "r1" };
  const comTool = { lastAssistant: { usage: { input: 120, output: 30, cacheRead: 9000, cacheWrite: 0 }, content: [{ type: "text", text: "Vou ler." }, { type: "toolCall" }] } };
  const final = { lastAssistant: { content: [{ type: "text", text: "Pronto." }] } };
  const tool = { toolName: "read", toolCallId: "c1", params: { path: "USER.md" }, durationMs: 40 };
  const passos = [["llm_input", ctx], ["llm_output", ctx, comTool], ["before_tool_call", ctx, tool], ["after_tool_call", ctx, { ...tool, error: "falhou" }], ["llm_input", ctx], ["llm_output", ctx, final], ["agent_end", ctx, { success: true }]];
  const script = `
    const handlers = {};
    const api = { on(n, f) { (handlers[n] ??= []).push(f); }, logger: { error() {}, warn() {} } };
    const { default: plugin } = await import(${JSON.stringify(PLUGIN)});
    plugin.register(api);
    await new Promise((r) => setTimeout(r, 3000));
    for (const [nome, ctx, ev] of ${JSON.stringify(passos)}) { for (const f of handlers[nome] ?? []) await f(ev ?? {}, ctx); await new Promise((r) => setTimeout(r, 20)); }
    await new Promise((r) => setTimeout(r, 300));
    process.exit(0);`;
  const env = { ...process.env, BRAIN_MOTOR: raizDoMotor(), BRAIN_WORKSPACE: ws, OPENCLAW_STATE_DIR: join(ws, "estado-perfil") };
  delete env.BRAIN_RAIZ;
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", script], { env, encoding: "utf8", timeout: 30000 });
  assert.equal(r.status, 0, r.stderr);
  const eventos = readFileSync(join(ws, "estado-perfil", "passos", "sessao-trace.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  const forma = eventos.filter((e) => e.tipo !== "pensamento").map((e) => [e.tipo, e.fase ?? null]);
  assert.deepEqual(forma, [["inicio", null], ["modelo", "inicio"], ["modelo", "fim"], ["texto", null], ["passo", "inicio"], ["passo", "fim"], ["modelo", "inicio"], ["modelo", "fim"], ["resumo", null], ["fim", null]]);
  const [m1, m2] = eventos.filter((e) => e.tipo === "modelo" && e.fase === "fim");
  assert.deepEqual([m1.id, m1.entrada, m1.saida, m1.cacheLido], ["modelo-1", 120, 30, 9000]);
  assert.ok(Number.isFinite(m1.ms) && Number.isFinite(m1.desde));
  assert.equal(m2.entrada, undefined, "sem usage, sem tokens");
  const fim = eventos.find((e) => e.tipo === "passo" && e.fase === "fim");
  assert.equal(fim.ok, false); assert.equal(fim.desde, fim.t - 40);
  const resumo = eventos.find((e) => e.tipo === "resumo");
  assert.deepEqual({ ...resumo, t: undefined, ms: undefined }, { tipo: "resumo", t: undefined, ms: undefined, chamadas: 2, ferramentas: 1, erros: 1, entrada: 120, saida: 30, cacheLido: 9000, cacheEscrito: 0 });
  assert.ok(resumo.ms >= 0);
});
