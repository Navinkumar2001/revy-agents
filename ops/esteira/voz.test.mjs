import test from "node:test";
import assert from "node:assert/strict";
import { FASES, LI, LINHAS, comecoDaRapida } from "./voz.mjs";

test("linhas do servidor: singular, plural e sem prometer a volta quando o card travou", () => {
  assert.equal(LINHAS.testesFalharam(), "Um teste falhou. Voltei para arrumar.");
  assert.equal(LINHAS.testesFalharam(false), "Um teste falhou.");
  assert.equal(LINHAS.qaDevolveu(1), "O teste achou 1 problema. Voltei para arrumar.");
  assert.equal(LINHAS.qaDevolveu(2), "O teste achou 2 problemas. Voltei para arrumar.");
  assert.equal(LINHAS.reviewDevolveu(3, false), "A revisão achou 3 problemas.");
});

test("o começo da rápida usa o título sem a pontuação do fim", () => {
  assert.equal(comecoDaRapida("Troca o texto do botão."), "É uma tarefa rápida. Já vou fazer: Troca o texto do botão. Se não for isso, me fala.");
});

test("nenhum texto do servidor usa travessão nem passa de uma linha", () => {
  for (const x of [...Object.values(FASES), ...Object.values(LINHAS)]) {
    const texto = typeof x === "function" ? x(2, ["Azul"]) : x;
    assert.doesNotMatch(texto, /[—–\n]/, texto);
  }
});

test("linhas de quem leu: hora em BRT, com o dia quando não é hoje", () => {
  const agora = Date.parse("2026-12-13T15:00:00Z");
  assert.equal(LI.naFase(FASES.testes), "Li. Estou rodando os testes e já te respondo.");
  assert.equal(LI.noLimite(new Date("2026-12-13T17:10:00Z"), agora), "Li. Bati o limite de uso. Volto às 14:10 e já te respondo.");
  assert.equal(LI.noLimite(new Date("2026-12-14T13:00:00Z"), agora), "Li. Bati o limite de uso. Volto em 14/12 às 10:00 e já te respondo.");
});
