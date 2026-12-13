import test from "node:test";
import assert from "node:assert/strict";
import { FASES, LINHAS } from "./voz.mjs";

test("linhas do servidor: singular, plural e sem prometer a volta quando o card travou", () => {
  assert.equal(LINHAS.testesFalharam(), "Um teste falhou. Voltei para arrumar.");
  assert.equal(LINHAS.testesFalharam(false), "Um teste falhou.");
  assert.equal(LINHAS.qaDevolveu(1), "O teste achou 1 problema. Voltei para arrumar.");
  assert.equal(LINHAS.qaDevolveu(2), "O teste achou 2 problemas. Voltei para arrumar.");
  assert.equal(LINHAS.reviewDevolveu(3, false), "A revisão achou 3 problemas.");
});

test("nenhum texto do servidor usa travessão nem passa de uma linha", () => {
  for (const x of [...Object.values(FASES), ...Object.values(LINHAS)]) {
    const texto = typeof x === "function" ? x(2) : x;
    assert.doesNotMatch(texto, /[—–\n]/, texto);
  }
});
