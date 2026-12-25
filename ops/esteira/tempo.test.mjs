// O tempo que falta: faixa por percentis dos cards parecidos, ou curta/media/longa sem histórico; e quanto a faixa acerta.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PESOS } from "./progresso.mjs";
import { seguinte } from "./etapas.mjs";
import { medir, soLeitura } from "./medir-tempo.mjs";
import { bancoDeTeste, semBanco } from "../testes/banco-teste.mjs";
import { MINIMO_DE_PARECIDOS, deixarUmDeFora, parecidos, perfilDoCard, pesosDe, tempoDoCard, trabalhoPorEtapa } from "./tempo.mjs";

const MIN = 60_000, T0 = Date.parse("2026-12-20T10:00:00Z");
const LIGADAS = { grill: true, produto: true, design: true, dev: true, qa: true, review: true, seguranca: false };
const card = (o = {}) => ({ numero: 1, nivel: "normal", tamanho: "medio", tipo: "feature", tela: false, repo: "a/b", modelo: "claude-code", estado: "fazendo", etapa: "dev", subcard: 0, criado: new Date(T0), ...o });
const em = (min) => new Date(T0 + min * MIN);
const ev = (tipo, min, dados = {}) => ({ tipo, quando: em(min), dados });
const gasto = (etapa, fim, min) => ev("gasto", fim, { etapa, ms: min * MIN });
// Um card terminado: { grill, produto, devs: [min por ticket], qa, review, conserto } em minutos, sem espera nenhuma.
function historia({ numero = 1, nivel = "normal", repo = "a/b", modelo = "claude-code", grill = 3, produto = 4, devs = [10, 10], qa = 8, review = 4, conserto = 0, inicio = 0 } = {}) {
  let t = inicio;
  const eventos = [];
  const roda = (etapa, min) => { eventos.push(ev("etapa", t, { etapa, nova: true })); t += min; eventos.push(gasto(etapa, t, min)); };
  roda("grill", grill); eventos.push(ev("concluida", t, { etapa: "grill" }));
  roda("produto", produto); eventos.push(ev("concluida", t, { etapa: "produto" }));
  devs.forEach((d, i) => { roda("dev", d); eventos.push(ev("entregas", t, { de: i, ate: i + 1, total: devs.length })); });
  roda("qa", qa); eventos.push(ev("qa", t));
  if (conserto) { roda("review", review); eventos.push(ev("volta", t, { origem: "review" })); roda("dev", conserto); eventos.push(ev("entregas", t, { de: devs.length - 1, ate: devs.length, total: devs.length })); roda("qa", qa); eventos.push(ev("qa", t)); }
  roda("review", review); eventos.push(ev("review", t), ev("pr", t, { pr: "x" }));
  return { card: card({ numero, nivel, repo, modelo, estado: "feito", etapa: "review" }), eventos };
}
const perfis = (lista) => lista.map((h) => perfilDoCard(h.card, h.eventos));
const varios = (n, o = {}) => perfis(Array.from({ length: n }, (_, i) => historia({ numero: 100 + i, devs: [8 + i, 8 + i], ...o })));
// Sorteio repetível (mulberry32) e tempo log-normal, como tempo de tarefa costuma ser.
function sorteio(semente) { let a = semente; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const logNormal = (r, mediana, s) => mediana * Math.exp(s * Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r()));

