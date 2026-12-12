import assert from "node:assert/strict";
import { test } from "node:test";
import { spawn } from "node:child_process";
import { rmSync } from "node:fs";
import net from "node:net";
import { conferirAmbiente, prepararConfig, garantirPortaLivre, comFilhos } from "./rodar.mjs";

test("recusa banco de verdade e banco ausente", () => {
  assert.throws(() => conferirAmbiente({ OPENCODE_API_KEY: "x" }), /BRAIN_DB_URL_TESTE/);
  assert.throws(() => conferirAmbiente({ OPENCODE_API_KEY: "x", BRAIN_DB_URL: "a", BRAIN_DB_URL_TESTE: "a" }), /mesmo banco/);
  assert.throws(() => conferirAmbiente({ BRAIN_DB_URL_TESTE: "a" }), /OPENCODE_API_KEY/);
  assert.doesNotThrow(() => conferirAmbiente({ OPENCODE_API_KEY: "x", BRAIN_DB_URL: "a", BRAIN_DB_URL_TESTE: "b" }));
});

test("a config de teste muda só a porta e os caminhos do motor", () => {
  const c = prepararConfig({ gateway: { port: 18789 }, plugins: { load: { paths: ["${BRAIN_MOTOR}/p"] } } }, { motor: "/m", porta: 18795 });
  assert.deepEqual(c, { gateway: { port: 18795 }, plugins: { load: { paths: ["/m/p"] } } });
});

test("porta ocupada: erro que diz a porta, sem matar ninguém", async (t) => {
  const srv = net.createServer();
  await new Promise((ok) => srv.listen(0, "127.0.0.1", ok));
  t.after(() => srv.close());
  const porta = srv.address().port;
  await assert.rejects(garantirPortaLivre(porta), new RegExp(String(porta)));
  assert.ok(srv.listening);
});

test("falha no meio termina com o filho morto", async () => {
  let filho;
  await assert.rejects(comFilhos(async (registrar) => {
    filho = registrar(spawn(process.execPath, ["-e", "setInterval(()=>{},1000)"], { stdio: "ignore" }));
    await new Promise((ok) => setTimeout(ok, 100));
    throw new Error("quebrou no meio");
  }), /quebrou no meio/);
  await new Promise((ok) => (filho.exitCode !== null || filho.signalCode ? ok() : filho.once("exit", ok)));
  assert.ok(filho.exitCode !== null || filho.signalCode);
});

test("custo: costUsd quando há; senão as partes a preço de lista", async () => {
  const { custoDe } = await import("./rodar.mjs");
  assert.equal(custoDe({ costUsd: 0.5, usage: { cost: { input: 1 } } }), 0.5);
  assert.equal(Number(custoDe({ costUsd: 0, usage: { cost: { total: 0, totalOrigin: "x", input: 0.001, output: 0.002 } } }).toFixed(6)), 0.003);
  assert.equal(custoDe({}), 0);
});

test("Ctrl+C: apaga a pasta temporária, mata os filhos e sai com 130", async (t) => {
  const { mkdtempSync, existsSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const pasta = mkdtempSync(join(tmpdir(), "rodar-sinal-"));
  let saiu = null, filho;
  const fim = comFilhos(async (registrar, aoInterromper) => {
    filho = registrar(spawn(process.execPath, ["-e", "setInterval(()=>{},1000)"], { stdio: "ignore" }));
    aoInterromper(() => rmSync(pasta, { recursive: true, force: true }));
    await new Promise((ok) => setTimeout(ok, 150));
    process.emit("SIGINT");
    await new Promise((ok) => setTimeout(ok, 150));
  }, { sair: (codigo) => { saiu = codigo; } });
  await fim;
  assert.equal(saiu, 130);
  assert.equal(existsSync(pasta), false);
  await new Promise((ok) => (filho.exitCode !== null || filho.signalCode ? ok() : filho.once("exit", ok)));
  assert.ok(filho.exitCode !== null || filho.signalCode);
});
