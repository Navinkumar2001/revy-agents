// Ganchos do plugin numa sessão do WhatsApp: nota de narração, anotação da forma do número e narração das
// etapas. Telegram e painel seguem o caminho de antes. Mesmo molde de raizes.test.mjs: um subprocesso registra o
// plugin com uma api de mentira que guarda os handlers por nome, e o transporte de envio é o arquivo falso.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { raizDoMotor } from "../../comum/raizes.mjs";

const PLUGIN = pathToFileURL(join(raizDoMotor(), "ops", "agente", "plugin", "index.js")).href;
const NUMERO = "+5551900000002";
const SEM_NONO = "+555100000002";

function montar(t, modulos = { whatsapp: true }) {
  const ws = mkdtempSync(join(tmpdir(), "plugin-zap-"));
  t.after(() => rmSync(ws, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  mkdirSync(join(ws, "config"), { recursive: true });
  mkdirSync(join(ws, "estado"), { recursive: true });
  mkdirSync(join(ws, "estado-perfil"), { recursive: true });
  writeFileSync(join(ws, "config", "cliente.json"), JSON.stringify({ modulos }));
  writeFileSync(join(ws, "config", "pessoas.json"), JSON.stringify({ bia: { numero: NUMERO } }));
  return { ws, estado: join(ws, "estado-perfil"), saida: join(ws, "estado", "zap.jsonl") };
}

// passos: [nome do gancho, ctx, ev?]. Devolve o primeiro resultado definido de cada passo.
function rodarPlugin({ ws, estado, saida }, passos) {
  const script = `
    const handlers = {};
    const api = { on(n, f) { (handlers[n] ??= []).push(f); }, logger: { error() {}, warn() {} } };
    const { default: plugin } = await import(${JSON.stringify(PLUGIN)});
    plugin.register(api);
    await new Promise((r) => setTimeout(r, 3000));
    const nomes = { contexto: "before_prompt_build" };
    const saidas = [];
    for (const [nome, ctx, ev] of ${JSON.stringify(passos)}) {
      let r;
      for (const f of handlers[nomes[nome] ?? nome] ?? []) { const x = await f(ev ?? {}, ctx); if (x !== undefined && r === undefined) r = x; }
      saidas.push(r ?? null);
    }
    await new Promise((r) => setTimeout(r, 300));
    console.log(JSON.stringify(saidas));
    process.exit(0);`;
  const env = { ...process.env, BRAIN_MOTOR: raizDoMotor(), BRAIN_WORKSPACE: ws, OPENCLAW_STATE_DIR: estado, BRAIN_WHATSAPP_SAIDA: saida };
  delete env.BRAIN_RAIZ;
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", script], { env, encoding: "utf8", timeout: 30000 });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout.trim().split("\n").pop());
}

const lerJson = (p) => JSON.parse(readFileSync(p, "utf8"));
const linhas = (p) => (existsSync(p) ? readFileSync(p, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
const zapCtx = { sessionKey: `agent:bia:whatsapp:direct:${NUMERO}`, agentId: "bia", runId: "r1" };
const fala = { lastAssistant: { content: [{ type: "text", text: "Vou ler a memória." }, { type: "toolCall" }] } };

test("turno do WhatsApp leva a nota de narração; Telegram e painel não", (t) => {
  const m = montar(t);
  const r = rodarPlugin(m, [
    ["contexto", { sessionKey: `agent:bia:whatsapp:direct:${NUMERO}`, workspaceDir: m.ws }],
    ["contexto", { sessionKey: "agent:bia:telegram:direct:1", workspaceDir: m.ws }],
    ["contexto", { sessionKey: "agent:bia:main", workspaceDir: m.ws }],
    ["contexto", { sessionKey: `agent:bia:whatsapp:direct:${NUMERO}`, jobId: "j1", workspaceDir: m.ws }],
  ]);
  assert.match(r[0]?.appendSystemContext ?? "", /Conversa pelo WhatsApp/);
  assert.doesNotMatch(r[1]?.appendSystemContext ?? "", /WhatsApp/);
  assert.doesNotMatch(r[2]?.appendSystemContext ?? "", /WhatsApp/);
  assert.doesNotMatch(r[3]?.appendSystemContext ?? "", /Conversa pelo WhatsApp/);
});

test("llm_input do WhatsApp anota a forma do número que chegou; do Telegram não", (t) => {
  const m = montar(t);
  rodarPlugin(m, [["llm_input", { sessionKey: "agent:bia:telegram:direct:1", senderId: SEM_NONO, agentId: "bia" }]]);
  assert.equal(existsSync(join(m.estado, "whatsapp-numeros.json")), false);
  rodarPlugin(m, [["llm_input", { sessionKey: `agent:bia:whatsapp:direct:${SEM_NONO}`, senderId: SEM_NONO, agentId: "bia" }]]);
  assert.deepEqual(lerJson(join(m.estado, "whatsapp-numeros.json")), { [NUMERO]: SEM_NONO });
});

test("narração: a linha escrita junto de uma tool sai pelo transporte do WhatsApp, uma vez", (t) => {
  const m = montar(t);
  rodarPlugin(m, [["llm_input", zapCtx], ["llm_output", zapCtx, fala], ["llm_output", zapCtx, fala], ["agent_end", zapCtx]]);
  assert.deepEqual(linhas(m.saida).map((l) => [l.chat, l.texto]), [[NUMERO, "Vou ler a memória."]]);
});

test("narração: Telegram e rotina não narram", (t) => {
  const m = montar(t);
  const tg = { sessionKey: "agent:bia:telegram:direct:1", agentId: "bia" };
  const rotina = { ...zapCtx, jobId: "j1" };
  rodarPlugin(m, [["llm_input", tg], ["llm_output", tg, fala], ["llm_input", rotina], ["llm_output", rotina, fala]]);
  assert.deepEqual(linhas(m.saida), []);
});

test("módulo desligado: sessão de Telegram passa pelos mesmos ganchos sem escrever nada do WhatsApp", (t) => {
  const m = montar(t, {});
  const tg = { sessionKey: "agent:bia:telegram:direct:1", senderId: "1", agentId: "bia" };
  rodarPlugin(m, [["contexto", { ...tg, workspaceDir: m.ws }], ["llm_input", tg], ["llm_output", tg, fala], ["agent_end", tg]]);
  assert.equal(existsSync(m.saida), false);
  assert.equal(existsSync(join(m.estado, "whatsapp-numeros.json")), false);
});

test("com a pessoa em inglês, a nota de narração do WhatsApp pede as etapas em inglês", (t) => {
  const m = montar(t);
  writeFileSync(join(m.ws, "config", "cliente.json"), JSON.stringify({ modulos: { whatsapp: true }, idioma: "en" }));
  const [r] = rodarPlugin(m, [["contexto", { sessionKey: `agent:bia--horta:whatsapp:direct:${NUMERO}`, agentId: "bia--horta", workspaceDir: m.ws }]]);
  assert.match(r.appendSystemContext, /Conversa pelo WhatsApp/); assert.match(r.appendSystemContext, /em inglês/); assert.doesNotMatch(r.appendSystemContext, /em português/);
});
