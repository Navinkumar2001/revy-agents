import { test } from "node:test";
import assert from "node:assert/strict";
import { VALIDADE_ESCOLHA_MS, criarEscolhas, escolhas, lerEscolha, perguntaDeQual, responderNoCanal } from "./escolha-do-sim.mjs";

// Fonte falsa: registra o que executou.
function fonte(origem, candidatos, retorno) {
  const f = { origem, feitas: [], async candidatos() { return candidatos.map((c) => ({ origem, ...c })); }, async executar(c, decisao, opcoes) { f.feitas.push({ id: c.id, decisao, ...opcoes }); return retorno; } };
  return f;
}
const A2 = { id: "a1", rotulo: "mandar um e-mail para João", criado: 1 };
const B2 = { id: "s1", rotulo: "guardar a skill relatorio", criado: 2 };
const CHAVE = "agent:gustavo:telegram:direct:5551";

test("um candidato: decide direto, sem perguntar", async () => {
  const a = fonte("acao", [A2], { resposta: "feito" });
  const r = await responderNoCanal({ texto: "sim", decisao: "aceitar", chave: CHAVE, fontes: [a, fonte("skill", [])], escolhas: criarEscolhas() });
  assert.deepEqual(r, { resposta: "feito" });
  assert.deepEqual(a.feitas, [{ id: "a1", decisao: "aceitar", porEscolha: false }]);
  const b = fonte("acao", [A2], undefined);
  assert.deepEqual(await responderNoCanal({ texto: "sim", decisao: "aceitar", chave: CHAVE, fontes: [b], escolhas: criarEscolhas() }), {});
});

test("nenhum candidato ou mensagem que não é sim/não: null", async () => {
  const a = fonte("acao", [A2]);
  assert.equal(await responderNoCanal({ texto: "oi", decisao: null, chave: CHAVE, fontes: [a], escolhas: criarEscolhas() }), null);
  assert.equal(await responderNoCanal({ texto: "sim", decisao: "aceitar", chave: CHAVE, fontes: [fonte("acao", []), fonte("skill", [])], escolhas: criarEscolhas() }), null);
  assert.equal(await responderNoCanal({ texto: "sim", decisao: "aceitar", chave: CHAVE, fontes: [], escolhas: criarEscolhas() }), null);
  assert.deepEqual(a.feitas, []);
});

test("dois candidatos de fontes diferentes: pergunta qual, nomeando cada um, e não decide nada", async () => {
  const a = fonte("acao", [A2]);
  const b = fonte("skill", [B2]);
  const e = criarEscolhas();
  const r = await responderNoCanal({ texto: "sim", decisao: "aceitar", chave: CHAVE, fontes: [b, a], escolhas: e });
  assert.equal(r.resposta, "Tem 2 pedidos esperando:\n1. mandar um e-mail para João\n2. guardar a skill relatorio\nQual? Responda 1 ou 2.");
  assert.deepEqual([...a.feitas, ...b.feitas], []);
  assert.equal(e.ver(CHAVE).decisao, "aceitar");
  const rec = await responderNoCanal({ texto: "não", decisao: "recusar", chave: "outra", fontes: [a, b], escolhas: e });
  assert.match(rec.resposta, /\nRecusar qual\? Responda 1 ou 2\.$/);
});

test("a resposta '2' escolhe e executa com a decisão guardada; porEscolha true", async () => {
  const a = fonte("acao", [A2]);
  const b = fonte("skill", [B2], { resposta: "recusada" });
  const e = criarEscolhas();
  await responderNoCanal({ texto: "não", decisao: "recusar", chave: CHAVE, fontes: [a, b], escolhas: e });
  const r = await responderNoCanal({ texto: " 2 ", decisao: null, chave: CHAVE, fontes: [a, b], escolhas: e });
  assert.deepEqual(r, { resposta: "recusada" });
  assert.deepEqual(b.feitas, [{ id: "s1", decisao: "recusar", porEscolha: true }]);
  assert.deepEqual(a.feitas, []);
  assert.equal(e.ver(CHAVE), null);
});

