import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { registroNoBanco } from "./aprovacao.mjs";
import { bancoDeTeste, semBanco } from "../testes/banco-teste.mjs";
import { EXECUCOES_COM_SIM, contarArriscada, decidirNaRotina, liberarAcao, liberarArriscada, nomeComum, prontasParaLiberar, validarAcoes, versaoDaRotina, vinculosEmMemoria, vinculosNoBanco } from "./rotinas.mjs";
import { rotinasDoTimer } from "../operacao/timer.mjs";
import { arquivoCrons, arquivoPessoas } from "../comum/caminhos.mjs";

const base = { id: "c1", pessoa: "gustavo", nome: "Resumo", horario: "0 8 * * 1-5", pedido: "resumir e mandar", enviaPara: [] };
const aprovado = (extra = {}) => ({ ...base, acoes: ["composio__GMAIL_SEND_EMAIL", "composio__GMAIL_FETCH_EMAILS"], versao: versaoDaRotina(base), arriscadas: {}, liberadas: [], ...extra });
const EMAIL = "composio__GMAIL_SEND_EMAIL";

function raizCom(crons) {
  const r = mkdtempSync(join(tmpdir(), "rotinas-"));
  mkdirSync(dirname(arquivoPessoas(r)), { recursive: true });
  writeFileSync(arquivoCrons(r), JSON.stringify(crons));
  return r;
}
const lerCron = (r) => JSON.parse(readFileSync(arquivoCrons(r), "utf8"))[0];

test("nome comum e validação da lista", () => {
  assert.equal(nomeComum("composio_gustavo__GMAIL_FETCH_EMAILS"), "composio__GMAIL_FETCH_EMAILS");
  assert.equal(nomeComum("playwright__browser_click"), "playwright__browser_click");
  assert.deepEqual(validarAcoes(undefined), []);
  assert.throws(() => validarAcoes(["a b"]), /acoes/);
  assert.throws(() => validarAcoes(Array(21).fill("x")), /acoes/);
});

test("na lista passa, fora dela pula; arriscada pede sim nas cinco primeiras e depois de liberada passa", () => {
  assert.equal(decidirNaRotina(aprovado(), "composio_gustavo__GMAIL_FETCH_EMAILS", { horas: 2 }), "passa");
  assert.equal(decidirNaRotina(aprovado(), "composio__GOOGLECALENDAR_CREATE_EVENT", {}), "pular");
  assert.equal(decidirNaRotina(aprovado(), EMAIL, { to: "x@y" }), "pedir");
  assert.equal(decidirNaRotina(aprovado({ arriscadas: { [EMAIL]: EXECUCOES_COM_SIM - 1 } }), EMAIL, {}), "pedir");
  assert.equal(decidirNaRotina(aprovado({ arriscadas: { [EMAIL]: EXECUCOES_COM_SIM } }), EMAIL, {}), "passa");
  assert.equal(decidirNaRotina(aprovado({ arriscadas: { [EMAIL]: EXECUCOES_COM_SIM }, liberadas: [EMAIL] }), EMAIL, {}), "passa");
  // Clique arriscado no navegador também conta.
  assert.equal(decidirNaRotina(aprovado({ acoes: ["playwright__browser_click"] }), "playwright__browser_click", { element: "Enviar" }), "pedir");
});

test("editar horário, pedido, enviaPara ou projeto zera a lista, a contagem e a liberação", () => {
  const c = aprovado({ arriscadas: { [EMAIL]: 9 }, liberadas: [EMAIL] });
  for (const mudanca of [{ horario: "0 9 * * 1-5" }, { pedido: "outro" }, { enviaPara: ["vanusa"] }, { projeto: "obra-x" }]) {
    assert.equal(decidirNaRotina({ ...c, ...mudanca }, "composio__GMAIL_FETCH_EMAILS", {}), "pular", JSON.stringify(mudanca));
  }
  assert.equal(decidirNaRotina({ ...c, nome: "outro nome" }, EMAIL, {}), "passa");
});

