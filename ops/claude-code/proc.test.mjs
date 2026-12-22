import test from "node:test";
import assert from "node:assert/strict";
import { executar } from "./proc.mjs";

const escrever = (n) => ["-e", `process.stdout.write("a".repeat(${n}) + "FIM")`];

test("executar: saída acima do teto de 4 MB volta marcada como cortada; abaixo dele, não", async () => {
  const grande = await executar(process.execPath, escrever(5_000_000));
  assert.equal(grande.status, 0);
  assert.equal(grande.cortado, true);
  assert.ok(!grande.stdout.endsWith("FIM"));
  const pequena = await executar(process.execPath, escrever(10));
  assert.equal(pequena.cortado, undefined);
  assert.equal(pequena.stdout, "a".repeat(10) + "FIM");
});

test("executar com `fim`: guarda só os últimos caracteres da saída", async () => {
  const r = await executar(process.execPath, escrever(5_000_000), { fim: 100 });
  assert.equal(r.stdout.length, 100);
  assert.ok(r.stdout.endsWith("aFIM"));
  assert.equal(r.cortado, undefined);
});

// 21 dez 2026: o Parar do dono mata o comando e os filhos dele (os testes do brain sobem outros node).
test("executar com `sinal`: o abort mata a árvore do comando e volta abortado", async () => {
  const parar = new AbortController();
  const neto = `require("child_process").spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], { stdio: "ignore" }); setTimeout(() => {}, 60000); console.log("subiu")`;
  const inicio = Date.now();
  const p = executar(process.execPath, ["-e", neto], { sinal: parar.signal, tempo: 60_000 });
  setTimeout(() => parar.abort(), 400);
  const r = await p;
  assert.equal(r.abortado, true); assert.equal(r.status, null);
  assert.ok(Date.now() - inicio < 15_000, "não espera o comando terminar");
  assert.deepEqual(await executar(process.execPath, ["-e", "1"], { sinal: parar.signal }), { status: null, stdout: "", stderr: "", abortado: true });
});
