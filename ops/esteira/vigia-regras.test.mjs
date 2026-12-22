import test from "node:test";
import assert from "node:assert/strict";
import { avaliarCI, separarComentarios } from "./vigia-regras.mjs";

const run = (id, status, conclusao, tentativa = 1) => ({ id, nome: `r${id}`, status, conclusao, tentativa });

test("sem runs: nada", () => assert.deepEqual(avaliarCI({ runs: [] }), { acao: "nada", ids: [] }));
test("run em andamento: espera, mesmo com outro falho", () => {
  assert.equal(avaliarCI({ runs: [run(1, "in_progress", null), run(2, "completed", "failure")], rerun: new Map() }).acao, "esperar");
});
test("falha sem rerun: roda de novo só o falho", () => {
  assert.deepEqual(avaliarCI({ runs: [run(1, "completed", "failure"), run(2, "completed", "success")], rerun: new Map() }), { acao: "rodar-de-novo", ids: [1] });
});
test("falha com tentativa 2 e id em rerun: volta", () => {
  assert.deepEqual(avaliarCI({ runs: [run(1, "completed", "failure", 2)], rerun: new Map([[1, "ok"]]) }), { acao: "voltar", ids: [1] });
});
test("id em rerun, tentativa 1: espera; com rerun falhou: volta", () => {
  const runs = [run(1, "completed", "failure", 1)];
  assert.equal(avaliarCI({ runs, rerun: new Map([[1, "ok"]]) }).acao, "esperar");
  assert.deepEqual(avaliarCI({ runs, rerun: new Map([[1, "falhou"]]) }), { acao: "voltar", ids: [1] });
});
test("podeRodarDeNovo false: volta direto", () => {
  assert.deepEqual(avaliarCI({ runs: [run(1, "completed", "timed_out")], rerun: new Map(), podeRodarDeNovo: false }), { acao: "voltar", ids: [1] });
});
test("success e skipped: nada", () => {
  assert.equal(avaliarCI({ runs: [run(1, "completed", "success"), run(2, "completed", "skipped")], rerun: new Map() }).acao, "nada");
});

test("separarComentarios: dono, terceiros, vistos e vazios", () => {
  const c = (id, autor, texto = "oi", bot = false) => ({ id, autor, bot, texto, url: "u", local: null });
  const r = separarComentarios(
    [c(1, "GustavoCardoso"), c(2, "github-actions[bot]", "x", true), c(3, "fulano"), c(4, "fulano"), c(5, "fulano", "   ")],
    { vistos: new Set([4]), eu: "gustavocardoso" },
  );
  assert.deepEqual(r.doDono.map((x) => x.id), [1]);
  assert.deepEqual(r.deTerceiros.map((x) => x.id), [2, 3]);
});

test("separarComentarios: sem eu, sem autor ou bot com o login do dono vão para terceiros", () => {
  const c = (id, autor, bot = false) => ({ id, autor, bot, texto: "oi", url: "u", local: null });
  const sem = separarComentarios([c(1, ""), c(2, null)], { vistos: new Set(), eu: "" });
  assert.deepEqual(sem.doDono, []);
  assert.deepEqual(sem.deTerceiros.map((x) => x.id), [1, 2]);
  const semAutor = separarComentarios([c(3, null), c(4, "")], { vistos: new Set(), eu: "gustavocardoso" });
  assert.deepEqual(semAutor.doDono, []);
  const bot = separarComentarios([c(5, "gustavocardoso", true)], { vistos: new Set(), eu: "gustavocardoso" });
  assert.deepEqual(bot.doDono, []);
  assert.deepEqual(bot.deTerceiros.map((x) => x.id), [5]);
  assert.equal(separarComentarios([c(6, "x")], { eu: undefined }).doDono.length, 0);
});
test("avaliarCI parcial: um decidido e um esperando: esperar", () => {
  const runs = [run(1, "completed", "failure", 2), run(2, "completed", "failure", 1)];
  assert.equal(avaliarCI({ runs, rerun: new Map([[1, "ok"], [2, "ok"]]) }).acao, "esperar");
});
test("avaliarCI parcial: um já em rerun e um novo falho: roda de novo só o novo", () => {
  const runs = [run(1, "completed", "failure", 2), run(2, "completed", "failure", 1)];
  assert.deepEqual(avaliarCI({ runs, rerun: new Map([[1, "ok"]]) }), { acao: "rodar-de-novo", ids: [2] });
});
test("avaliarCI: run em rerun ainda queued ou in_progress espera sem novo rerun", () => {
  for (const status of ["queued", "in_progress"]) {
    const r = avaliarCI({ runs: [{ id: 1, nome: "r", status, conclusao: null, tentativa: 2 }], rerun: new Map([[1, "ok"]]) });
    assert.deepEqual(r, { acao: "esperar", ids: [] });
  }
});
