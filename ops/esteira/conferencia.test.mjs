import test from "node:test";
import assert from "node:assert/strict";
import { alcanca, faltaAlgo, marcaDoSpec, oQueFalta } from "./conferencia.mjs";
import { sobrasDaPR } from "./esteira.mjs";

const TODAS = { qa: true, review: true, seguranca: true };
const SPEC = "## Acceptance criteria\n1. x\n";
const S = marcaDoSpec(SPEC);
const ev = (tipo, dados = {}) => ({ tipo, dados });
const verde = (cabeca) => ev("checagem", { ok: true, cabeca });
const passou = (etapa, commit, spec = S) => ev(etapa, { commit, spec, achados: [] });
const reprovou = (etapa, commit) => ev("reprovou", { etapa, commit, spec: S, itens: [{ id: "x" }], achados: [] });
const falta = async (lidos, { cabeca = "b", entre = ["src/a.mjs"], card = { nivel: "normal" }, ligadas = TODAS, spec = SPEC } = {}) => {
  const f = await oQueFalta({ card, lidos, ligadas, cabeca, spec, arquivosEntre: async () => entre });
  return { revisao: f.revisao, reprovados: f.reprovados.map((r) => r.etapa), qa: f.qa };
};
const NADA = { revisao: [], reprovados: [], qa: false };

test("card novo: a revisão inteira e o QA; o que passou neste commit não repete", async () => {
  assert.deepEqual(await falta([verde("b")]), { revisao: ["review", "seguranca"], reprovados: [], qa: true });
  assert.deepEqual(await falta([verde("b"), passou("review", "b")]), { revisao: ["seguranca"], reprovados: [], qa: true });
  assert.deepEqual(await falta([verde("b"), passou("review", "b"), passou("seguranca", "b")]), { ...NADA, qa: true });
  assert.deepEqual(await falta([verde("b"), passou("review", "b"), passou("seguranca", "b"), passou("qa", "b")]), NADA);
});

test("reprovou neste commit sem a volta ainda: espera o outro lado e vai na mesma volta; com a volta dada, confere de novo", async () => {
  const lidos = [verde("b"), reprovou("review", "b")];
  assert.deepEqual(await falta(lidos), { revisao: ["seguranca"], reprovados: ["review"], qa: true });
  assert.deepEqual(await falta([...lidos, reprovou("seguranca", "b")]), { revisao: [], reprovados: ["review", "seguranca"], qa: true });
  assert.deepEqual((await falta([...lidos, passou("seguranca", "b"), ev("volta", { origem: "review", conferentes: ["review"] })])).revisao, ["review"], "a Segurança já viu este commit");
});

test("volta com código novo: repete quem reprovou e quem o diff alcança; na dúvida, repete", async () => {
  const lidos = [passou("review", "a"), passou("seguranca", "a"), passou("qa", "a"), verde("b")];
  assert.deepEqual(await falta(lidos), { revisao: ["review", "seguranca"], reprovados: [], qa: true });
  assert.deepEqual(await falta(lidos, { entre: ["site/estilo.css"] }), { revisao: ["review"], reprovados: [], qa: true }, "só aparência: a Segurança não repete");
  assert.deepEqual(await falta(lidos, { entre: ["src/a.test.mjs", "docs/uso.md"] }), { revisao: ["review", "seguranca"], reprovados: [], qa: false }, "só teste e documento: o QA não repete");
  assert.deepEqual(await falta(lidos, { entre: null }), { revisao: ["review", "seguranca"], reprovados: [], qa: true }, "sem a lista, tudo");
  const segFalhou = [passou("review", "a"), reprovou("seguranca", "a"), ev("volta", { origem: "review", conferentes: ["seguranca"] }), verde("b")];
  assert.deepEqual((await falta(segFalhou, { entre: ["site/estilo.css"] })).revisao, ["review", "seguranca"], "quem reprovou repete sempre");
});

test("cuidadosa: toda conferência é do commit que vai para a PR, e a Segurança roda mesmo desligada", async () => {
  const card = { nivel: "cuidadosa" }, lidos = [passou("review", "a"), passou("seguranca", "a"), passou("qa", "a"), verde("b")];
  assert.deepEqual(await falta(lidos, { card, entre: ["a.css"] }), { revisao: ["review", "seguranca"], reprovados: [], qa: true });
  assert.deepEqual((await falta([verde("b")], { card, ligadas: { ...TODAS, seguranca: false } })).revisao, ["review", "seguranca"]);
  assert.deepEqual((await falta([verde("b")], { ligadas: { ...TODAS, seguranca: false } })).revisao, ["review"]);
});

