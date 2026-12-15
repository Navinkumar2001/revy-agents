// O plugin põe a regra de guardar como skill no prompt só nas conversas com a pessoa e só com o módulo ligado.
// Mesmo molde de entrada.test.mjs: um subprocesso registra o plugin com uma api de mentira.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { raizDoMotor } from "../../comum/raizes.mjs";
import { FRASE_OFERTA } from "../oferta-skill.mjs";
import { PREAMBULO } from "../../aprovacao/crons.mjs";

const PLUGIN = pathToFileURL(join(raizDoMotor(), "ops", "agente", "plugin", "index.js")).href;

function rodar(t, ctxs, { ligado = true, prompt = "" } = {}) {
  const ws = mkdtempSync(join(tmpdir(), "plugin-oferta-"));
  t.after(() => rmSync(ws, { recursive: true, force: true }));
  mkdirSync(join(ws, "config"), { recursive: true });
  mkdirSync(join(ws, "estado-perfil"), { recursive: true });
  writeFileSync(join(ws, "config", "pessoas.json"), JSON.stringify({ gustavo: { dono: true } }));
  if (ligado) writeFileSync(join(ws, "config", "cliente.json"), JSON.stringify({ modulos: { guardarSkill: true } }));
  const script = `
    const handlers = {};
    const api = { on(n, f) { (handlers[n] ??= []).push(f); }, logger: { error() {}, warn() {} } };
    const { default: plugin } = await import(${JSON.stringify(PLUGIN)});
    plugin.register(api);
    await new Promise((r) => setTimeout(r, 3000));
    const saidas = [];
    for (const ctx of ${JSON.stringify(ctxs)}) {
      let texto = "";
      for (const f of handlers.before_prompt_build ?? []) { const x = await f({ prompt: ${JSON.stringify(prompt)} }, ctx); if (x?.appendSystemContext) texto += x.appendSystemContext; }
      saidas.push(texto);
    }
    console.log(JSON.stringify(saidas));
    process.exit(0);`;
  const env = { ...process.env, BRAIN_MOTOR: raizDoMotor(), BRAIN_WORKSPACE: ws, OPENCLAW_STATE_DIR: join(ws, "estado-perfil") };
  delete env.BRAIN_RAIZ;
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", script], { env, encoding: "utf8", timeout: 30000 });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout.trim().split("\n").pop());
}

const painel = { agentId: "gustavo", sessionKey: "agent:gustavo:explicit:c1", sessionId: "c1" };
const agente = { agentId: "gustavo--financas", sessionKey: "agent:gustavo--financas:telegram:direct:1", sessionId: "s1" };

test("módulo ligado: o painel e o Telegram recebem a regra, com a ferramenta da pessoa", (t) => {
  const r = rodar(t, [painel, agente]);
  assert.ok(r[0].includes(FRASE_OFERTA) && r[0].includes("brain_gustavo__propor_skill"));
  assert.ok(r[1].includes("brain_gustavo__propor_skill"), "a pessoa da entrada, não o id cru");
  assert.ok(!r[1].includes("brain_gustavo--financas__"));
});

test("job, WhatsApp e módulo desligado não recebem a regra", (t) => {
  const r = rodar(t, [{ ...painel, jobId: "j" }, { agentId: "gustavo", sessionKey: "agent:gustavo:whatsapp:direct:+5511999999999", sessionId: "w" }]);
  assert.ok(!r[0].includes(FRASE_OFERTA));
  assert.ok(!r[1].includes(FRASE_OFERTA));
  const off = rodar(t, [painel], { ligado: false });
  assert.ok(!off[0].includes(FRASE_OFERTA));
});

test("reflexão, perfil de teste de skill e prompt de cron não recebem a regra", (t) => {
  const r = rodar(t, [
    { agentId: "reflexao", sessionKey: "agent:reflexao:explicit:r1", sessionId: "r1" },
    { agentId: "skills-dono-abcd", sessionKey: "agent:skills-dono-abcd:explicit:s1", sessionId: "s1" },
  ]);
  assert.ok(!r[0].includes(FRASE_OFERTA), "reflexão");
  assert.ok(!r[1].includes(FRASE_OFERTA), "skills-*");
  const cron = rodar(t, [painel], { prompt: PREAMBULO + "Lembrete: x" });
  assert.ok(!cron[0].includes(FRASE_OFERTA), "prompt com PREAMBULO");
});
