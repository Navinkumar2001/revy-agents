import test from "node:test";
import assert from "node:assert/strict";
import { GB } from "./recursos.mjs";
import { arquivoEmComum, arquivosDoPlano, cabeOutroCard, cardDaEspera, motivoDaEspera, tetoDeCards } from "./lugar.mjs";

test("tetoDeCards: 1 na VPS de 8 GB, até o teto num PC de 32 GB; poucos núcleos ou sem medida, 1", () => {
  const maquina = (gb, nucleos) => ({ total: gb * GB, nucleos });
  assert.equal(tetoDeCards(maquina(7.6, 4), 3), 1);
  assert.equal(tetoDeCards(maquina(15.6, 8), 3), 2);
  assert.equal(tetoDeCards(maquina(31.7, 16), 3), 3);
  assert.equal(tetoDeCards(maquina(31.7, 16), 2), 2);
  assert.equal(tetoDeCards(maquina(31.7, 16), 1), 1);
  assert.equal(tetoDeCards(maquina(31.7, 2), 3), 1);
  assert.equal(tetoDeCards(maquina(2, 1), 3), 1);
  assert.equal(tetoDeCards(null, 3), 1);
  assert.equal(tetoDeCards({ total: 32 * GB }, 3), 1);
});

test("cabeOutroCard: pede memória livre agora, com a reserva, e a CPU com folga; sem medida, não cabe", () => {
  assert.equal(cabeOutroCard({ livre: 5 * GB, cpu: 0.3 }), true);
  assert.equal(cabeOutroCard({ livre: 4.9 * GB, cpu: 0.3 }), false);
  assert.equal(cabeOutroCard({ livre: 20 * GB, cpu: 0.95 }), false);
  assert.equal(cabeOutroCard({ livre: 20 * GB, cpu: null }), false);
  assert.equal(cabeOutroCard(null), false);
});

test("arquivosDoPlano: caminhos no texto e nomes soltos entre crases; endereço da web, versão e fração não entram", () => {
  const plano = "Mexe em `ops/esteira/config.mjs` e ./site/publico/conversa.js (ver src/app/[id]/page.tsx). Atualiza `package.json`.\nVer https://x.com/a/b.html, e/ou 1/2, versão 1.2.3, Node.js.";
  assert.deepEqual(arquivosDoPlano(plano).sort(), ["ops/esteira/config.mjs", "package.json", "site/publico/conversa.js", "src/app/[id]/page.tsx"]);
  assert.deepEqual(arquivosDoPlano("site\\publico\\a.css"), ["site/publico/a.css"]);
  assert.deepEqual(arquivosDoPlano(null), []);
});

test("arquivoEmComum: igual, ou o fim do caminho; nome solto não casa com o de uma pasta", () => {
  assert.equal(arquivoEmComum(["a/b.js", "ops/x/c.mjs"], ["x/c.mjs"]), "ops/x/c.mjs");
  assert.equal(arquivoEmComum(["package.json"], ["package.json"]), "package.json");
  assert.equal(arquivoEmComum(["index.js"], ["src/index.js"]), null);
  assert.equal(arquivoEmComum(["a/bc.js"], ["c.js", "a/b.js"]), null);
  assert.equal(arquivoEmComum([], ["a.js"]), null);
});

test("o motivo da espera diz qual é o outro card", () => {
  assert.equal(cardDaEspera(motivoDaEspera(12)), 12);
  for (const m of [null, "limite da conta pessoal", "Review: achado R1 bloqueante"]) assert.equal(cardDaEspera(m), null);
});
