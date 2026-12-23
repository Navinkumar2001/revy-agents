import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:net";
import { portaDoGateway, portaLivre, primeiraLivre, urlDoPainel } from "./portas.mjs";

test("portaDoGateway: BRAIN_GATEWAY_PORTA válida, senão 18789", () => {
  assert.equal(portaDoGateway({ BRAIN_GATEWAY_PORTA: "18801" }), 18801);
  for (const v of [undefined, "", "abc", "80", "70000", "18801.5"]) assert.equal(portaDoGateway({ BRAIN_GATEWAY_PORTA: v }), 18789);
});
test("primeiraLivre pula as ocupadas e as já escolhidas", async () => {
  const ocupadas = new Set([18800, 18801]);
  assert.equal(await primeiraLivre(18800, { livre: async (p) => !ocupadas.has(p) }), 18802);
  assert.equal(await primeiraLivre(18800, { livre: async (p) => !ocupadas.has(p), evitar: [18802] }), 18803);
  await assert.rejects(primeiraLivre(9000, { livre: async () => false, limite: 3 }), /sem porta livre de 9000 a 9002/);
});
test("portaLivre vê uma porta ocupada de verdade", async (t) => {
  const s = createServer(); await new Promise((r) => s.listen(0, "127.0.0.1", r)); t.after(() => s.close());
  assert.equal(await portaLivre(s.address().port), false);
});
test("urlDoPainel: a porta e o endereço onde o painel escuta; aberto para a rede, fala pelo loopback", () => {
  assert.equal(urlDoPainel({}), "http://127.0.0.1:8787/");
  assert.equal(urlDoPainel({ PAINEL_PORT: "9001", PAINEL_HOST: "0.0.0.0" }), "http://127.0.0.1:9001/");
  assert.equal(urlDoPainel({ PAINEL_HOST: "192.168.0.7" }), "http://192.168.0.7:8787/");
  assert.equal(urlDoPainel({ PAINEL_HOST: "::" }), "http://[::1]:8787/");
});
