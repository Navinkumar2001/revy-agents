import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { comQueda, integracoesFora } from "./quedas.mjs";

const novaRaiz = () => mkdtempSync(join(tmpdir(), "quedas-"));

test("falha marca, sucesso limpa, erro da ferramenta não conta", async () => {
  const raiz = novaRaiz();
  let modo = "cai", t = 1000;
  const chamar = comQueda(async () => { if (modo === "cai") throw new Error("rede"); return { isError: modo === "ferramenta" }; }, { raiz, nome: "composio", apps: ["gmail"], agora: () => t });
  await assert.rejects(chamar("X", {}), /rede/);
  t = 2000; await assert.rejects(chamar("X", {}));
  assert.deepEqual(integracoesFora(raiz, { agora: 2000 }), [{ nome: "composio", apps: ["gmail"], desde: 1000 }]);
  modo = "ferramenta"; await chamar("X", {});
  assert.deepEqual(integracoesFora(raiz, { agora: 2000 }), []);
});

test("o aviso vence em 15 minutos", async () => {
  const raiz = novaRaiz();
  const chamar = comQueda(async () => { throw new Error("rede"); }, { raiz, nome: "composio", apps: ["gmail"], agora: () => 0 });
  await assert.rejects(chamar("X", {}));
  assert.equal(integracoesFora(raiz, { agora: 15 * 60_000 }).length, 1);
  assert.equal(integracoesFora(raiz, { agora: 15 * 60_000 + 1 }).length, 0);
});

test("pasta ausente ou arquivo corrompido: nenhuma queda, sem erro", () => {
  const raiz = novaRaiz();
  assert.deepEqual(integracoesFora(join(raiz, "nao-existe")), []);
  mkdirSync(join(raiz, "estado", "quedas"), { recursive: true });
  writeFileSync(join(raiz, "estado", "quedas", "x.json"), "{quebrado");
  assert.deepEqual(integracoesFora(raiz), []);
});
