// Casos extras do módulo comum (escolha-do-sim.mjs) que a rotina por evento usa: ordem da lista e escolha presa à conversa.
// Ficam fora de escolha-do-sim.test.mjs, que é cópia exata da branch de guardar como skill.
import { test } from "node:test";
import assert from "node:assert/strict";
import { criarEscolhas, responderNoCanal } from "./escolha-do-sim.mjs";

function fonte(origem, candidatos) {
  const f = { origem, feitas: [], async candidatos() { return candidatos.map((c) => ({ origem, ...c })); }, async executar(c, decisao, opcoes) { f.feitas.push({ id: c.id, decisao, ...opcoes }); } };
  return f;
}
const CHAVE = "agent:dono1:telegram:direct:5551";

test("a escolha de outra conversa não gasta a desta: o número aqui ainda escolhe", async () => {
  const a = fonte("acao", [{ id: "a1", rotulo: "um", criado: 1 }]);
  const b = fonte("skill", [{ id: "s1", rotulo: "dois", criado: 2 }]);
  const e = criarEscolhas();
  await responderNoCanal({ texto: "sim", decisao: "aceitar", chave: CHAVE, fontes: [a, b], escolhas: e });
  assert.equal(await responderNoCanal({ texto: "1", decisao: null, chave: "outra", fontes: [a, b], escolhas: e }), null);
  assert.deepEqual([...a.feitas, ...b.feitas], []);
  assert.deepEqual(await responderNoCanal({ texto: "1", decisao: null, chave: CHAVE, fontes: [a, b], escolhas: e }), {});
  assert.deepEqual(a.feitas, [{ id: "a1", decisao: "aceitar", porEscolha: true }]);
  assert.deepEqual(b.feitas, []);
});

test("candidatos empatados em 'criado' ordenam por id, não pela ordem das fontes; o número escolhe o da lista", async () => {
  const a = fonte("acao", [{ id: "x", rotulo: "um", criado: 5 }]);
  const b = fonte("skill", [{ id: "w", rotulo: "dois", criado: 5 }]);
  const e = criarEscolhas();
  const r = await responderNoCanal({ texto: "sim", decisao: "aceitar", chave: CHAVE, fontes: [a, b], escolhas: e });
  assert.equal(r.resposta, "Tem 2 pedidos esperando:\n1. dois\n2. um\nQual? Responda 1 ou 2.");
  await responderNoCanal({ texto: "1", decisao: null, chave: CHAVE, fontes: [a, b], escolhas: e });
  assert.deepEqual(b.feitas, [{ id: "w", decisao: "aceitar", porEscolha: true }]);
  assert.deepEqual(a.feitas, []);
});

test("com 3 candidatos pede o número; criado inválido vale 0 e desempata por id", async () => {
  const a = fonte("acao", [{ id: "z", rotulo: "Z", criado: NaN }]);
  const b = fonte("skill", [{ id: "a", rotulo: "A", criado: 0 }, { id: "c", rotulo: "C", criado: 1 }]);
  const r = await responderNoCanal({ texto: "sim", decisao: "aceitar", chave: CHAVE, fontes: [a, b], escolhas: criarEscolhas() });
  assert.equal(r.resposta, "Tem 3 pedidos esperando:\n1. A\n2. Z\n3. C\nQual? Responda com o número.");
});
