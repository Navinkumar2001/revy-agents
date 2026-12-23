import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { bancoDeTeste, semBanco } from "../testes/banco-teste.mjs";
import { cardDaConversa, cardsDaOrigem, criarCard, esperandoDeploy, evento, eventos, lerCard, listarCards, mudar, proximoNaFila, reposUsados, vencidosParaLimpar } from "./cards.mjs";

const novo = (banco, extra = {}) => criarCard(banco, { agente: "dev", pessoa: "gustavo", repo: "gustavocardoso/x", projeto: "x", titulo: "T", pedido: "P", conversa: randomUUID(), ...extra });
const DIA = 24 * 3600 * 1000;

test("criar e ler: nasce em grill, etapa grill, volta 0, retomar false", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const c = await novo(banco);
  assert.equal(c.estado, "grill");
  assert.equal(c.etapa, "grill");
  assert.equal(c.volta, 0);
  assert.equal(c.retomar, false);
  assert.equal(c.tela, null);
  assert.deepEqual(c.falhas, {});
  assert.deepEqual(await lerCard(banco, c.numero), c);
  assert.equal(await lerCard(banco, 99999), null);
  assert.equal((await listarCards(banco, { agente: "dev", estados: ["grill"] })).length, 1);
  assert.equal((await listarCards(banco, { agente: "dev", estados: ["feito"] })).length, 0);
});

test("origem: vários cards na mesma conversa de origem, cada um com a conversa dele; sem origem, nada muda", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true }), origem = randomUUID();
  const antigo = await novo(banco), a = await novo(banco, { origem, nivel: "rapida" }), b = await novo(banco, { origem }), alheio = await novo(banco, { origem, pessoa: "outra" });
  assert.deepEqual([antigo.origem, antigo.ordem, antigo.nivel, a.nivel], [null, null, null, "rapida"]);
  assert.deepEqual((await cardsDaOrigem(banco, origem, { pessoa: "gustavo" })).map((c) => c.numero), [a.numero, b.numero]);
  assert.equal((await cardsDaOrigem(banco, origem)).at(-1).numero, alheio.numero);
  assert.notEqual(a.conversa, b.conversa);
  assert.equal(await cardDaConversa(banco, origem), null, "a conversa do chat não é a de nenhum card");
});

test("fila: vale o lugar escolhido; sem ele, o número", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const [a, b, c] = [await novo(banco), await novo(banco), await novo(banco)];
  for (const x of [a, b, c]) await mudar(banco, x.numero, { estado: "na-fila" });
  await mudar(banco, c.numero, { ordem: a.numero - 1 });
  assert.deepEqual((await listarCards(banco, { fila: true })).map((x) => x.numero), [c.numero, a.numero, b.numero]);
  assert.deepEqual((await listarCards(banco)).map((x) => x.numero), [a.numero, b.numero, c.numero], "a lista da tela segue pelo número");
  assert.equal((await proximoNaFila(banco, new Date())).numero, c.numero);
});

test("cardDaConversa acha o card pela conversa", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const conversa = randomUUID();
  const c = await novo(banco, { conversa });
  await novo(banco);
  assert.equal((await cardDaConversa(banco, conversa)).numero, c.numero);
  assert.equal(await cardDaConversa(banco, randomUUID()), null);
});

test("mudar com despacho de outra rodada devolve null e nada muda", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const c = await novo(banco);
  await mudar(banco, c.numero, { despacho: "b" });
  assert.equal(await mudar(banco, c.numero, { estado: "fazendo" }, { despacho: "a" }), null);
  assert.equal((await lerCard(banco, c.numero)).estado, "grill");
  assert.equal((await mudar(banco, c.numero, { estado: "fazendo", semProgresso: 1 }, { despacho: "b" })).estado, "fazendo");
  assert.equal((await lerCard(banco, c.numero)).semProgresso, 1);
});

test("mudar com `de`: só grava se o card está num dos estados", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const c = await novo(banco);
  assert.equal(await mudar(banco, c.numero, { estado: "fazendo" }, { de: ["na-fila"] }), null);
  assert.equal((await lerCard(banco, c.numero)).estado, "grill");
  assert.equal((await mudar(banco, c.numero, { estado: "na-fila" }, { de: ["grill", "fazendo"] })).estado, "na-fila");
});

