// O plugin lê o agentId do gateway como entrada (pessoa ou pessoa--agente): as regras de pessoa valem para a pessoa.
// Mesmo molde de whatsapp.test.mjs: um subprocesso registra o plugin com uma api de mentira.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { raizDoMotor } from "../../comum/raizes.mjs";

const PLUGIN = pathToFileURL(join(raizDoMotor(), "ops", "agente", "plugin", "index.js")).href;

function rodar(t, passos, agentes) {
  const ws = mkdtempSync(join(tmpdir(), "plugin-entrada-"));
  t.after(() => rmSync(ws, { recursive: true, force: true }));
  mkdirSync(join(ws, "config"), { recursive: true });
  mkdirSync(join(ws, "estado-perfil"), { recursive: true });
  writeFileSync(join(ws, "config", "pessoas.json"), JSON.stringify({ gustavo: { dono: true }, bia: {} }));
  if (agentes) writeFileSync(join(ws, "config", "agentes.json"), JSON.stringify({ agentes }));
  const script = `
    const handlers = {};
    const api = { on(n, f) { (handlers[n] ??= []).push(f); }, logger: { error() {}, warn() {} } };
    const { default: plugin } = await import(${JSON.stringify(PLUGIN)});
    plugin.register(api);
    await new Promise((r) => setTimeout(r, 3000));
    const saidas = [];
    for (const [nome, ctx, ev] of ${JSON.stringify(passos)}) {
      let r;
      for (const f of handlers[nome] ?? []) { const x = await f(ev ?? {}, ctx); if (x !== undefined && r === undefined) r = x; }
      saidas.push(r ?? null);
    }
    console.log(JSON.stringify(saidas));
    process.exit(0);`;
  const env = { ...process.env, BRAIN_MOTOR: raizDoMotor(), BRAIN_WORKSPACE: ws, OPENCLAW_STATE_DIR: join(ws, "estado-perfil") };
  delete env.BRAIN_RAIZ;
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", script], { env, encoding: "utf8", timeout: 30000 });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout.trim().split("\n").pop());
}

test("permissões: o agente de uma pessoa sem liberação é barrado como a pessoa, não passa por 'fora do registro'", (t) => {
  const tool = { toolName: "composio__GMAIL_SEND_EMAIL", params: {} };
  const r = rodar(t, [
    ["before_tool_call", { agentId: "bia", runId: "r1" }, tool],
    ["before_tool_call", { agentId: "bia--financas", runId: "r2" }, tool],
    ["before_tool_call", { agentId: "gustavo--financas", runId: "r3" }, { toolName: "brain__listar", params: {} }],
  ]);
  assert.match(r[0]?.blockReason ?? "", /^@bia não tem liberação/);
  assert.match(r[1]?.blockReason ?? "", /^@bia não tem liberação/);
  assert.equal(r[2], null);
});

test("Telegram: a entrada de um agente com esteira recebe a nota que aponta para o painel", (t) => {
  const antes = process.env.PAINEL_DOMINIO;
  process.env.PAINEL_DOMINIO = "painel.exemplo.com";
  t.after(() => { if (antes === undefined) delete process.env.PAINEL_DOMINIO; else process.env.PAINEL_DOMINIO = antes; });
  const r = rodar(t, [
    ["before_prompt_build", { agentId: "dono--dev", channel: "telegram", sessionKey: "agent:dono--dev:telegram:direct:1" }],
    ["before_prompt_build", { agentId: "dono--financas", channel: "telegram", sessionKey: "agent:dono--financas:telegram:direct:1" }],
    ["before_prompt_build", { agentId: "dono--dev", channel: "webchat" }],
  ], { dev: { nome: "Dev", personagem: "financas", faz: "", instrucoes: "", contas: [], esteira: {} }, financas: { nome: "Finanças", personagem: "financas", faz: "", instrucoes: "", contas: [] } });
  assert.match(r[0]?.appendSystemContext ?? "", /https:\/\/painel\.exemplo\.com\/conversa\?agente=dev/);
  assert.equal(r[1], null);
  assert.equal(r[2], null);
});