test("o perfil soma por etapa, separa o conserto, inclui a checagem e tira a espera do dono e a fila", () => {
  const p = perfilDoCard(card(), [
    ev("etapa", 0, { etapa: "grill" }), ev("pergunta", 2, { id: "p" }), ev("resposta", 22, { id: "p" }), gasto("grill", 25, 25), // 20 min são do dono
    ev("aprovado", 200), ev("etapa", 300, { etapa: "dev" }), gasto("dev", 310, 10), ev("checagem", 316, { ok: true }), ev("entregas", 316, { de: 0, ate: 1, total: 1 }),
    ev("etapa", 316, { etapa: "qa" }), gasto("qa", 320, 4), ev("volta", 320, { origem: "qa" }), ev("etapa", 400, { etapa: "dev" }), gasto("dev", 403, 3), ev("checagem", 404, { ok: true }),
    ev("etapa", 404, { etapa: "qa" }), gasto("qa", 406, 2), gasto("resposta", 407, 1), ev("pr", 407), gasto("dev", 900, 50),
  ]);
  assert.deepEqual(p.ms, { grill: 5 * MIN, dev: 16 * MIN, qa: 6 * MIN });
  assert.equal(p.conserto, 4 * MIN);
  assert.deepEqual([p.partes, p.nivel, p.repo], [1, "normal", "a/b"]);
  assert.equal(perfilDoCard(card(), [ev("etapa", 0, { etapa: "dev" })]), null, "sem PR não terminou");
  assert.equal(perfilDoCard(card(), [ev("pr", 0)]), null, "sem gasto não há o que aprender");
});

test("o trabalho entre dois instantes: só o que acabou neles, por etapa, com a checagem e sem a espera do dono; card aberto também vale", () => {
  const eventos = [ev("etapa", 0, { etapa: "grill" }), ev("pergunta", 2, { id: "p" }), ev("resposta", 22, { id: "p" }), gasto("grill", 25, 25), ev("etapa", 30, { etapa: "dev" }), gasto("dev", 40, 10), ev("checagem", 46), gasto("resposta", 47, 1), gasto("dev", 90, 5)];
  const entre = (a, b) => trabalhoPorEtapa(eventos, { de: em(a).getTime(), ate: em(b).getTime() });
  assert.deepEqual(entre(0, 100), { grill: 5 * MIN, dev: 21 * MIN });
  assert.deepEqual(entre(41, 100), { dev: 11 * MIN });
  assert.deepEqual(entre(100, 200), {});
});

test("pouco histórico: não inventa minutos, diz curta, media ou longa; card sem nível decidido, nada", () => {
  const ver = (c, partes = null, historico = varios(MINIMO_DE_PARECIDOS - 1)) => tempoDoCard({ card: card(c), eventos: [], ligadas: LIGADAS, partes, historico, agora: T0 });
  assert.deepEqual(ver({ nivel: "rapida" }), { tipo: "tamanho", tamanho: "curta" });
  assert.deepEqual(ver({}, 3), { tipo: "tamanho", tamanho: "media" });
  assert.deepEqual(ver({}, 6), { tipo: "tamanho", tamanho: "longa" });
  assert.deepEqual(ver({ nivel: "cuidadosa" }, 3), { tipo: "tamanho", tamanho: "longa" });
  assert.deepEqual(ver({ tamanho: "pequeno" }), { tipo: "tamanho", tamanho: "curta" });
  assert.deepEqual(ver({}, 3, varios(20, { nivel: "cuidadosa" })), { tipo: "tamanho", tamanho: "media" }, "outro nível não conta");
  assert.equal(ver({ nivel: null, estado: "grill", etapa: "grill" }), null);
  for (const estado of ["pr-pronta", "conferir", "feito", "cancelado", "travou"]) assert.equal(ver({ estado }), null, estado);
});

test("com histórico: faixa em minutos que encolhe com o trabalho feito; a fila e a espera do dono não contam", () => {
  const historico = varios(12);
  const ver = (c, eventos, agora) => tempoDoCard({ card: card(c), eventos, ligadas: LIGADAS, partes: 2, historico, agora: +em(agora) });
  const inicio = [ev("etapa", 0, { etapa: "dev" })];
  const a = ver({}, inicio, 0);
  assert.equal(a.tipo, "faixa"); assert.equal(a.cards, 12);
  assert.ok(a.min < a.max && a.min >= 20 && a.max <= 60, JSON.stringify(a));
  const b = ver({ subcard: 1 }, [...inicio, gasto("dev", 10, 10), ev("entregas", 10, { de: 0, ate: 1, total: 2 }), ev("etapa", 10, { etapa: "dev" })], 10);
  assert.ok(b.max < a.max && b.min < a.min, "um ticket pronto");
  const parado = [...inicio, gasto("dev", 5, 5)];
  assert.deepEqual(ver({ estado: "na-fila" }, parado, 6), ver({ estado: "na-fila" }, parado, 600), "na fila o tempo não passa");
  const perguntou = [...inicio, ev("pergunta", 5, { id: "p" })];
  assert.deepEqual(ver({}, perguntou, 6), ver({}, perguntou, 600), "esperando o dono também não");
  assert.ok(ver({}, inicio, 8).max <= a.max, "o que já passou desconta");
});