test("virou cuidadosa com a conferência rodando ou depois dela: confere de novo", async () => {
  const card = { nivel: "cuidadosa" }, ligadas = { review: true, qa: false, seguranca: false };
  const nivel = ev("nivel", { de: "normal", para: "cuidadosa" }), comeco = ev("etapa", { etapa: "review", nova: true });
  const seg = passou("seguranca", "b");
  assert.deepEqual((await falta([verde("b"), comeco, nivel, passou("review", "b"), seg], { card, ligadas })).revisao, ["review"]);
  assert.deepEqual((await falta([verde("b"), nivel, comeco, passou("review", "b"), seg], { card, ligadas })).revisao, []);
});

test("spec mudado no mesmo commit: Review e QA conferem de novo; a Segurança não depende dele", async () => {
  const lidos = [verde("b"), passou("review", "b"), passou("seguranca", "b"), passou("qa", "b")];
  assert.deepEqual(await falta(lidos, { spec: "outro" }), { revisao: ["review"], reprovados: [], qa: true });
});

test("nunca sai PR com commit que nenhuma conferência viu", async () => {
  const lidos = [passou("qa", "a"), verde("b")];
  assert.deepEqual(await falta(lidos, { ligadas: { qa: true, review: false, seguranca: false }, entre: ["README.md"] }), { ...NADA, qa: true });
  assert.deepEqual(await falta([passou("seguranca", "a"), verde("b")], { ligadas: { qa: false, review: false, seguranca: true }, entre: ["a.css"] }), { ...NADA, revisao: ["seguranca"] });
  assert.deepEqual(await falta(lidos, { ligadas: { qa: false, review: false, seguranca: false } }), NADA, "tudo desligado: sem conferência, como sempre");
});

test("eventos de antes (sem commit nem spec, ordem QA e depois Review): o QA que passou vale, falta a revisão", async () => {
  const antigos = [verde("b"), ev("etapa", { etapa: "qa", nova: true }), ev("qa", { criterios: [] }), ev("etapa", { etapa: "review", nova: true })];
  assert.deepEqual(await falta(antigos), { revisao: ["review", "seguranca"], reprovados: [], qa: false });
  const voltou = [verde("a"), ev("qa", { criterios: [] }), ev("volta", { origem: "review", itens: [{ id: "R1" }] }), verde("b")];
  assert.deepEqual(await falta(voltou, { entre: ["a.test.mjs"] }), { revisao: ["review", "seguranca"], reprovados: [], qa: true }, "sem saber que spec o QA leu, repete");
});

test("rápida: só o Review", async () => {
  assert.deepEqual(await falta([verde("b")], { card: { nivel: "rapida" } }), { revisao: ["review"], reprovados: [], qa: false });
});

test("alcanca: SVG e script contam para a Segurança; documento citado no spec conta para o QA", () => {
  assert.equal(alcanca("seguranca", ["a.css", "logo.svg"]), true);
  assert.equal(alcanca("seguranca", ["a.css", "logo.png"]), false);
  assert.equal(alcanca("qa", ["README.md"], { spec: "1. README.md explica X" }), true);
  assert.equal(alcanca("qa", ["README.md"], { spec: "1. x" }), false);
  assert.equal(alcanca("review", ["a.css"]), true);
  assert.equal(faltaAlgo(NADA), false);
});

test("sobras da PR: só os pequenos do commit dela, da revisão e da segurança, sem os descartados; fora de pr-pronta, nenhuma", () => {
  const leve = (id, texto = id) => ({ id, bloqueante: false, local: "a.js:1", texto });
  const fecho = (etapa, commit, achados) => ev(etapa, { commit, achados });
  const pronta = { estado: "pr-pronta", nivel: "normal" };
  const conta = (lidos, card = pronta) => sobrasDaPR(card, lidos, TODAS)?.total ?? 0;
  const lidos = [fecho("review", "b", [leve("R1"), leve("R2"), { id: "R3", bloqueante: true, local: "a.js:1", texto: "grave" }]), fecho("seguranca", "b", [leve("S1")]), ev("pr", { pr: "x", commit: "b" })];
  assert.equal(conta(lidos), 3);
  assert.equal(sobrasDaPR(pronta, lidos, TODAS).commit, "b");
  assert.equal(conta([...lidos, ev("decisao", { achado: "R2", decisao: "descartar", local: "a.js:1", descricao: "R2" })]), 2);
  assert.equal(conta([...lidos, verde("c"), ev("pr", { pr: "x", commit: "c" })]), 0, "o achado de um commit antigo não conta");
  assert.equal(conta([...lidos.slice(0, 2), verde("b"), ev("pr", { pr: "x" })]), 3, "PR de antes de o commit ser gravado: o da checagem verde");
  for (const estado of ["na-fila", "fazendo", "travou", "feito", "conferir"]) assert.equal(conta(lidos, { ...pronta, estado }), 0, estado);
  assert.equal(conta([ev("pr", { pr: "x" })]), 0);
});
