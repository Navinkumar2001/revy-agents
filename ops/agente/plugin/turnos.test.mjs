// A linha por resposta (tabela turnos) pelo plugin de verdade: um subprocesso o registra com uma api de mentira, como em
// trace.test.mjs, e o registro de respostas vai para a memória. O que mais importa aqui: segredo, comando, caminho e texto de
// conversa passam por todos os ganchos e nenhum chega à linha.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { raizDoMotor } from "../../comum/raizes.mjs";

const url = (...p) => pathToFileURL(join(raizDoMotor(), "ops", ...p)).href;

// `roteiro`: [gancho, ctx, evento] ou ["evento", { runId, stream, data }]. Devolve as linhas da memória. `semMemoria`: sem banco.
function rodar(t, roteiro, { semMemoria = false } = {}) {
  const ws = mkdtempSync(join(tmpdir(), "plugin-turnos-"));
  t.after(() => rmSync(ws, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  for (const p of ["config", "estado", "estado-perfil"]) mkdirSync(join(ws, p), { recursive: true });
  writeFileSync(join(ws, "config", "cliente.json"), JSON.stringify({ modulos: {} }));
  writeFileSync(join(ws, "config", "pessoas.json"), JSON.stringify({ ana: { nome: "Ana", dono: true }, bia: { nome: "Bia" } }));
  writeFileSync(join(ws, "config", "tetos.json"), JSON.stringify({ padrao: { usdPorDia: 0.5 } }));
  const script = `
    // As esperas do registro (3 s e 20 s) viram um instante.
    const espera = globalThis.setTimeout;
    const { turnosEmMemoria, usarTurnos } = await import(${JSON.stringify(url("observabilidade", "turnos.mjs"))});
    const memoria = turnosEmMemoria();
    if (!${semMemoria}) usarTurnos(process.env.BRAIN_WORKSPACE, memoria);
    const handlers = {}, ouvintes = [], avisos = [];
    const api = { on(n, f) { (handlers[n] ??= []).push(f); }, logger: { error(m) { avisos.push(m); }, warn(m) { avisos.push(m); } }, runtime: { events: { onAgentEvent(f) { ouvintes.push(f); return () => {}; } } } };
    const { default: plugin } = await import(${JSON.stringify(url("agente", "plugin", "index.js"))});
    plugin.register(api);
    await new Promise((r) => espera(r, 3000));
    globalThis.setTimeout = (f, ms, ...a) => espera(f, ms >= 3000 ? 60 : ms, ...a);
    for (const [nome, a, b] of ${JSON.stringify(roteiro)}) {
      if (nome === "evento") for (const f of ouvintes) f({ seq: 1, ts: Date.now(), ...a });
      else for (const f of handlers[nome] ?? []) await f(b ?? {}, a);
      await new Promise((r) => espera(r, 15));
    }
    await new Promise((r) => espera(r, 400));
    process.stdout.write("\\n@@" + JSON.stringify({ linhas: memoria.linhas, avisos: avisos.filter((x) => /respostas/.test(x)) }));
    process.exit(0);`;
  const env = { ...process.env, BRAIN_MOTOR: raizDoMotor(), BRAIN_WORKSPACE: ws, OPENCLAW_STATE_DIR: join(ws, "estado-perfil") };
  delete env.BRAIN_RAIZ; delete env.BRAIN_DB_URL;
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", script], { env, encoding: "utf8", timeout: 30000 });
  assert.equal(r.status, 0, r.stderr);
  const passos = (sessao) => readFileSync(join(ws, "estado-perfil", "passos", `${sessao}.jsonl`), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  return { ...JSON.parse(r.stdout.slice(r.stdout.lastIndexOf("\n@@") + 3)), passos };
}

const CONVERSA = "0f8fad5b-d9cb-469f-a165-70867728950e";
const CTX = { sessionId: CONVERSA, sessionKey: `agent:ana--zq-inventado-7:explicit:${CONVERSA}`, agentId: "ana--zq-inventado-7", runId: "r1" };
const SEGREDOS = ["sk-ant-api03-SEGREDOSEGREDO", "SENHA_DO_BANCO", "/home/ana/financas.xlsx", "C:\\\\Users\\\\ana", "rm -rf", "minha mensagem secreta", "resposta confidencial", "ana@exemplo.com", "Carlos Cliente"];
const TUDO = SEGREDOS.join(" | ").replaceAll("\\\\", "\\");

test("resposta com ferramentas: uma linha, com a hora do `inicio` dos passos, e nenhum segredo, comando, caminho ou texto nela", (t) => {
  const uso = { input: 100, output: 20, cacheRead: 3000, cacheWrite: 0 };
  const tool = (toolCallId, toolName, params) => ({ toolName, toolCallId, params, durationMs: 40, result: { content: [{ type: "text", text: TUDO }] } });
  const chamadas = [tool("c1", "exec", { command: `cat ${TUDO}` }), tool("c2", "read", { path: "/home/ana/financas.xlsx" }), { ...tool("c3", "ferramenta_nova", { x: TUDO }), error: TUDO }, tool("c4", "brain_ana__perguntar_ao_agente", { agente: "Carlos Cliente", pedido: TUDO })];
  const { linhas, passos, avisos } = rodar(t, [
    ["llm_input", CTX, { provider: "provedor-novo", model: "modelo-novo", prompt: TUDO }],
    ["evento", { runId: "r1", stream: "assistant", data: { text: TUDO } }],
    ...chamadas.flatMap((c) => [["before_tool_call", CTX, c], ["after_tool_call", CTX, c]]),
    ["agent_end", CTX, { success: true, messages: [{ role: "user", content: TUDO }, { role: "assistant", content: [{ type: "text", text: TUDO }] }] }],
    ["llm_output", CTX, { provider: "provedor-novo", model: "modelo-novo", lastAssistant: { content: [{ type: "text", text: TUDO }] }, usage: uso }],
  ]);
  assert.deepEqual(avisos, []);
  assert.equal(linhas.length, 1);
  const [l] = linhas;
  assert.equal(Date.parse(l.quando), passos(CONVERSA).find((e) => e.tipo === "inicio").t);
  assert.deepEqual([l.pessoa, l.agente, l.canal, l.motor, l.modelo, l.conversa, l.resultado], ["ana", "zq-inventado-7", "painel", "openclaw", "provedor-novo/modelo-novo", CONVERSA, "ok"]);
  assert.deepEqual([l.entrada, l.saida, l.cache_lido, l.custo], [100, 20, 3000, null]);
  assert.ok(l.primeira_ms >= 0 && l.primeira_ms <= l.duracao_ms);
  assert.deepEqual(l.ferramentas.map((f) => [f.nome, f.n, f.erros]), [["Rodando um comando", 1, 0], ["Lendo arquivos", 1, 0], ["Trabalhando", 1, 1], ["Perguntando a um agente", 1, 0]]);
  for (const s of SEGREDOS) assert.ok(!JSON.stringify(linhas).includes(s), s);
});

test("falha, parada e nova tentativa: o erro cru do provedor não fica, e o Parar não é falha", (t) => {
  const c = (runId) => ({ ...CTX, runId }), abrir = (runId) => ["llm_input", c(runId), { provider: "p", model: "m", prompt: TUDO }];
  const { linhas } = rodar(t, [
    abrir("r1"), ["agent_end", c("r1"), { success: false, error: `HTTP 503 ${TUDO}`, messages: [] }],
    abrir("r2"), ["evento", { runId: "r2", stream: "lifecycle", data: { phase: "end", status: "cancelled", aborted: true, stopReason: "rpc" } }], ["agent_end", c("r2"), { success: false, messages: [] }],
  ].flatMap((x) => (x[0] === "agent_end" ? [x, ["llm_output", x[1], {}]] : [x])));
  assert.deepEqual(linhas.map((l) => [l.resultado, l.motivo, l.erro]), [["falhou", "modelo", "O modelo não conseguiu responder."], ["parado", null, null]]);
  for (const s of SEGREDOS) assert.ok(!JSON.stringify(linhas).includes(s), s);
});

test("sem banco o plugin segue igual: passos gravados, nenhuma linha, nenhum aviso", (t) => {
  const { linhas, avisos, passos } = rodar(t, [["llm_input", CTX, {}], ["agent_end", CTX, { success: true, messages: [] }], ["llm_output", CTX, {}]], { semMemoria: true });
  assert.deepEqual([linhas, avisos], [[], []]);
  assert.deepEqual(passos(CONVERSA).filter((e) => e.tipo !== "modelo").map((e) => e.tipo), ["inicio", "resumo", "fim"]);
});
