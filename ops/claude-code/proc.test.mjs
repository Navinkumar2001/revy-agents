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
