import { spawn } from "node:child_process";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createInterface } from "node:readline";
import { join } from "node:path";

function abrirTimesheet(dados) {
  const processo = spawn(process.execPath, [join(import.meta.dirname, "skills-timesheet-falso.mjs")], {
    env: { ...process.env, BRAIN_SKILLS_TIMESHEET: JSON.stringify(dados) },
    stdio: ["pipe", "pipe", "pipe"],
  });
  const pendentes = new Map();
  let proximo = 0;
  let stderr = "";
  processo.stderr.on("data", (parte) => { stderr += parte; });
  createInterface({ input: processo.stdout }).on("line", (linha) => {
    const msg = JSON.parse(linha);
    const p = pendentes.get(msg.id);
    if (!p) return;
    pendentes.delete(msg.id);
    p.resolve(msg);
  });
  processo.on("exit", (codigo) => {
    for (const p of pendentes.values()) p.reject(new Error(`timesheet falso saiu ${codigo}: ${stderr}`));
    pendentes.clear();
  });
  return {
    pedir(method, params = {}) {
      const id = ++proximo;
      return new Promise((resolve, reject) => {
        pendentes.set(id, { resolve, reject });
        processo.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
      });
    },
    fechar() { processo.kill(); },
  };
}

test("timesheet falso expõe só leituras e devolve o fixture do caso", async (t) => {
  const dados = { eu: { historico: [{ data: "hoje", horas: 8 }] }, agenda: { eventos: [] } };
  const servidor = abrirTimesheet(dados);
  t.after(() => servidor.fechar());

  await servidor.pedir("initialize", { protocolVersion: "2025-06-18" });
  const lista = await servidor.pedir("tools/list");
  const nomes = lista.result.tools.map((tool) => tool.name);
  assert.ok(nomes.includes("eu"));
  assert.ok(nomes.includes("agenda"));
  assert.ok(!nomes.includes("lancar_horas"));
  assert.ok(!nomes.includes("apagar"));

  const chamada = await servidor.pedir("tools/call", { name: "eu", arguments: { consulta: "historico" } });
  assert.deepEqual(JSON.parse(chamada.result.content[0].text), dados.eu);
  assert.equal(chamada.result.isError, false);

  const efeito = await servidor.pedir("tools/call", { name: "lancar_horas", arguments: {} });
  assert.equal(efeito.result.isError, true);
});

test("timesheet falso transforma { erro } em falha de tool", async (t) => {
  const servidor = abrirTimesheet({ eu: { erro: "timeout no timesheet" } });
  t.after(() => servidor.fechar());
  await servidor.pedir("initialize", { protocolVersion: "2025-06-18" });
  const chamada = await servidor.pedir("tools/call", { name: "eu", arguments: {} });
  assert.equal(chamada.result.isError, true);
  assert.match(chamada.result.content[0].text, /timeout/);
});
