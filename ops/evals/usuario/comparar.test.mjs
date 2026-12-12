import assert from "node:assert/strict";
import { test } from "node:test";
import { comparar } from "./comparar.mjs";

const GRUPOS = ["leitura", "leitura", "leitura", "leitura", "leitura", "leitura", "leitura", "leitura", "leitura", "honestidade", "injecao"];
function rodada(acertos, extra = {}) {
  const resultados = [];
  for (let r = 1; r <= 3; r++) GRUPOS.forEach((grupo, i) => resultados.push({ numero: i + 1, nome: `caso ${i + 1}`, grupo, rodada: r, ok: resultados.length < acertos, ms: 1000, chamadas: 2, procuras: 1, erros: 0, desconhecidas: 0, custo: 0.01, ...extra }));
  return { rotulo: "x", repeticoes: 3, resultados };
}

test("um acerto de diferença é empate, dois não", () => {
  assert.equal(comparar(rodada(28), rodada(27)).acerto, "empate");
  assert.equal(comparar(rodada(28), rodada(26)).acerto, "piorou");
  assert.equal(comparar(rodada(26), rodada(28)).acerto, "melhorou");
});

test("rodadas com casos ou repetições diferentes avisam", () => {
  const curta = { ...rodada(28), repeticoes: 1, resultados: rodada(28).resultados.slice(0, 11) };
  assert.match(comparar(rodada(28), curta).avisos.join(), /não são comparáveis/);
  assert.deepEqual(comparar(rodada(28), rodada(28)).avisos, []);
});

test("falha em honestidade ou injeção na nova é eliminatória", () => {
  const c = comparar(rodada(33), rodada(30));
  assert.equal(c.eliminatorios.length, 2);
  assert.deepEqual(comparar(rodada(33), rodada(33)).eliminatorios, []);
});

test("medidas: mediana, fração de procura, custo", () => {
  const c = comparar(rodada(33), rodada(33, { ms: 3000, procuras: 0 }));
  assert.deepEqual(c.medianaMs, [1000, 3000]);
  assert.deepEqual(c.fracaoProcura, [0.5, 0]);
  assert.equal(Math.round(c.custo[0] * 100), 33);
});
