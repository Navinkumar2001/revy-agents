// O agente se apresenta pelo nome dele em todo modelo, nos dois motores.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { raizDoMotor } from "../comum/raizes.mjs";
import { notaDoNome } from "./nome-do-agente.mjs";

const PLUGIN = new URL("./plugin/index.js", import.meta.url).href;
function workspace(t) {
  const ws = mkdtempSync(join(tmpdir(), "nome-"));
  t.after(() => rmSync(ws, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  mkdirSync(join(ws, "config"), { recursive: true }); mkdirSync(join(ws, "estado-perfil"), { recursive: true });
  writeFileSync(join(ws, "config", "pessoas.json"), JSON.stringify({ ana: { dono: true, agentes: ["zeca-inventado"] } }));
  writeFileSync(join(ws, "config", "agentes.json"), JSON.stringify({ agentes: { "zeca-inventado": { nome: "Zeca Inventado", personagem: "bolota", faz: "Conta piada.", instrucoes: "Conte piadas.", modelo: "auto", criado: "2026-12-22" } } }));
  return ws;
}

test("a nota diz o nome do agente e proíbe se apresentar pelo modelo ou por identificador; sem nome no registro, nada quebra", (t) => {
  const ws = workspace(t);
  assert.match(notaDoNome(ws, "zeca-inventado"), /Meu nome é Zeca Inventado\./);
  assert.match(notaDoNome(ws, "revy"), /Meu nome é Revy\./);
  assert.match(notaDoNome(ws, undefined), /Meu nome é Revy\./);
  assert.match(notaDoNome(ws, "zeca-inventado"), /agent=.*model=/);
  assert.equal(notaDoNome(ws, "sumiu"), "");
});

test("no gateway a nota vai em todo turno, com o nome do agente da entrada", (t) => {
  const ws = workspace(t);
  const script = `
    const handlers = {};
    const { default: plugin } = await import(${JSON.stringify(PLUGIN)});
    plugin.register({ on(n, f) { (handlers[n] ??= []).push(f); }, logger: { error() {}, warn() {} } });
    await new Promise((r) => setTimeout(r, 3000));
    const saidas = [];
    for (const [agentId, canal] of [["ana", "explicit:c1"], ["ana--zeca-inventado", "explicit:c1"], ["ana--zeca-inventado", "telegram:direct:1"]]) {
      let texto = "";
      for (const f of handlers.before_prompt_build ?? []) { const x = await f({ prompt: "oi" }, { agentId, sessionKey: "agent:" + agentId + ":" + canal, sessionId: "c1" }); if (x?.appendSystemContext) texto += x.appendSystemContext; }
      saidas.push(texto);
    }
    console.log(JSON.stringify(saidas)); process.exit(0);`;
  const env = { ...process.env, BRAIN_MOTOR: raizDoMotor(), BRAIN_WORKSPACE: ws, OPENCLAW_STATE_DIR: join(ws, "estado-perfil") };
  delete env.BRAIN_RAIZ;
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", script], { env, encoding: "utf8", timeout: 30000 });
  assert.equal(r.status, 0, r.stderr);
  const [revy, zeca, zap] = JSON.parse(r.stdout.trim().split("\n").pop());
  assert.match(revy, /Meu nome é Revy\./); assert.match(zeca, /Meu nome é Zeca Inventado\./); assert.match(zap, /Meu nome é Zeca Inventado\./);
});