test("mudar com `nivelDe`: só grava se o nível e o mínimo são os do card lido; nível fora da lista é recusado", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const c = await novo(banco);
  assert.deepEqual([c.nivel, c.nivelMinimo], [null, null]);
  const n = await mudar(banco, c.numero, { nivel: "normal" }, { nivelDe: c });
  assert.equal(n.nivel, "normal");
  assert.equal(await mudar(banco, c.numero, { nivel: "rapida" }, { nivelDe: c }), null);
  await mudar(banco, c.numero, { nivelMinimo: "cuidadosa" });
  assert.equal(await mudar(banco, c.numero, { nivel: "rapida" }, { nivelDe: n }), null, "o mínimo subiu no meio");
  assert.equal((await lerCard(banco, c.numero)).nivel, "normal");
  await assert.rejects(mudar(banco, c.numero, { nivel: "urgente" }), /check/);
});

test("mudar para feito grava fim; tela e retomar gravam", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const c = await novo(banco);
  const m = await mudar(banco, c.numero, { tela: false, retomar: true });
  assert.equal(m.tela, false);
  assert.equal(m.retomar, true);
  assert.equal(m.fim, null);
  const f = await mudar(banco, c.numero, { estado: "feito" });
  assert.ok(f.fim instanceof Date);
});

test("estado fora dos 8 dá erro do banco", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const c = await novo(banco);
  await assert.rejects(mudar(banco, c.numero, { estado: "inventado" }), /check/);
});

test("proximoNaFila pula retomar_em no futuro e devolve o mais antigo", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const agora = new Date();
  const a = await novo(banco);
  const b = await novo(banco);
  const c = await novo(banco);
  await mudar(banco, a.numero, { estado: "na-fila", retomarEm: new Date(agora.getTime() + DIA) });
  await mudar(banco, b.numero, { estado: "na-fila" });
  await mudar(banco, c.numero, { estado: "na-fila" });
  assert.equal((await proximoNaFila(banco, agora)).numero, b.numero);
  assert.equal((await proximoNaFila(banco, new Date(agora.getTime() + 2 * DIA))).numero, a.numero);
});

test("vencidosParaLimpar devolve só o feito antigo e some depois de limpoEm", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const agora = new Date();
  const velho = await novo(banco);
  const recente = await novo(banco);
  await mudar(banco, velho.numero, { estado: "feito", fim: new Date(agora.getTime() - 8 * DIA) });
  await mudar(banco, recente.numero, { estado: "cancelado", fim: new Date(agora.getTime() - DIA) });
  assert.deepEqual((await vencidosParaLimpar(banco, agora)).map((x) => x.numero), [velho.numero]);
  await mudar(banco, velho.numero, { limpoEm: agora });
  assert.deepEqual(await vencidosParaLimpar(banco, agora), []);
});

test("resposta duas vezes ao mesmo id: só a primeira grava; outro card grava", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const a = await novo(banco);
  const b = await novo(banco);
  assert.equal(await evento(banco, a.numero, "resposta", { id: "p1", texto: "sim" }), true);
  assert.equal(await evento(banco, a.numero, "resposta", { id: "p1", texto: "não" }), false);
  assert.equal((await eventos(banco, a.numero)).filter((e) => e.tipo === "resposta").length, 1);
  assert.equal(await evento(banco, b.numero, "resposta", { id: "p1" }), true);
  assert.equal(await evento(banco, a.numero, "pergunta", { id: "p1" }), true);
  assert.equal(await evento(banco, a.numero, "pergunta", { id: "p1" }), true);
});

test("respostas simultâneas à mesma pergunta: exatamente uma vale", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const a = await novo(banco);
  const r = await Promise.all(Array.from({ length: 5 }, (_, i) => evento(banco, a.numero, "resposta", { id: "p9", texto: String(i) })));
  assert.equal(r.filter(Boolean).length, 1);
  assert.equal((await eventos(banco, a.numero)).length, 1);
});

test("eventos respeita desde e a ordem", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const a = await novo(banco);
  await evento(banco, a.numero, "x", { n: 1 });
  await evento(banco, a.numero, "x", { n: 2 });
  const todos = await eventos(banco, a.numero);
  assert.deepEqual(todos.map((e) => e.dados.n), [1, 2]);
  assert.deepEqual((await eventos(banco, a.numero, { desde: todos[0].id })).map((e) => e.dados.n), [2]);
});