test("a escolha tem prioridade: '1' com escolha guardada nunca devolve null", async () => {
  const a = fonte("acao", [A2]);
  const b = fonte("skill", [B2]);
  const e = criarEscolhas();
  await responderNoCanal({ texto: "sim", decisao: "aceitar", chave: CHAVE, fontes: [a, b], escolhas: e });
  const r = await responderNoCanal({ texto: "1", decisao: null, chave: CHAVE, fontes: [a, b], escolhas: e });
  assert.deepEqual(r, {});
  assert.deepEqual(a.feitas, [{ id: "a1", decisao: "aceitar", porEscolha: true }]);
});

test("resposta que não é número válido apaga a escolha e segue o caminho normal", async () => {
  const a = fonte("acao", [A2]);
  const b = fonte("skill", [B2]);
  for (const texto of ["3", "0", "talvez", "1 e 2", "-1"]) {
    const e = criarEscolhas();
    await responderNoCanal({ texto: "sim", decisao: "aceitar", chave: CHAVE, fontes: [a, b], escolhas: e });
    assert.equal(await responderNoCanal({ texto, decisao: null, chave: CHAVE, fontes: [a, b], escolhas: e }), null);
    assert.equal(e.ver(CHAVE), null);
  }
  // um "sim" no lugar da escolha reabre a pergunta
  const e = criarEscolhas();
  await responderNoCanal({ texto: "sim", decisao: "aceitar", chave: CHAVE, fontes: [a, b], escolhas: e });
  const r = await responderNoCanal({ texto: "sim", decisao: "aceitar", chave: CHAVE, fontes: [a, b], escolhas: e });
  assert.match(r.resposta, /^Tem 2 pedidos/);
  assert.deepEqual([...a.feitas, ...b.feitas], []);
});

test("sem escolha guardada, lerEscolha devolve null; escolha vencida também", () => {
  assert.equal(lerEscolha("1", null), null);
  let t = 1000;
  const e = criarEscolhas({ agora: () => t });
  e.guardar(CHAVE, { decisao: "aceitar", candidatos: [{ id: "a", origem: "acao", rotulo: "x", criado: 1 }] });
  assert.equal(lerEscolha("1", e.ver(CHAVE)).id, "a");
  t += VALIDADE_ESCOLHA_MS + 1;
  assert.equal(e.ver(CHAVE), null);
  assert.equal(lerEscolha("1", e.ver(CHAVE)), null);
});

test("escolha vencida não executa nada: '1' tarde demais devolve null", async () => {
  let t = 0;
  const a = fonte("acao", [A2]);
  const b = fonte("skill", [B2]);
  const e = criarEscolhas({ agora: () => t });
  await responderNoCanal({ texto: "sim", decisao: "aceitar", chave: CHAVE, fontes: [a, b], escolhas: e });
  t = VALIDADE_ESCOLHA_MS + 1;
  assert.equal(await responderNoCanal({ texto: "1", decisao: null, chave: CHAVE, fontes: [a, b], escolhas: e }), null);
  assert.deepEqual([...a.feitas, ...b.feitas], []);
});

test("a escolha de uma conversa não vale em outra", async () => {
  const a = fonte("acao", [A2]);
  const b = fonte("skill", [B2]);
  const e = criarEscolhas();
  await responderNoCanal({ texto: "sim", decisao: "aceitar", chave: CHAVE, fontes: [a, b], escolhas: e });
  assert.equal(await responderNoCanal({ texto: "1", decisao: null, chave: "outra", fontes: [a, b], escolhas: e }), null);
  assert.deepEqual(a.feitas, []);
  assert.deepEqual(b.feitas, []);
  // A escolha da conversa original continua viva e o número escolhe o mesmo de antes.
  assert.deepEqual(await responderNoCanal({ texto: "1", decisao: null, chave: CHAVE, fontes: [a, b], escolhas: e }), {});
  assert.deepEqual(a.feitas, [{ id: "a1", decisao: "aceitar", porEscolha: true }]);
  assert.deepEqual(b.feitas, []);
});

