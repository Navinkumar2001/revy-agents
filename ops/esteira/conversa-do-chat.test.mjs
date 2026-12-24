import assert from "node:assert/strict";
import test from "node:test";
import { acaoDe, avisosDoCard, desdeQuando, papeisDe } from "./conversa-do-chat.mjs";

const card = (mais = {}) => ({ numero: 12, titulo: "Arruma o login", criado: "2026-12-23T10:00:00Z", estado: "fazendo", etapa: "dev", pr: null, ...mais });
const ev = (id, tipo, dados = {}) => ({ id, tipo, dados, quando: `t${id}` });
const Q = (id, question = "Qual cor?") => ({ id, perguntas: [{ question, options: [{ label: "Azul" }] }] });
const tipos = (l) => l.map((a) => a.tipo);

test("papéis: cada etapa é de alguém; a revisão pode ter dois; pronta não é de ninguém", () => {
  const nomes = (c, e) => papeisDe(c, e).map((p) => p.nome);
  assert.deepEqual(nomes(card({ estado: "grill", etapa: "grill" })), ["PM"]);
  assert.deepEqual(nomes(card({ estado: "grill", etapa: "produto" })), ["PM"]);
  assert.deepEqual(nomes(card({ estado: "grill", etapa: "design" })), ["Designer"]);
  assert.deepEqual(nomes(card({ estado: "na-fila" })), ["Dev"]);
  assert.deepEqual(nomes(card({ estado: "grill", etapa: null })), ["PM"]);
  assert.deepEqual(nomes(card({ etapa: "qa" })), ["QA"]);
  assert.deepEqual(nomes(card({ etapa: "review" }), [ev(1, "etapa", { etapa: "review", despacho: "d" }), ev(2, "etapa", { etapa: "seguranca", despacho: "d" })]), ["Reviewer", "Segurança"]);
  for (const estado of ["pr-pronta", "feito", "cancelado", "conferir"]) assert.deepEqual(nomes(card({ estado })), []);
});

test("a ação aberta: uma só, e nenhuma quando o trabalho anda sozinho", () => {
  assert.equal(acaoDe(card()), null);
  assert.deepEqual(acaoDe(card({ estado: "grill" }), { pergunta: Q("q1") }), { tipo: "responder", pergunta: Q("q1") });
  assert.deepEqual(acaoDe(card({ estado: "spec-para-aprovar" })), { tipo: "aprovar" });
  assert.deepEqual(acaoDe(card({ estado: "travou" }), { parado: true }), { tipo: "retomar", parado: true });
  assert.deepEqual(acaoDe(card({ estado: "travou" }), { decidir: true }), { tipo: "decidir" });
  assert.deepEqual(acaoDe(card({ estado: "pr-pronta", pr: "u" })), { tipo: "pr", pr: "u" });
});

test("avisos: um por fato, na ordem; devolvida pela revisão não aparece", () => {
  const l = avisosDoCard(card({ estado: "pr-pronta", pr: "u" }), [ev(1, "etapa", { etapa: "grill" }), ev(2, "pergunta", Q("q1")), ev(3, "resposta", { id: "q1", respostas: { "Qual cor?": "Azul" } }),
    ev(4, "fato", { estado: "spec-para-aprovar" }), ev(5, "aprovado"), ev(6, "etapa", { etapa: "dev" }), ev(7, "volta", { origem: "review" }), ev(8, "barrou", { etapa: "review", barrou: true }), ev(9, "fato", { estado: "pr-pronta", pr: "u" })]);
  assert.deepEqual(tipos(l), ["criada", "duvida", "plano", "pr-pronta"]);
  assert.deepEqual(l.map((a) => a.aberto), [false, false, false, true]);
  assert.deepEqual(l[1].respostas, { "Qual cor?": "Azul" });
  assert.equal(l[1].papel.nome, "PM");
  // Quando o dono respondeu e quando aprovou: a tela põe a linha dessa hora na conversa.
  assert.deepEqual(l.map((a) => [a.fechado ?? null, a.aprovado ?? null]), [[null, null], [ev(3).quando, null], [ev(5).quando, true], [null, null]]);
  assert.equal(l[3].pr, "u");
  assert.equal(new Set(l.map((a) => a.id)).size, 4);
});

test("avisos: a pergunta refeita depois do reinício é a mesma dúvida, com o id novo; outra pergunta é outra", () => {
  const eventos = [ev(1, "pergunta", Q("q1")), ev(2, "etapa", { etapa: "grill" }), ev(3, "pergunta", Q("q2"))];
  const l = avisosDoCard(card({ estado: "grill", etapa: "grill" }), eventos, { pergunta: { id: "q2" } }).filter((a) => a.tipo === "duvida");
  assert.equal(l.length, 1);
  assert.deepEqual([l[0].id, l[0].pergunta.id, l[0].aberto], ["duvida-q1", "q2", true]);
  assert.equal(avisosDoCard(card(), [...eventos, ev(4, "pergunta", Q("q3", "E o tamanho?"))]).filter((a) => a.tipo === "duvida").length, 2);
  assert.equal(avisosDoCard(card(), [ev(1, "pergunta", Q("q1")), ev(2, "resposta", { id: "q1", respostas: { a: "b" } }), ev(3, "pergunta", Q("q2"))]).filter((a) => a.tipo === "duvida").length, 2, "já respondida: perguntar de novo é outra dúvida");
});