test("liberar acrescenta a tool; contar soma; o dono libera a arriscada só depois da quinta", () => {
  const r = raizCom([aprovado()]);
  liberarAcao(r, "c1", "composio_gustavo__GOOGLECALENDAR_CREATE_EVENT");
  assert.ok(lerCron(r).acoes.includes("composio__GOOGLECALENDAR_CREATE_EVENT"));
  const dono = { por: "gustavo", ehDono: (p) => p === "gustavo" };
  assert.throws(() => liberarArriscada(r, "c1", EMAIL, dono), /faltam execuções aprovadas: 0 de 5/);
  for (let i = 0; i < EXECUCOES_COM_SIM - 1; i++) contarArriscada(r, "c1", EMAIL);
  assert.deepEqual(prontasParaLiberar(lerCron(r)), []);
  contarArriscada(r, "c1", EMAIL);
  assert.deepEqual(prontasParaLiberar(lerCron(r)), [nomeComum(EMAIL)]);
  assert.deepEqual(prontasParaLiberar({ ...lerCron(r), pedido: "outro pedido" }), []);
  assert.throws(() => liberarArriscada(r, "c1", EMAIL, { ...dono, por: "vanusa" }), /só um dono/);
  liberarArriscada(r, "c1", EMAIL, dono);
  assert.equal(decidirNaRotina(lerCron(r), EMAIL, {}), "passa");
  assert.deepEqual(prontasParaLiberar(lerCron(r)), []);
});

test("vínculos em memória: pular junta sem repetir, aguardar segura o vínculo no encerrar", async () => {
  const v = vinculosEmMemoria();
  await v.marcar("s1", base);
  await v.pular("s1", "composio_gustavo__X_CREATE");
  await v.pular("s1", "composio__X_CREATE");
  assert.deepEqual((await v.encerrar("s1")).puladas, ["composio__X_CREATE"]);
  assert.equal(await v.daSessao("s1"), null);
  await v.marcar("s2", base);
  await v.aguardar("s2", "abc");
  await v.encerrar("s2");
  assert.equal((await v.esperando()).length, 1);
});

test("no banco: o timer marca, o que foi pulado vira pedido de liberar, e o sim aceito retoma a sessão", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const abrirBanco = async () => banco;
  const vinculos = vinculosNoBanco(abrirBanco), registro = registroNoBanco(abrirBanco);
  const enviados = [];
  const rotinas = rotinasDoTimer("x", { abrirBanco, enviar: async (d, texto) => enviados.push([d, texto]) });
  await rotinas.marcar("s1", base);
  assert.equal((await vinculos.daSessao("s1")).cron, "c1");
  await vinculos.pular("s1", "composio__X_CREATE");
  await vinculos.pular("s1", "composio__X_CREATE");
  await rotinas.encerrar("s1", base);
  await rotinas.marcar("s3", base);
  await vinculos.pular("s3", "composio__X_CREATE");
  await rotinas.encerrar("s3", base);
  const liberar = (await registro.listar(0)).filter((r) => r.tipo === "liberar");
  assert.equal(liberar.length, 1);
  assert.equal(liberar[0].agente, "gustavo");
  assert.match(enviados[0][1], /não fiz: composio__X_CREATE\. Quer liberar\?/);
  // Ação arriscada esperando o sim: só o aceito retoma, na mesma sessão.
  await rotinas.marcar("s2", base);
  await registro.gravar({ id: "a".repeat(16), agente: "gustavo", estado: "pendente", criado: Date.now(), titulo: "Gmail send email" });
  await vinculos.aguardar("s2", "a".repeat(16));
  await rotinas.encerrar("s2", base);
  const perguntas = [];
  const perguntar = async (...a) => perguntas.push(a);
  assert.deepEqual(await rotinas.retomar(perguntar), []);
  await registro.trocar({ id: "a".repeat(16), agente: "gustavo", estado: "aceito", criado: Date.now(), titulo: "Gmail send email" }, "pendente");
  assert.deepEqual(await rotinas.retomar(perguntar), ["c1"]);
  assert.deepEqual(perguntas, [["gustavo", "Aprovado: Gmail send email. Pode fazer e terminar a rotina.", "s2"]]);
  assert.deepEqual(await vinculos.esperando(), []);
});

