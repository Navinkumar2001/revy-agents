import { test } from "node:test";
import assert from "node:assert/strict";
import { filaEmMemoria, filaNoBanco } from "./fila.mjs";
import * as C from "./constantes.mjs";
import { GUARDA_MS } from "../aprovacao/aprovacao.mjs";
import { bancoDeTeste, semBanco } from "../testes/banco-teste.mjs";

const item = (id, extra = {}) => ({ id, titulo: `PR ${id}`, ...extra });

const casos = {
  "anotarEntrega junta campos em dados.entrega e proximo devolve": async (f) => {
    await f.registrar("r1", [item("a", { x: 1 })], { estado: "fila", agora: 1 });
    assert.equal(await f.anotarEntrega("r1", "a", { manual: true }), true);
    assert.equal(await f.anotarEntrega("r1", "a", { outro: 2 }), true);
    assert.deepEqual((await f.proximo(["r1"], 5)).dados, { id: "a", titulo: "PR a", x: 1, entrega: { manual: true, outro: 2 } });
    assert.equal(await f.anotarEntrega("r1", "nao-tem", { manual: true }), false);
  },
  "registrar devolve só os ids novos": async (f) => {
    assert.deepEqual(await f.registrar("r1", [item("a"), item("b")], { estado: "fila", agora: 1 }), ["a", "b"]);
    assert.deepEqual(await f.registrar("r1", [item("b"), item("c")], { estado: "fila", agora: 2 }), ["c"]);
    assert.deepEqual(await f.registrar("r2", [item("b")], { estado: "fila", agora: 3 }), ["b"]);
  },
  "registrar com limite insere só os primeiros ainda inexistentes, na ordem recebida": async (f) => {
    await f.registrar("r1", [item("a")], { estado: "fila", agora: 1 });
    assert.deepEqual(await f.registrar("r1", [item("a"), item("b"), item("c"), item("d")], { estado: "fila", agora: 2, limite: 2 }), ["b", "c"]);
    // o que ficou de fora não foi visto: entra na consulta seguinte
    assert.deepEqual(await f.registrar("r1", [item("a"), item("b"), item("c"), item("d")], { estado: "fila", agora: 3, limite: 2 }), ["d"]);
  },
  "antes não roda até liberarAntes": async (f) => {
    await f.registrar("r1", [item("a")], { estado: "antes", agora: 1 });
    assert.equal(await f.proximo(["r1"], 5), null);
    assert.equal(await f.liberarAntes("r1", { chegou: 1 }), 1);
    assert.equal((await f.proximo(["r1"], 5)).item, "a");
    assert.equal(await f.liberarAntes("r1", { chegou: 1 }), 0);
  },
  "liberarAntes solta só o lote da base pedida": async (f) => {
    await f.registrar("r1", [item("velho")], { estado: "antes", agora: 1 });
    await f.registrar("r1", [item("novo")], { estado: "antes", agora: 9 });
    assert.equal(await f.liberarAntes("r1", { chegou: 9 }), 1);
    assert.equal((await f.proximo(["r1"], 20)).item, "novo");
    await f.tomar("r1", "novo", 20); await f.concluir("r1", "novo", { estado: "feito", agora: 21 });
    assert.equal(await f.proximo(["r1"], 30), null);
  },
  "proximo devolve o mais antigo, o Item em dados e só das rotinas pedidas": async (f) => {
    await f.registrar("r1", [item("novo", { x: 1 })], { estado: "fila", agora: 20 });
    await f.registrar("r1", [item("velho", { x: 2 })], { estado: "fila", agora: 10 });
    await f.registrar("r2", [item("outra")], { estado: "fila", agora: 5 });
    const p = await f.proximo(["r1"], 30);
    assert.equal(p.item, "velho");
    assert.equal(p.rotina, "r1");
    assert.deepEqual(p.dados, item("velho", { x: 2 }));
    assert.equal(p.chegou, 10);
    assert.equal(p.tentativas, 0);
    assert.equal(p.avisadoEspera, false);
    assert.equal(p.avisadoLimite, false);
    assert.equal(await f.proximo([], 30), null);
  },
  "tomar é de um só e conta a tentativa": async (f) => {
    await f.registrar("r1", [item("a")], { estado: "fila", agora: 1 });
    assert.equal(await f.tomar("r1", "a", 2), true);
    assert.equal(await f.tomar("r1", "a", 3), false);
    assert.equal(await f.proximo(["r1"], 5), null);
    await f.devolverRodando({ rotinas: ["r1"] });
    assert.equal((await f.proximo(["r1"], 5)).tentativas, 1);
    await f.tomar("r1", "a", 6);
    await f.devolverRodando({ rotinas: ["r1"] });
    assert.equal((await f.proximo(["r1"], 7)).tentativas, 2);
  },
  "adiar segura até retomarEm": async (f) => {
    await f.registrar("r1", [item("a")], { estado: "fila", agora: 1 });
    await f.tomar("r1", "a", 2);
    await f.adiar("r1", "a", { retomarEm: 100, motivo: "esteira ocupada" });
    assert.equal(await f.proximo(["r1"], 99), null);
    assert.equal((await f.proximo(["r1"], 100)).item, "a");
    assert.equal((await f.proximo(["r1"], 100)).tentativas, 1, "sem devolverTentativa, a tentativa fica");
  },
  "adiar com devolverTentativa não gasta a tentativa": async (f) => {
    await f.registrar("r1", [item("a")], { estado: "fila", agora: 1 });
    await f.tomar("r1", "a", 2);
    await f.adiar("r1", "a", { retomarEm: 100, motivo: "esperando o CI", devolverTentativa: true });
    assert.equal(await f.proximo(["r1"], 99), null);
    assert.equal((await f.proximo(["r1"], 100)).tentativas, 0);
    await f.adiar("r1", "a", { retomarEm: 100, devolverTentativa: true });
    assert.equal((await f.proximo(["r1"], 100)).tentativas, 0, "nunca abaixo de zero");
  },
  "devolverRodando volta para a fila só das rotinas dadas": async (f) => {
    await f.registrar("r1", [item("a")], { estado: "fila", agora: 1 });
    await f.registrar("r2", [item("b")], { estado: "fila", agora: 2 });
    await f.tomar("r1", "a", 3);
    await f.tomar("r2", "b", 3);
    assert.equal(await f.devolverRodando({ rotinas: [] }), 0);
    assert.equal(await f.devolverRodando({ rotinas: ["r1"] }), 1);
    assert.equal((await f.proximo(["r1", "r2"], 5)).item, "a");
    assert.equal(await f.proximo(["r2"], 5), null);
  },
  "devolverTravados só devolve o que roda há mais que idadeMs": async (f) => {
    await f.registrar("r1", [item("a"), item("b")], { estado: "fila", agora: 1 });
    await f.tomar("r1", "a", 1000);
    await f.tomar("r1", "b", 5000);
    assert.equal(await f.devolverTravados({ agora: 5500, idadeMs: 4000, rotinas: [] }), 0);
    assert.equal(await f.devolverTravados({ agora: 5500, idadeMs: 4000, rotinas: ["r1"] }), 1);
    assert.equal((await f.proximo(["r1"], 6000)).item, "a");
    assert.equal(await f.tomar("r1", "b", 6000), false);
  },
  "marcarAvisoDeEspera vale uma vez, e o do limite é outro flag": async (f) => {
    await f.registrar("r1", [item("a")], { estado: "fila", agora: 1 });
    assert.equal(await f.marcarAvisoDeEspera("r1", "a"), true);
    assert.equal(await f.marcarAvisoDeEspera("r1", "a"), false);
    let p = await f.proximo(["r1"], 2);
    assert.equal(p.avisadoEspera, true);
    assert.equal(p.avisadoLimite, false);
    assert.equal(await f.marcarAvisoDoLimite("r1", "a"), true);
    assert.equal(await f.marcarAvisoDoLimite("r1", "a"), false);
    p = await f.proximo(["r1"], 2);
    assert.equal(p.avisadoLimite, true);
    assert.equal(await f.marcarAvisoDeEspera("r1", "nao-existe"), false);
  },
  "concluir tira da fila e ultimas lista do mais recente para o mais antigo": async (f) => {
    await f.registrar("r1", [item("a"), item("b"), item("c")], { estado: "fila", agora: 1 });
    for (const [id, quando] of [["a", 10], ["b", 30], ["c", 20]]) await f.tomar("r1", id, quando - 1);
    await f.concluir("r1", "a", { estado: "feito", agora: 10 });
    await f.concluir("r1", "b", { estado: "falhou", motivo: "erro", agora: 30 });
    await f.concluir("r1", "c", { estado: "feito", agora: 20 });
    assert.equal(await f.proximo(["r1"], 99), null);
    const u = await f.ultimas("r1", 2);
    assert.deepEqual(u.map((x) => [x.item, x.estado, x.motivo, x.terminou]), [["b", "falhou", "erro", 30], ["c", "feito", null, 20]]);
    assert.deepEqual(u[0].dados, item("b"));
  },
  "fonte começa nula e gravarFonte só muda os campos dados": async (f) => {
    assert.equal(await f.fonte("r1"), null);
    await f.gravarFonte("r1", { consultada: 50 });
    assert.deepEqual(await f.fonte("r1"), { consultada: 50, falhas: 0, avisada: false, baseFeita: false, gatilho: null });
    await f.gravarFonte("r1", { falhas: 2, baseFeita: true });
    assert.deepEqual(await f.fonte("r1"), { consultada: 50, falhas: 2, avisada: false, baseFeita: true, gatilho: null });
    await f.gravarFonte("r1", { avisada: true });
    assert.deepEqual(await f.fonte("r1"), { consultada: 50, falhas: 2, avisada: true, baseFeita: true, gatilho: null });
    await f.gravarFonte("r1", { gatilho: "abc" });
    assert.equal((await f.fonte("r1")).gatilho, "abc");
    assert.equal(await f.fonte("r2"), null);
  },
};