test("avisos: travou leva o motivo limpo e quem estava com ela; destravada, fecha", () => {
  const eventos = [ev(1, "etapa", { etapa: "qa" }), ev(2, "fato", { estado: "travou", motivo: "token abc" })];
  const [, t] = avisosDoCard(card({ estado: "travou", etapa: "qa" }), eventos, { limpar: (x) => x.replace("abc", "•••") });
  assert.deepEqual([t.tipo, t.motivo, t.papel.nome, t.aberto], ["travou", "token •••", "QA", true]);
  assert.equal(avisosDoCard(card({ estado: "fazendo" }), eventos)[1].aberto, false);
});

test("avisos: cada merge é um aviso, pelo botão ou pelo GitHub, com a PR dele e se já está no ar", () => {
  const url = (n) => `https://github.com/a/b/pull/${n}`, feito = card({ estado: "feito", pr: url(2) });
  const naMain = (eventos) => avisosDoCard(feito, eventos).filter((a) => a.tipo === "na-main").map((a) => [a.quando, a.pr, a.noAr ?? false]);
  const botao = [ev(1, "fato", { estado: "pr-pronta", pr: url(1) }), ev(2, "main", { commit: "abc" }), ev(3, "entrou", { commit: "abcdef", por: "main" })];
  assert.deepEqual(naMain(botao), [["t2", url(1), false]], "os dois eventos do botão são um merge só");
  assert.deepEqual(naMain([ev(1, "fato", { estado: "pr-pronta", pr: url(1) }), ev(2, "feito"), ev(3, "entrou", { por: "pr" })]), [["t3", url(1), false]]);
  // O dono pediu um ajuste depois do merge: a PR nova é outro cartão.
  const dois = [...botao, ev(4, "no-ar"), ev(5, "volta", { origem: "dono" }), ev(6, "fato", { estado: "pr-pronta", pr: url(2) }), ev(7, "entrou", { por: "pr" })];
  assert.deepEqual(naMain(dois), [["t2", url(1), true], ["t7", url(2), false]]);
  assert.deepEqual(naMain([ev(2, "main")]), [["t2", url(2), false]], "tarefa antiga, sem o fato");
});

test("avisos: mandada para a main pelo dono vira um aviso, na hora em que foi", () => {
  const l = avisosDoCard(card({ estado: "feito" }), [ev(1, "fato", { estado: "pr-pronta", pr: "u" }), ev(2, "main", { main: "main", commit: "abc" }), ev(3, "fato", { estado: "feito" })]);
  assert.deepEqual(tipos(l), ["criada", "pr-pronta", "na-main"]);
  assert.deepEqual([l[2].id, l[2].quando, l[2].aberto, l[2].numero], ["main-2", "t2", false, 12]);
});

test("desde quando: a hora em que pediu o dono ou voltou a andar; trocar de etapa sozinha não muda", () => {
  const desde = (c, eventos, pergunta = null) => { const x = card(c); return desdeQuando(x, eventos, { acao: acaoDe(x, { pergunta }), avisos: avisosDoCard(x, eventos, { pergunta }) }); };
  const andou = [ev(1, "etapa", { etapa: "grill" }), ev(2, "pergunta", Q("q1"))];
  assert.equal(desde({ estado: "grill" }, [ev(1, "etapa", { etapa: "grill" })]), card().criado);
  assert.equal(desde({ estado: "grill" }, andou, { id: "q1" }), "t2");
  andou.push(ev(3, "resposta", { id: "q1", respostas: { "Qual cor?": "Azul" } }), ev(4, "etapa", { etapa: "produto" }));
  assert.equal(desde({ estado: "grill", etapa: "produto" }, andou), "t3");
  andou.push(ev(5, "fato", { estado: "spec-para-aprovar" }));
  assert.equal(desde({ estado: "spec-para-aprovar" }, andou), "t5");
  andou.push(ev(6, "aprovado"), ev(7, "etapa", { etapa: "dev" }), ev(8, "volta", { origem: "review" }), ev(9, "retomado"), ev(10, "etapa", { etapa: "qa" }));
  assert.equal(desde({ etapa: "qa" }, andou), "t6");
  andou.push(ev(11, "fato", { estado: "pr-pronta" }), ev(12, "comentario-terceiro", { id: "c" }));
  assert.equal(desde({ estado: "pr-pronta" }, andou), "t11");
  assert.equal(desde({}, [...andou, ev(13, "volta", { origem: "dono" }), ev(14, "etapa", { etapa: "dev" })]), "t13");
  assert.equal(desde({ estado: "travou", atualizado: "u" }, []), "u", "tarefa de antes do fato gravado");
});
