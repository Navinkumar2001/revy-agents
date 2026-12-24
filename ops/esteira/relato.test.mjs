import assert from "node:assert/strict";
import test from "node:test";
import { TEXTOS, duracao, relatoDoCard } from "./relato.mjs";

const MIN = 60_000, ZERO = Date.parse("2026-12-23T10:00:00Z"), em = (min) => new Date(ZERO + min * MIN);
const card = (mais = {}) => ({ numero: 12, criado: em(0), atualizado: em(0), estado: "fazendo", etapa: "qa", motivo: null, ...mais });
const ev = (min, tipo, dados = {}) => ({ id: min, tipo, dados, quando: em(min) });
const HISTORIA = [ev(0, "etapa", { etapa: "grill" }), ev(5, "aprovado"), ev(6, "etapa", { etapa: "dev" }), ev(30, "etapa", { etapa: "qa", nova: true }), ev(41, "volta", { origem: "qa", itens: ["C2: o botão some no celular", { texto: "chave abc" }] }),
  ev(42, "etapa", { etapa: "dev" }), ev(60, "etapa", { etapa: "qa", nova: true }), ev(66, "etapa", { etapa: "qa", nova: false }), ev(70, "andamento", { texto: "x" })];
const relato = (c, eventos = HISTORIA, mais = {}) => relatoDoCard({ card: card(c), eventos, agora: +em(75), ...mais });

test("duração em palavras", () => {
  assert.deepEqual([0, 20_000, 12 * MIN, 60 * MIN, 80 * MIN, 27 * 60 * MIN, -1, NaN].map(duracao), ["menos de 1 min", "menos de 1 min", "12 min", "1 h", "1 h 20 min", "1 d 3 h", "", ""]);
});

test("rodando: há quanto tempo na etapa, desde o começo desta rodada, e o que cada uma trabalhou", () => {
  const r = relato({}, HISTORIA, { etapas: [{ etapa: "dev", ms: 25 * MIN }, { etapa: "qa", ms: 11 * MIN }, { etapa: "review" }], modo: { nivel: "cuidadosa", motivo: "Mexe em login e senha", por: "sensivel" } });
  assert.deepEqual([r.situacao, r.ha, r.etapa_atual, r.vez, r.criada_ha], ["rodando agora", "15 min", "testes (QA)", "2ª vez nesta etapa", "1 h 15 min"]);
  assert.deepEqual(r.trabalho_por_etapa, ["código (Dev): 25 min", "testes (QA): 11 min"]);
  assert.deepEqual(r.modo, { nivel: "cuidadosa", motivo: "Mexe em login e senha" });
});

test("devolvida: por quem, há quanto tempo e por quê, sem segredo", () => {
  const { devolvida } = relato({}, HISTORIA, { limpar: (t) => t.replace("abc", "•••") });
  assert.deepEqual(devolvida, { vezes: 1, ultimas: [{ por: "o QA", ha: "34 min", motivos: ["C2: o botão some no celular", "chave •••"] }] });
  assert.equal(relato({}, HISTORIA.slice(0, 4)).devolvida, null);
});

test("na fila, com o dono, pausada: a situação dela, e desde quando", () => {
  const ate = HISTORIA.slice(0, 5), s = (c, mais) => { const r = relato(c, ate, mais); return [r.situacao, r.ha]; };
  assert.deepEqual(s({ estado: "na-fila", etapa: "dev" }), ["na fila, esperando vaga", "34 min"]);
  assert.deepEqual(s({ estado: "na-fila", etapa: "dev", retomarEm: em(95) }), ["na fila: espera o limite de uso, que volta em 20 min", "34 min"]);
  assert.equal(s({ estado: "travou" }, { parado: true })[0], "pausada pelo dono");
  assert.equal(s({ estado: "grill" }, { pergunta: true })[0], "esperando a resposta do dono");
  assert.equal(s({ estado: "pr-pronta" })[0], "PR pronta, esperando o dono");
});

test("em inglês: as mesmas chaves, e nenhuma palavra em português", () => {
  const forma = (o) => Object.entries(o).map(([k, v]) => (v && typeof v === "object" ? [k, forma(v)] : k));
  assert.deepEqual(forma(TEXTOS.en), forma(TEXTOS.pt));
  const r = relato({}, HISTORIA, { idioma: "en", etapas: [{ etapa: "dev", ms: 25 * MIN }, { etapa: "qa", ms: 1000 }], modo: { nivel: "cuidadosa", motivo: null } });
  assert.deepEqual([r.situacao, r.ha, r.etapa_atual, r.vez, r.trabalho_por_etapa, r.modo.nivel, r.devolvida.ultimas[0].por], ["running now", "15 min", "tests (QA)", "time number 2 in this stage", ["code (Dev): 25 min", "tests (QA): less than 1 min"], "careful", "QA"]);
});