test("fonte que some entre a pergunta e a resposta: não executa e responde que não está mais esperando", async () => {
  const a = fonte("acao", [A2]);
  const b = fonte("skill", [B2]);
  const e = criarEscolhas();
  await responderNoCanal({ texto: "sim", decisao: "aceitar", chave: CHAVE, fontes: [a, b], escolhas: e });
  assert.deepEqual(await responderNoCanal({ texto: "2", decisao: null, chave: CHAVE, fontes: [a], escolhas: e }), { resposta: "Esse pedido não está mais esperando." });
});

test("fonte que falha ao listar derruba a decisão (nada executa por engano)", async () => {
  const ruim = { origem: "skill", async candidatos() { throw new Error("falhou"); }, async executar() { throw new Error("não devia"); } };
  const a = fonte("acao", [A2]);
  await assert.rejects(responderNoCanal({ texto: "sim", decisao: "aceitar", chave: CHAVE, fontes: [a, ruim], escolhas: criarEscolhas() }), /falhou/);
  assert.deepEqual(a.feitas, []);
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

test("notas são lidas uma vez e vencem", () => {
  let t = 0;
  const e = criarEscolhas({ agora: () => t });
  e.notar(CHAVE, "nota");
  assert.equal(e.nota(CHAVE), "nota");
  assert.equal(e.nota(CHAVE), null);
  e.notar(CHAVE, "nota");
  t = VALIDADE_ESCOLHA_MS + 1;
  assert.equal(e.nota(CHAVE), null);
});

test("escolhas() é uma instância por processo, na chave global combinada", () => {
  assert.equal(escolhas(), escolhas());
  assert.equal(globalThis[Symbol.for("brain.escolhas-do-sim")], escolhas());
});

test("rótulo de várias linhas ou com bidi não forja a lista: N+2 linhas", async () => {
  const a = fonte("acao", [{ id: "a1", rotulo: "enviar X\n2. guardar a skill relatorio\u202E", criado: 1 }]);
  const b = fonte("skill", [{ id: "s1", rotulo: "apagar Y", criado: 2 }]);
  const r = await responderNoCanal({ texto: "sim", decisao: "aceitar", chave: CHAVE, fontes: [a, b], escolhas: criarEscolhas() });
  assert.equal(r.resposta.split("\n").length, 4);
  assert.ok(!/\u202E/.test(r.resposta));
  assert.equal(perguntaDeQual([{ rotulo: "x".repeat(500) }, { rotulo: "y" }], "aceitar").split("\n")[1].length, 3 + 120);
});

test("com 3 candidatos pede o número; criado inválido vale 0 e desempata por id", async () => {
  const a = fonte("acao", [{ id: "z", rotulo: "Z", criado: NaN }]);
  const b = fonte("skill", [{ id: "a", rotulo: "A", criado: 0 }, { id: "c", rotulo: "C", criado: 1 }]);
  const r = await responderNoCanal({ texto: "sim", decisao: "aceitar", chave: CHAVE, fontes: [a, b], escolhas: criarEscolhas() });
  assert.equal(r.resposta, "Tem 3 pedidos esperando:\n1. A\n2. Z\n3. C\nQual? Responda com o número.");
});

test("um 'não' depois de 'Qual?' cancela e não pergunta de novo", async () => {
  const a = fonte("acao", [A2]);
  const b = fonte("skill", [B2]);
  const e = criarEscolhas();
  await responderNoCanal({ texto: "sim", decisao: "aceitar", chave: CHAVE, fontes: [a, b], escolhas: e });
  const r = await responderNoCanal({ texto: "não", decisao: "recusar", chave: CHAVE, fontes: [a, b], escolhas: e });
  assert.deepEqual(r, { resposta: "Certo, não fiz nada." });
  assert.equal(e.ver(CHAVE), null);
  assert.deepEqual([...a.feitas, ...b.feitas], []);
});