test("passou da faixa: ela se ajusta e nunca chega a zero", () => {
  const historico = varios(12);
  const ver = (min) => tempoDoCard({ card: card({ etapa: "review" }), eventos: [ev("etapa", 0, { etapa: "review" })], ligadas: LIGADAS, partes: 2, historico, agora: +em(min) });
  assert.ok(ver(3).min >= 1);
  assert.ok(ver(60).min >= 10 && ver(60).max >= ver(60).min, JSON.stringify(ver(60)));
  assert.ok(ver(200).max > ver(60).max);
});

test("devolvido: o que falta é um conserto e as conferências de novo; duas etapas juntas contam a mais longa", () => {
  const historico = varios(12, { conserto: 6 });
  const eventos = [ev("etapa", 0, { etapa: "review" }), gasto("review", 4, 4), ev("volta", 4, { origem: "review" }), ev("etapa", 4, { etapa: "dev" })];
  const r = tempoDoCard({ card: card({ subcard: 1 }), eventos, ligadas: LIGADAS, partes: 2, historico, agora: +em(4) });
  assert.ok(r.min >= 15 && r.max <= 25, `6 + 8 + 4 = 18: ${JSON.stringify(r)}`);
  const juntas = (c) => (c.etapa === "dev" ? ["qa", "review"] : c.etapa === "review" ? "pr" : seguinte(c, LIGADAS));
  const x = tempoDoCard({ card: card({ subcard: 1 }), eventos, ligadas: LIGADAS, partes: 2, historico, agora: +em(4), proxima: juntas });
  assert.ok(x.max < r.max, JSON.stringify(x));
});

test("revisão de verdade: juntas contam a mais longa; uma depois da outra soma as duas, e o tempo de uma não desconta da outra", () => {
  const ligadas = { ...LIGADAS, seguranca: true }, historico = varios(12).map((p) => ({ ...p, ms: { ...p.ms, review: 10 * MIN, seguranca: 10 * MIN, qa: 8 * MIN } }));
  const ver = (eventos, agora, etapa = "review") => tempoDoCard({ card: card({ etapa }), eventos, ligadas, partes: 2, historico, agora: +em(agora) });
  const juntas = [ev("etapa", 0, { etapa: "review", despacho: "a" }), ev("etapa", 0, { etapa: "seguranca", despacho: "a" })];
  const separadas = [ev("etapa", 0, { etapa: "review", despacho: "a", depois: ["seguranca"] })];
  assert.deepEqual([ver(juntas, 0).min, ver(juntas, 0).max], [15, 20], "10 + 8 + 1 da PR = 19");
  assert.deepEqual([ver(separadas, 0).min, ver(separadas, 0).max], [25, 30], "10 + 10 + 8 + 1 = 29");
  const fechou = [...separadas, gasto("review", 10, 10), ev("review", 10), ev("etapa", 10, { etapa: "seguranca", despacho: "a" })];
  assert.deepEqual([ver(fechou, 10).min, ver(fechou, 10).max], [15, 20], "a Segurança só começou: 10 + 8 + 1");
  const umaFechou = [...juntas, gasto("review", 6, 6), ev("review", 6)];
  assert.deepEqual([ver(umaFechou, 6).min, ver(umaFechou, 6).max], [10, 15], "a Segurança já rodou 6: 4 + 8 + 1 = 13");
});