test("card nasce sem repo nem projeto e guarda o modelo", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const c = await criarCard(banco, { agente: "dev", pessoa: "gustavo", titulo: "T", pedido: "P", conversa: randomUUID() });
  assert.equal(c.repo, null);
  assert.equal(c.projeto, null);
  assert.equal(c.modelo, null);
  const m = await criarCard(banco, { agente: "dev", pessoa: "gustavo", titulo: "T", pedido: "P", conversa: randomUUID(), modelo: "sonnet" });
  assert.equal(m.modelo, "sonnet");
  assert.equal((await lerCard(banco, m.numero)).modelo, "sonnet");
});

test("card guarda o esforço escolhido no Novo pedido; sem ele, null", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const c = await criarCard(banco, { agente: "dev", pessoa: "gustavo", titulo: "T", pedido: "P", conversa: randomUUID(), modelo: "claude-code-deepseek", esforco: "max" });
  assert.deepEqual([c.modelo, c.esforco], ["claude-code-deepseek", "max"]);
  assert.equal((await lerCard(banco, c.numero)).esforco, "max");
  assert.equal((await criarCard(banco, { agente: "dev", pessoa: "gustavo", titulo: "T", pedido: "P", conversa: randomUUID() })).esforco, null);
  assert.equal((await mudar(banco, c.numero, { esforco: "low" })).esforco, "low");
});

test("mudar grava repo, projeto e modelo", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const c = await novo(banco);
  const depois = await mudar(banco, c.numero, { repo: "acme/app", projeto: null, modelo: "opus" });
  assert.equal(depois.repo, "acme/app");
  assert.equal(depois.projeto, null);
  assert.equal(depois.modelo, "opus");
});

test("reposUsados: distintos do agente, do card mais novo ao mais velho", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  await novo(banco, { repo: "acme/app" });
  await novo(banco, { repo: "gustavocardoso/x" });
  await novo(banco, { repo: "acme/app" });
  await novo(banco, { repo: null, projeto: null });
  await novo(banco, { agente: "outro", repo: "zzz/z" });
  assert.deepEqual(await reposUsados(banco, { agente: "dev" }), ["acme/app", "gustavocardoso/x"]);
  assert.deepEqual(await reposUsados(banco, { agente: "dev", limite: 1 }), ["acme/app"]);
});

test("esperandoDeploy: entrou com commit dos últimos 7 dias, sem no-ar depois dele", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const agora = new Date("2026-12-13T17:00:00Z");
  const a = await novo(banco), b = await novo(banco), c = await novo(banco), d = await novo(banco), e = await novo(banco);
  const dados = (commit) => ({ commit, repo: "gustavocardoso/x", por: "pr" });
  await evento(banco, a.numero, "entrou", dados("a".repeat(40)));
  await evento(banco, b.numero, "entrou", dados("b".repeat(40)));
  await evento(banco, b.numero, "no-ar", { commit: "b".repeat(40), quando: agora.toISOString() });
  await evento(banco, c.numero, "entrou", dados(null));
  await evento(banco, d.numero, "entrou", dados("d".repeat(40)));
  await banco.consultar("update esteira_eventos set quando = $1 where card = $2", [new Date(agora.getTime() - 8 * DIA), d.numero]);
  // Duas PRs no mesmo card: o no-ar da primeira não cobre a segunda.
  await evento(banco, e.numero, "entrou", dados("e".repeat(40)));
  await evento(banco, e.numero, "no-ar", { commit: "e".repeat(40), entrou: 0 });
  const lista = await esperandoDeploy(banco, agora);
  assert.deepEqual(lista.map((x) => x.card.numero).sort(), [a.numero, e.numero].sort());
  const dela = lista.find((x) => x.card.numero === a.numero);
  assert.equal(dela.card.titulo, "T");
  assert.deepEqual([dela.entrou.commit, dela.entrou.repo, dela.entrou.por], ["a".repeat(40), "gustavocardoso/x", "pr"]);
  assert.equal(typeof dela.entrou.id, "number");
});