test("risco: médio passa; alto pede nas cinco primeiras e depois só com destinatário novo", () => {
  const AGENDA = "composio__GOOGLECALENDAR_CREATE_EVENT", RASCUNHO = "composio__GMAIL_CREATE_EMAIL_DRAFT";
  const c = aprovado({ acoes: [EMAIL, AGENDA, RASCUNHO], arriscadas: { [EMAIL]: EXECUCOES_COM_SIM }, destinatarios: { [EMAIL]: ["ana@x.com"] } });
  assert.equal(decidirNaRotina(c, AGENDA, { summary: "foco" }), "passa"); // médio: só na agenda de quem pediu
  assert.equal(decidirNaRotina(c, RASCUNHO, { to: "zé@y.com" }), "passa"); // rascunho não chega a ninguém
  assert.equal(decidirNaRotina(c, AGENDA, { summary: "reunião", attendees: ["zé@y.com"] }), "pedir"); // convite é alto
  assert.equal(decidirNaRotina(c, EMAIL, { to: "Ana@X.com" }), "passa");
  assert.equal(decidirNaRotina(c, EMAIL, { to: "ana@x.com", cc: "bia@x.com" }), "pedir");
  assert.equal(decidirNaRotina(c, EMAIL, { to: "zé@y.com" }), "pedir");
  // Liberada à mão também pergunta com destinatário novo.
  assert.equal(decidirNaRotina({ ...c, liberadas: [EMAIL] }, EMAIL, { to: "zé@y.com" }), "pedir");
});

test("contar guarda os destinatários aprovados; mudar a rotina esquece", () => {
  const r = raizCom([aprovado()]);
  for (let i = 0; i < EXECUCOES_COM_SIM; i++) contarArriscada(r, "c1", EMAIL, { to: i % 2 ? "ana@x.com" : "bia@x.com" });
  assert.deepEqual(lerCron(r).destinatarios[EMAIL], ["ana@x.com", "bia@x.com"]);
  assert.equal(decidirNaRotina(lerCron(r), EMAIL, { to: ["bia@x.com", { email: "ana@x.com" }] }), "passa");
  assert.equal(decidirNaRotina(lerCron(r), EMAIL, { to: "cai@x.com" }), "pedir");
  contarArriscada(r, "c1", EMAIL, { to: "cai@x.com" });
  assert.equal(decidirNaRotina(lerCron(r), EMAIL, { to: "cai@x.com" }), "passa");
  liberarAcao(r, "c1", "composio__outra");
  assert.deepEqual(lerCron(r).destinatarios[EMAIL], ["ana@x.com", "bia@x.com", "cai@x.com"]);
  assert.equal(decidirNaRotina({ ...lerCron(r), pedido: "outro pedido" }, EMAIL, { to: "ana@x.com" }), "pular");
});

test("riscosDaRotina: e-mail vira risco com a regra de perguntar; sem ação de risco alto, vazio", async () => {
  const { riscosDaRotina } = await import("./rotinas.mjs");
  const r = riscosDaRotina({ acoes: ["composio__GMAIL_SEND_EMAIL"], enviaPara: ["ana"] });
  assert.match(r[0], /Manda e-mail/);
  assert.match(r.join("\n"), /ana/);
  assert.match(r.at(-1), /5 primeiras execuções e a cada destinatário novo/);
  assert.ok(riscosDaRotina({ acoes: ["composio__GOOGLEDRIVE_DELETE_FILE", "composio__LINKEDIN_CREATE_POST"] }).length <= 5);
  assert.match(riscosDaRotina({ acoes: ["composio__LINKEDIN_CREATE_POST"] }).join(" "), /Publica/);
  assert.deepEqual(riscosDaRotina({ acoes: ["composio__GOOGLESHEETS_BATCH_GET"] }), []);
  assert.deepEqual(riscosDaRotina({}), []);
});

test("o nome da tool vem em minúsculas do gateway e casa com a lista aprovada", () => {
  const r = raizCom([aprovado()]);
  assert.equal(decidirNaRotina(lerCron(r), "composio__gmail_send_email", { to: "a@x.com" }), "pedir");
  contarArriscada(r, "c1", "composio__gmail_send_email", { to: "a@x.com" });
  assert.deepEqual(lerCron(r).arriscadas, { [EMAIL]: 1 });
  assert.deepEqual(lerCron(r).destinatarios, { [EMAIL]: ["a@x.com"] });
  liberarAcao(r, "c1", "composio__gmail_send_email");
  assert.deepEqual(lerCron(r).acoes, [EMAIL, "composio__GMAIL_FETCH_EMAILS"]);
});