test("parecidos: nível obrigatório; repo, modelo e tamanho só apertam enquanto sobra gente", () => {
  const h = [...varios(8), ...varios(8, { repo: "x/y" }), ...varios(3, { modelo: "outro" }), ...varios(9, { nivel: "rapida" })];
  assert.equal(parecidos(h, { nivel: "normal", repo: "a/b", modelo: "claude-code", partes: 2 }).length, 8);
  assert.equal(parecidos(h, { nivel: "normal", repo: "novo/repo", modelo: "claude-code", partes: 2 }).length, 16);
  assert.equal(parecidos(h, { nivel: "cuidadosa" }).length, 0);
});

test("pesos: os iniciais sem histórico; a mediana com ele; só vale o que terminou antes de o card nascer", () => {
  assert.deepEqual(pesosDe([], { nivel: "normal" }), PESOS);
  const h = varios(9);
  assert.equal(pesosDe(h, { nivel: "normal", antesDe: em(10_000) }).dev, 24 * MIN);
  assert.equal(pesosDe(h, { nivel: "normal", antesDe: em(10_000) }).seguranca, PESOS.seguranca);
  assert.deepEqual(pesosDe(h, { nivel: "normal", antesDe: em(-1) }), PESOS);
});

test("medir-tempo.mjs: só lê, numa transação que o banco recusa se escrever", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  for (let i = 0; i < 9; i++) {
    const { eventos } = historia({ inicio: i * 1000, devs: [8 + i, 8] });
    const { rows: [{ numero }] } = await banco.consultar("insert into esteira_cards (agente, pessoa, titulo, pedido, conversa, nivel, estado, etapa) values ('dev', 'x', 'Segredo do cliente', 'p', gen_random_uuid(), 'normal', 'feito', 'review') returning numero");
    for (const e of eventos) await banco.consultar("insert into esteira_eventos (card, tipo, dados, quando) values ($1, $2, $3, $4)", [numero, e.tipo, JSON.stringify(e.dados), e.quando]);
  }
  const linhas = [];
  await medir(banco, { dizer: (l) => linhas.push(l) });
  const texto = linhas.join("\n");
  assert.match(texto, /9 cards terminados/); assert.match(texto, /dentro da faixa/); assert.doesNotMatch(texto, /Segredo/);
  await assert.rejects(soLeitura(banco, (q) => q.consultar("delete from esteira_eventos")), /read-only/);
});

test("honestidade: deixando um de fora, a faixa acerta perto dos 80% prometidos", () => {
  const r = sorteio(7);
  const lista = Array.from({ length: 80 }, (_, i) => historia({
    numero: i + 1, inicio: i * 5000, repo: r() < 0.5 ? "a/b" : "c/d", grill: logNormal(r, 4, 0.4), produto: logNormal(r, 5, 0.4),
    devs: Array.from({ length: 1 + Math.floor(r() * 4) }, () => logNormal(r, 12, 0.5)), qa: logNormal(r, 9, 0.4), review: logNormal(r, 5, 0.4), conserto: r() < 0.3 ? logNormal(r, 8, 0.5) : 0,
  }));
  const m = deixarUmDeFora(lista, { ligadas: LIGADAS });
  assert.equal(m.cards, 80); assert.equal(m.semFaixa, 0);
  assert.ok(m.acerto >= 0.7 && m.acerto <= 0.95, `acerto ${m.acerto}`);
  // Com os 12 de hoje, divididos em três níveis, quase nada ganha faixa: é o certo.
  const poucos = deixarUmDeFora(lista.slice(0, 12).map((h, i) => ({ ...h, card: { ...h.card, nivel: ["rapida", "normal", "cuidadosa"][i % 3] } })), { ligadas: LIGADAS });
  assert.equal(poucos.pontos, 0); assert.ok(poucos.semFaixa > 0); assert.equal(poucos.acerto, null);
});
