// Um "sim" falado não aprova nada. O gancho de resposta de aprovação só age em conversa de canal de texto (Telegram);
// a consulta de voz entra pela sessão explícita do painel, e quem decide é o botão do cartão. O plugin não muda: este
// teste trava a regra para quem mexer depois. Mesmo molde de whatsapp.test.mjs: subprocesso com uma api de mentira.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { raizDoMotor } from "../../comum/raizes.mjs";

const PLUGIN = pathToFileURL(join(raizDoMotor(), "ops", "agente", "plugin", "index.js")).href;
const CONVERSA = "11111111-2222-3333-4444-555555555555";
const AVISO = /resposta de aprovação não foi lida/;

// Ambiente explícito: sem BRAIN_DB_URL, o registro do plugin não tem banco.
function rodar(t, contextos) {
  const ws = mkdtempSync(join(tmpdir(), "plugin-voz-"));
  t.after(() => rmSync(ws, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  mkdirSync(join(ws, "config"), { recursive: true });
  mkdirSync(join(ws, "estado"), { recursive: true });
  mkdirSync(join(ws, "estado-perfil"), { recursive: true });
  writeFileSync(join(ws, "config", "cliente.json"), JSON.stringify({ modulos: { voz: true } }));
  writeFileSync(join(ws, "config", "pessoas.json"), JSON.stringify({ ana: { dono: true, telegram: { id: 990000000001 } } }));
  const script = `
    const handlers = {};
    const avisos = [];
    const api = { on(n, f) { (handlers[n] ??= []).push(f); }, logger: { error() {}, warn(m) { avisos.push(String(m)); } } };
    const { default: plugin } = await import(${JSON.stringify(PLUGIN)});
    plugin.register(api);
    await new Promise((r) => setTimeout(r, 3000));
    const saidas = [];
    for (const ctx of ${JSON.stringify(contextos)}) {
      const antes = avisos.length;
      let r;
      for (const f of handlers.before_agent_reply ?? []) { const x = await f({ cleanedBody: "sim" }, ctx); if (x !== undefined && r === undefined) r = x; }
      saidas.push({ resultado: r ?? null, avisos: avisos.slice(antes) });
    }
    console.log(JSON.stringify(saidas));
    process.exit(0);`;
  const env = {
    PATH: process.env.PATH, HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE, SYSTEMROOT: process.env.SYSTEMROOT,
    BRAIN_MOTOR: raizDoMotor(), BRAIN_WORKSPACE: ws, OPENCLAW_STATE_DIR: join(ws, "estado-perfil"),
  };
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", script], { env, encoding: "utf8", timeout: 30000 });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout.trim().split("\n").pop());
}

test("um sim na consulta de voz não chega ao ramo de aprovação; o mesmo sim no Telegram chega", (t) => {
  const chave = `agent:ana:explicit:${CONVERSA}`;
  const [a, b, c, d, controle] = rodar(t, [
    { agentId: "ana", sessionKey: chave },
    { agentId: "ana", sessionKey: chave, messageProvider: "webchat" },
    { agentId: "ana", sessionKey: chave, messageProvider: "talk" },
    { agentId: "ana", sessionKey: chave, channel: "voice" },
    { agentId: "ana", sessionKey: "agent:ana:telegram:direct:990000000001" },
  ]);
  for (const [i, x] of [a, b, c, d].entries()) {
    assert.equal(x.resultado, null, `forma ${i}`);
    assert.deepEqual(x.avisos.filter((m) => AVISO.test(m)), [], `forma ${i} tocou no registro`);
  }
  assert.equal(controle.avisos.filter((m) => AVISO.test(m)).length, 1, "o controle entra no ramo de decisão");
});
