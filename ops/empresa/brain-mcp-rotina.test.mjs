// propor_cron pelo servidor MCP de verdade: o agente da rotina vem de `entrada` (posta pelo gancho do gateway).
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { arquivoAgentes, arquivoCrons, arquivoPessoas } from "../comum/caminhos.mjs";

const SERVIDOR = join(dirname(fileURLToPath(import.meta.url)), "brain-mcp.mjs");

function raiz() {
  const r = mkdtempSync(join(tmpdir(), "brain-rotina-"));
  mkdirSync(join(r, "config"), { recursive: true });
  writeFileSync(arquivoPessoas(r), JSON.stringify({ gustavo: { dono: true }, maria: {} }));
  writeFileSync(arquivoAgentes(r), JSON.stringify({ agentes: { financas: { nome: "Financas", personagem: "financas", faz: "", instrucoes: "", modelo: "openclaw", contas: [] } } }));
  return r;
}

function chamar(t, r, args) {
  const p = spawn(process.execPath, [SERVIDOR], { env: { ...process.env, BRAIN_RAIZ: r, BRAIN_PESSOA: "gustavo" }, stdio: ["pipe", "pipe", "inherit"] });
  t.after(() => p.kill());
  const resposta = new Promise((ok) => p.stdout.once("data", (d) => ok(JSON.parse(String(d).split("\n")[0]))));
  p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "propor_cron", arguments: args } }) + "\n");
  return resposta.then((x) => ({ erro: x.result.isError, texto: x.result.content[0].text }));
}

test("propor_cron com a entrada de um agente grava a rotina nesse agente", async (t) => {
  const r = raiz();
  const x = await chamar(t, r, { horario: "0 8 * * 1-5", pedido: "resumir as contas", entrada: "gustavo--financas" });
  assert.equal(x.erro, false, x.texto);
  const [c] = JSON.parse(readFileSync(arquivoCrons(r), "utf8"));
  assert.equal(c.agente, "financas");
});

test("propor_cron com a entrada da Revy não grava agente", async (t) => {
  const r = raiz();
  const x = await chamar(t, r, { horario: "0 8 * * 1-5", pedido: "resumir as contas", entrada: "gustavo" });
  assert.equal(x.erro, false, x.texto);
  const [c] = JSON.parse(readFileSync(arquivoCrons(r), "utf8"));
  assert.equal(c.agente ?? undefined, undefined);
});

test("propor_cron com a entrada de outra pessoa dá erro", async (t) => {
  const r = raiz();
  const x = await chamar(t, r, { horario: "0 8 * * 1-5", pedido: "x", entrada: "maria--financas" });
  assert.equal(x.erro, true);
  assert.match(x.texto, /rotina de outra pessoa/);
});

function falar(t, r, env, msgs) {
  const p = spawn(process.execPath, [SERVIDOR], { env: { ...process.env, BRAIN_RAIZ: r, BRAIN_PESSOA: "gustavo", ...env }, stdio: ["pipe", "pipe", "inherit"] });
  t.after(() => p.kill());
  let buf = "";
  return new Promise((ok) => {
    const res = [];
    p.stdout.on("data", (d) => { buf += d; const l = buf.split("\n"); buf = l.pop(); for (const x of l) { res.push(JSON.parse(x)); if (res.length === msgs.length) ok(res); } });
    msgs.forEach((m, i) => p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: i + 1, ...m }) + "\n"));
  });
}

test("BRAIN_MCP_SO=rotina mostra só propor_cron e crons", async (t) => {
  const [x] = await falar(t, raiz(), { BRAIN_MCP_SO: "rotina" }, [{ method: "tools/list" }]);
  assert.deepEqual(x.result.tools.map((o) => o.name).sort(), ["crons", "propor_cron"]);
});

test("BRAIN_MCP_AGENTE do ambiente ganha do que o modelo manda", async (t) => {
  const r = raiz();
  const [x] = await falar(t, r, { BRAIN_MCP_SO: "rotina", BRAIN_MCP_AGENTE: "financas" }, [{ method: "tools/call", params: { name: "propor_cron", arguments: { horario: "0 8 * * 1-5", pedido: "resumir", agente: "revy", entrada: "gustavo" } } }]);
  assert.equal(x.result.isError, false, x.result.content[0].text);
  const [c] = JSON.parse(readFileSync(arquivoCrons(r), "utf8"));
  assert.equal(c.agente, "financas");
});