for (const [nome, caso] of Object.entries(casos)) {
  test(`em memória: ${nome}`, async () => { await caso(filaEmMemoria()); });
  test(`no banco: ${nome}`, { skip: semBanco }, async (t) => {
    const banco = await bancoDeTeste(t, { migrado: true });
    await caso(filaNoBanco(async () => banco));
  });
}

test("as constantes de validade não duplicam o que já existe", () => {
  assert.equal(C.VALIDADE_REVIEW_MS, GUARDA_MS);
  assert.equal(C.CONSULTA_MS, 15 * 60_000);
  assert.equal(C.MAX_NOVOS_POR_LEITURA, 20);
});

// Troca de formato de id (A31): `slug#n` visto antes de existir `slug#n@momento`.
const casosMigracao = {
  "id antigo visto: o id com momento entra como visto, sem item novo": async (f) => {
    await f.registrar("r1", [item("a/b#5")], { estado: "fila", agora: 1 });
    const novo = item("a/b#5@T1", { herdaDe: "a/b#5" });
    assert.deepEqual(await f.registrar("r1", [novo], { estado: "fila", agora: 2 }), []);
    await f.tomar("r1", "a/b#5", 3);
    await f.concluir("r1", "a/b#5", { estado: "feito", agora: 3 });
    assert.equal((await f.proximo(["r1"], 99)), null);
    // marcado: a leitura seguinte com o mesmo id não é novidade nem entra de novo
    assert.deepEqual(await f.registrar("r1", [novo], { estado: "fila", agora: 4 }), []);
    assert.equal(await f.proximo(["r1"], 99), null);
    assert.deepEqual((await f.ultimas("r1", 10)).map((x) => x.item), ["a/b#5"]);
  },
  "re-request de verdade (momento novo depois de um @momento visto) é novo": async (f) => {
    await f.registrar("r1", [item("a/b#5")], { estado: "fila", agora: 1 });
    await f.registrar("r1", [item("a/b#5@T1", { herdaDe: "a/b#5" })], { estado: "fila", agora: 2 });
    assert.deepEqual(await f.registrar("r1", [item("a/b#5@T2", { herdaDe: "a/b#5" })], { estado: "fila", agora: 3 }), ["a/b#5@T2"]);
    assert.equal((await f.proximo(["r1"], 99)).item, "a/b#5");
  },
  "id antigo nunca visto: o id com momento é novo; outra rotina não herda": async (f) => {
    assert.deepEqual(await f.registrar("r1", [item("a/b#5@T1", { herdaDe: "a/b#5" })], { estado: "fila", agora: 1 }), ["a/b#5@T1"]);
    await f.registrar("r2", [item("a/b#7")], { estado: "fila", agora: 1 });
    assert.deepEqual(await f.registrar("r1", [item("a/b#7@T1", { herdaDe: "a/b#7" })], { estado: "fila", agora: 2 }), ["a/b#7@T1"]);
  },
  "o herdado não gasta o limite de novos": async (f) => {
    await f.registrar("r1", [item("a/b#5")], { estado: "fila", agora: 1 });
    const lista = [item("a/b#5@T1", { herdaDe: "a/b#5" }), item("a/b#6@T1", { herdaDe: "a/b#6" })];
    assert.deepEqual(await f.registrar("r1", lista, { estado: "fila", agora: 2, limite: 1 }), ["a/b#6@T1"]);
  },
};
for (const [nome, caso] of Object.entries(casosMigracao)) {
  test(`em memória: ${nome}`, async () => { await caso(filaEmMemoria()); });
  test(`no banco: ${nome}`, { skip: semBanco }, async (t) => {
    const banco = await bancoDeTeste(t, { migrado: true });
    await caso(filaNoBanco(async () => banco));
  });
}
