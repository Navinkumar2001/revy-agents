import { test } from "node:test";
import assert from "node:assert/strict";
import { ESTEIRA_PADRAO, ETAPAS, definirBrain, ehOBrain, podeMandarNaMain, qaBarrado, slugDoRemote, validarEsteira } from "./config.mjs";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lerCliente } from "../comum/cliente.mjs";

const regras = { donosMain: ["gacherubini"], orgsBarradas: ["AcmeLabs"] };
const status400 = (msg) => (e) => e.status === 400 && (!msg || e.message === msg);

test("ETAPAS na ordem da esteira", () => assert.deepEqual(ETAPAS, ["grill", "produto", "design", "dev", "qa", "review", "seguranca"]));
test("validarEsteira({}) dá o padrão", () => assert.deepEqual(validarEsteira({}), ESTEIRA_PADRAO));
test("repo sem dono dá 400", () => assert.throws(() => validarEsteira({ repos: [{ repo: "semdono", projeto: "x" }] }), status400("Repo inválido: semdono.")));
test("repo válido com conta é mantido; mais de 30 dá 400", () => {
  assert.deepEqual(validarEsteira({ repos: [{ repo: "a/b", projeto: "p", conta: "gh1" }] }).repos, [{ repo: "a/b", projeto: "p", conta: "gh1" }]);
  assert.throws(() => validarEsteira({ repos: Array.from({ length: 31 }, (_, i) => ({ repo: `a/b${i}`, projeto: "p" })) }), status400());
});
test("freios fora de faixa dão 400; processos vai até 4", () => {
  assert.throws(() => validarEsteira({ freios: { voltas: 0 } }), status400());
  assert.throws(() => validarEsteira({ freios: { processos: 5 } }), status400());
  assert.throws(() => validarEsteira({ freios: { voltas: 1.5 } }), status400());
  assert.equal(validarEsteira({ freios: { voltas: 20, processos: 4 } }).freios.processos, 4);
});
test("o padrão liga qa, review e design", () => {
  const e = validarEsteira({});
  assert.equal(e.etapas.qa, true);
  assert.equal(e.etapas.review, true);
  assert.equal(e.etapas.design, true);
});
test("etapa desconhecida dá 400; etapas parciais completam com o padrão", () => {
  assert.throws(() => validarEsteira({ etapas: { voo: true } }), status400());
  assert.equal(validarEsteira({ etapas: { qa: true } }).etapas.qa, true);
  assert.equal(validarEsteira({ etapas: { qa: true } }).etapas.dev, true);
});
test("podeMandarNaMain: dono liberado, org barrada não, sem diferenciar maiúscula", () => {
  assert.equal(podeMandarNaMain("gacherubini/x", regras), true);
  assert.equal(podeMandarNaMain("AcmeLabs/repo-travado", regras), false);
  assert.equal(podeMandarNaMain("AcmeLabs/foo", regras), false);
  assert.equal(podeMandarNaMain("outro/x", regras), false);
  assert.equal(podeMandarNaMain("gacherubini/x", { donosMain: ["gacherubini"], orgsBarradas: ["gacherubini"] }), false);
});
test("ehOBrain: o brain injetado ou o definido; sem brain nada é o brain", () => {
  assert.equal(ehOBrain("Dono/Meu-Brain", { brain: "dono/meu-brain" }), true);
  assert.equal(ehOBrain("dono/x", { brain: "dono/meu-brain" }), false);
  assert.equal(ehOBrain("dono/meu-brain", { brain: null }), false);
  assert.equal(ehOBrain(undefined, { brain: "dono/meu-brain" }), false);
  definirBrain("dono/meu-brain");
  assert.equal(ehOBrain("DONO/meu-brain"), true);
  definirBrain(null);
  assert.equal(ehOBrain("dono/meu-brain"), false);
  definirBrain();
});

test("slugDoRemote: https e ssh do github", () => {
  assert.equal(slugDoRemote("https://github.com/Dono/Brain.git\n"), "dono/brain");
  assert.equal(slugDoRemote("git@github.com:dono/brain.git"), "dono/brain");
  assert.equal(slugDoRemote("ssh://git@github.com/dono/brain"), "dono/brain");
  assert.equal(slugDoRemote("https://exemplo.com/x/y.git"), null);
});
test("repo repetido (sem diferenciar maiúscula) dá 400", () => {
  assert.throws(() => validarEsteira({ repos: [{ repo: "a/b", projeto: "p" }, { repo: "A/B", projeto: "q" }] }), status400("Repo repetido: A/B."));
});

test("qaBarrado: repo da lista (sem diferenciar maiúscula) dá o motivo com o nome dele; fora da lista, null", () => {
  const regras = lerCliente(mkdtempSync(join(tmpdir(), "qa-barrado-"))).esteira;
  assert.equal(qaBarrado("AcmeLabs/repo-travado", regras), "O QA do repo-travado precisa do ambiente de teste na VPS (ponto 6 do spec de 8 dez), que ainda não existe. Quando existir, tire o repo de esteira.qaBarrado em config/cliente.json e clique em Retomar.");
  assert.equal(qaBarrado("AcmeLabs/repo-travado", regras), qaBarrado("AcmeLabs/repo-travado", regras));
  assert.equal(qaBarrado("gacherubini/x", regras), null);
  assert.equal(qaBarrado("AcmeLabs/outro", regras), null);
  assert.match(qaBarrado("Dono/Loja", { qaBarrado: ["dono/loja"] }), /^O QA do loja precisa do ambiente de teste na VPS \(ponto 6/);
  assert.equal(qaBarrado("gacherubini/x", { qaBarrado: [] }), null);
  assert.equal(qaBarrado("gacherubini/x", undefined), null);
  assert.equal(qaBarrado("", regras), null);
});
