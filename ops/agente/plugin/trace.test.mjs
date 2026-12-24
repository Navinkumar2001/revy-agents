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
  t.after(() => rmSync(ws, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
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

// "oi" ao DeepSeek (opencode-go) de um agente que só existe aqui: sem ferramenta, a resposta não traz usage e o llm_output
// traz o da tentativa. O turno sai com a chamada medida, o resumo e o fim, sem nada por nome de agente ou de modelo.
test("oi sem ferramenta, agente novo: inicio, a chamada com tempo e tokens do llm_output, resumo e fim", (t) => {
  const ws = mkdtempSync(join(tmpdir(), "plugin-trace-oi-"));
  t.after(() => rmSync(ws, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  for (const p of ["config", "estado", "estado-perfil"]) mkdirSync(join(ws, p), { recursive: true });
  writeFileSync(join(ws, "config", "cliente.json"), JSON.stringify({ modulos: {} }));
  writeFileSync(join(ws, "config", "pessoas.json"), "{}");
  const ctx = { sessionId: "sessao-oi", sessionKey: "agent:teste-novo:explicit:sessao-oi", agentId: "teste-novo", runId: "r9" };
  const saida = { provider: "opencode-go", model: "deepseek-v4.1-flash", lastAssistant: { content: [{ type: "text", text: "Oi!" }] }, usage: { input: 40, output: 12, cacheRead: 15000, total: 15052 } };
  const passos = [["llm_input", ctx, { provider: "opencode-go", model: "deepseek-v4.1-flash" }], ["llm_output", ctx, saida], ["agent_end", ctx, { success: true }]];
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
  const eventos = readFileSync(join(ws, "estado-perfil", "passos", "sessao-oi.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.deepEqual(eventos.filter((e) => e.tipo !== "pensamento").map((e) => [e.tipo, e.fase ?? null]), [["inicio", null], ["modelo", "inicio"], ["modelo", "fim"], ["resumo", null], ["fim", null]]);
  const m = eventos.find((e) => e.tipo === "modelo" && e.fase === "fim");
  assert.deepEqual([m.entrada, m.saida, m.cacheLido, m.cacheEscrito], [40, 12, 15000, undefined]);
  assert.ok(Number.isFinite(m.ms) && Number.isFinite(m.desde));
  const resumo = eventos.find((e) => e.tipo === "resumo");
  assert.deepEqual([resumo.chamadas, resumo.ferramentas, resumo.entrada, resumo.saida, resumo.cacheLido], [1, 0, 40, 12, 15000]);
});

// Ordem do OpenClaw 2026.9.6 (a da VPS): o agent_end sai ANTES do llm_output da mesma tentativa. O arquivo real de 19 dez
// tinha inicio, modelo inicio, resumo e fim, sem o fim da chamada: o agent_end apagava o medidor antes do llm_output.
function rodarPlugin(t, passos, { espera = 300, comPensamento = false } = {}) {
  const ws = mkdtempSync(join(tmpdir(), "plugin-trace-ordem-"));
  t.after(() => rmSync(ws, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  for (const p of ["config", "estado", "estado-perfil"]) mkdirSync(join(ws, p), { recursive: true });
  writeFileSync(join(ws, "config", "cliente.json"), JSON.stringify({ modulos: {} }));
  writeFileSync(join(ws, "config", "pessoas.json"), "{}");
  const script = `
    const handlers = {};
    const api = { on(n, f) { (handlers[n] ??= []).push(f); }, logger: { error() {}, warn() {} } };
    const { default: plugin } = await import(${JSON.stringify(PLUGIN)});
    plugin.register(api);
    await new Promise((r) => setTimeout(r, 3000));
    for (const [nome, ctx, ev] of ${JSON.stringify(passos)}) { for (const f of handlers[nome] ?? []) await f(ev ?? {}, ctx); await new Promise((r) => setTimeout(r, 20)); }
    await new Promise((r) => setTimeout(r, ${espera}));
    process.exit(0);`;
  const env = { ...process.env, BRAIN_MOTOR: raizDoMotor(), BRAIN_WORKSPACE: ws, OPENCLAW_STATE_DIR: join(ws, "estado-perfil") };
  delete env.BRAIN_RAIZ;
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", script], { env, encoding: "utf8", timeout: 30000 });
  assert.equal(r.status, 0, r.stderr);
  return readFileSync(join(ws, "estado-perfil", "passos", "sessao-ordem.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((e) => comPensamento || e.tipo !== "pensamento");
}
const CTX = { sessionId: "sessao-ordem", sessionKey: "agent:revy:explicit:sessao-ordem", agentId: "revy", runId: "r1" };

test("ordem da 2026.9.6: agent_end antes do llm_output; a chamada fecha com o tempo e os tokens, e o resumo e o fim vêm depois dela", (t) => {
  const saida = { lastAssistant: { content: [{ type: "thinking", thinking: "The user sent teste" }, { type: "text", text: "Oi!" }], usage: { input: 3, output: 25, cacheRead: 15000, cacheWrite: 10 } }, usage: { input: 3, output: 25, cacheRead: 15000, cacheWrite: 10 } };
  const eventos = rodarPlugin(t, [["llm_input", CTX], ["agent_end", CTX, { success: true, messages: [] }], ["llm_output", CTX, saida]]);
  assert.deepEqual(eventos.map((e) => [e.tipo, e.fase ?? null]), [["inicio", null], ["modelo", "inicio"], ["modelo", "fim"], ["resumo", null], ["fim", null]]);
  const m = eventos[2];
  assert.deepEqual([m.id, m.entrada, m.saida, m.cacheLido, m.cacheEscrito], ["modelo-1", 3, 25, 15000, 10]);
  assert.ok(Number.isFinite(m.ms) && m.ms >= 0);
  assert.deepEqual([eventos[3].chamadas, eventos[3].entrada, eventos[3].cacheLido], [1, 3, 15000]);
});

test("agent_end sem llm_output depois (tentativa com erro): o relógio fecha a chamada com o usage da última resposta e grava o fim", (t) => {
  const mensagens = [{ role: "user", content: "teste" }, { role: "assistant", content: [{ type: "text", text: "Oi" }], usage: { input: 7, output: 9 } }];
  const eventos = rodarPlugin(t, [["llm_input", CTX], ["agent_end", CTX, { success: false, messages: mensagens }]], { espera: 2200 });
  assert.deepEqual(eventos.map((e) => [e.tipo, e.fase ?? null]), [["inicio", null], ["modelo", "inicio"], ["modelo", "fim"], ["resumo", null], ["fim", null]]);
  assert.deepEqual([eventos[2].entrada, eventos[2].saida], [7, 9]);
  assert.equal(eventos[4].ok, false);
});

test("turno seguinte antes do relógio: o anterior fecha primeiro, cada um com o seu fim", (t) => {
  const outro = { ...CTX, runId: "r2" };
  const eventos = rodarPlugin(t, [["llm_input", CTX], ["agent_end", CTX, { success: true, messages: [] }], ["llm_input", outro], ["llm_output", outro, { lastAssistant: { usage: { input: 1, output: 2 } } }], ["agent_end", outro, { success: true, messages: [] }]]);
  assert.deepEqual(eventos.map((e) => [e.tipo, e.fase ?? null]), [["inicio", null], ["modelo", "inicio"], ["modelo", "fim"], ["resumo", null], ["fim", null], ["inicio", null], ["modelo", "inicio"], ["modelo", "fim"], ["resumo", null], ["fim", null]]);
});

// Raciocínio Alto/Máximo do DeepSeek: o chat para de ler no `fim`, então o pensamento tem de sair antes dele.
test("ordem da VPS com pensamento: o pensamento é gravado depois do fim da chamada e antes do resumo e do fim", (t) => {
  const saida = { lastAssistant: { content: [{ type: "thinking", thinking: "Pensando no pedido" }, { type: "text", text: "Oi!" }] }, usage: { input: 3, output: 25 } };
  const eventos = rodarPlugin(t, [["llm_input", CTX], ["agent_end", CTX, { success: true, messages: [] }], ["llm_output", CTX, saida]], { comPensamento: true });
  assert.deepEqual(eventos.map((e) => [e.tipo, e.fase ?? null]), [["inicio", null], ["modelo", "inicio"], ["modelo", "fim"], ["pensamento", null], ["resumo", null], ["fim", null]]);
  assert.equal(eventos[3].texto, "Pensando no pedido");
});

test("chamada com tool: pensamento e texto entre passos gravados, e o turno ainda não fecha", (t) => {
  const comTool = { lastAssistant: { content: [{ type: "thinking", thinking: "Preciso ler" }, { type: "text", text: "Vou ler." }, { type: "toolCall" }] } };
  const eventos = rodarPlugin(t, [["llm_input", CTX], ["llm_output", CTX, comTool]], { comPensamento: true });
  assert.deepEqual(eventos.map((e) => [e.tipo, e.fase ?? null]), [["inicio", null], ["modelo", "inicio"], ["modelo", "fim"], ["pensamento", null], ["texto", null]]);
  assert.equal(eventos[4].texto, "Vou ler.");
});
