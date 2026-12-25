import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { conferir, decidir, registroEmMemoria, registroNoBanco } from "./aprovacao.mjs";
import { VALIDADE_ATRASADOS_MS } from "../rotinas/constantes.mjs";
import { filaEmMemoria } from "../rotinas/fila.mjs";
import { bancoDeTeste, semBanco } from "../testes/banco-teste.mjs";
import { EXECUCOES_COM_SIM, contarArriscada, detalheDaRotina, liberarAtrasados, pedidoDeAtrasados, perguntaDeAtrasados, decidirNaRotina, liberarAcao, liberarArriscada, ligarRotina, mudarHorarioDaRotina, nomeComum, prontasParaLiberar, validarAcoes, versaoDaRotina, vinculosEmMemoria, vinculosNoBanco } from "./rotinas.mjs";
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

test("a ficha da rotina traz cada ação em palavras, também a ferramenta que o painel não conhece", () => {
  const r = raizCom([aprovado({ acoes: [EMAIL, "lojinha__empacotar_pedido"] })]);
  assert.deepEqual(detalheDaRotina(lerCron(r)).acoes.map((a) => [a.tool, a.frase]), [[nomeComum(EMAIL), "mandar um e-mail pelo Gmail"], ["lojinha__empacotar_pedido", "empacotar pedido no lojinha"]]);
  assert.throws(() => liberarArriscada(r, "c1", "lojinha__carimbar_nota", { por: "ana", ehDono: () => true }), /^Error: "carimbar nota no lojinha" não está nas ações aprovadas desta rotina$/);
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
  assert.match(enviados[0][1], /não fiz: criar no X\. Quer liberar\?/);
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
  assert.deepEqual(perguntas, [["gustavo", "Aprovado: Gmail send email. Pode fazer e terminar a rotina.", "s2", "revy"]]);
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

const lembrete = { ...base, id: "l1", pedido: "Lembrete: pagar a conta", horario: "30 14 12 12 *" };
const arquivo = (r) => readFileSync(arquivoCrons(r), "utf8");

test("ligarRotina: desligar grava ligada false sem apagar nem mexer na versão; religar volta igual ao que era", () => {
  const r = raizCom([aprovado(), { ...base, id: "c2" }]);
  ligarRotina(r, "c2", true); // normaliza o arquivo para o formato de mudarCron
  const antes = arquivo(r);
  const c = ligarRotina(r, "c1", false);
  assert.equal(c.ligada, false);
  const lista = JSON.parse(arquivo(r));
  assert.equal(lista.length, 2);
  assert.equal(lista[0].ligada, false);
  assert.equal(lista[0].pedido, "resumir e mandar");
  assert.equal(lista[0].versao, versaoDaRotina(base));
  assert.equal(decidirNaRotina(lista[0], "composio__GMAIL_FETCH_EMAILS", {}), "passa");
  ligarRotina(r, "c1", true);
  assert.equal(arquivo(r), antes);
  assert.ok(!("ligada" in lerCron(r)));
});

test("ligarRotina: id que não existe, valor que não é booleano e lembrete de uma vez lançam sem mudar o arquivo", () => {
  const r = raizCom([aprovado(), lembrete]);
  const antes = arquivo(r);
  assert.throws(() => ligarRotina(r, "nao", false), /cron nao não existe/);
  assert.throws(() => ligarRotina(r, "c1", "nao"), /ligada: true ou false/);
  assert.throws(() => ligarRotina(r, "l1", false), /lembrete de uma vez não desliga: apague ou mude pela conversa/);
  assert.equal(arquivo(r), antes);
});

test("mudarHorarioDaRotina: troca o horário; versão que valia acompanha e as ações seguem aprovadas", () => {
  const r = raizCom([aprovado({ arriscadas: { [EMAIL]: 3 }, ligada: false })]);
  const c = mudarHorarioDaRotina(r, "c1", " 30  7 * * 1-5 ");
  assert.equal(c.horario, "30 7 * * 1-5");
  const gravado = lerCron(r);
  assert.equal(gravado.horario, "30 7 * * 1-5");
  assert.equal(gravado.versao, versaoDaRotina(gravado));
  assert.deepEqual(gravado.arriscadas, { [EMAIL]: 3 });
  assert.equal(gravado.ligada, false, "a pausa continua");
  assert.equal(decidirNaRotina(gravado, "composio__GMAIL_FETCH_EMAILS", {}), "passa");
});

test("mudarHorarioDaRotina: versão que não valia continua não valendo; sem versão fica sem", () => {
  const r = raizCom([{ ...aprovado(), versao: "velha" }, { ...base, id: "c2" }]);
  mudarHorarioDaRotina(r, "c1", "0 10 * * *");
  mudarHorarioDaRotina(r, "c2", "0 10 * * *");
  const [c1, c2] = JSON.parse(arquivo(r));
  assert.equal(c1.versao, "velha");
  assert.ok(!("versao" in c2));
});

// Decisão 15: ler e gravar no mesmo tick, sem await no meio. Quem trocar por versão assíncrona quebra este teste.
test("ligarRotina e mudarHorarioDaRotina são síncronas: o arquivo já mudou quando a chamada volta", () => {
  const r = raizCom([aprovado()]);
  const a = ligarRotina(r, "c1", false);
  assert.equal(typeof a?.then, "undefined");
  assert.equal(lerCron(r).ligada, false);
  const b = mudarHorarioDaRotina(r, "c1", "0 10 * * *");
  assert.equal(typeof b?.then, "undefined");
  assert.equal(lerCron(r).horario, "0 10 * * *");
  assert.equal(ligarRotina.constructor.name, "Function");
  assert.equal(mudarHorarioDaRotina.constructor.name, "Function");
});

test("mudarHorarioDaRotina: horário inválido, id que não existe e lembrete de uma vez lançam sem mudar o arquivo", () => {
  const r = raizCom([aprovado(), lembrete]);
  const antes = arquivo(r);
  assert.throws(() => mudarHorarioDaRotina(r, "c1", "0 25 * * *"), /horário inválido/);
  assert.throws(() => mudarHorarioDaRotina(r, "nao", "0 9 * * *"), /cron nao não existe/);
  assert.throws(() => mudarHorarioDaRotina(r, "l1", "0 9 * * *"), /lembrete de uma vez muda pela conversa/);
  assert.equal(arquivo(r), antes);
});

test("versão muda com gatilho e não muda as rotinas de horário", () => {
  const horario = { horario: "0 8 * * *", pedido: "p", enviaPara: [] };
  assert.equal(versaoDaRotina(horario), "3fe8d9ca082f0f87"); // valor de antes da entrega de rotina por evento
  const ev = { pedido: "p", enviaPara: [], gatilho: { tipo: "github", alvo: "prs", consulta: "a" } };
  assert.notEqual(versaoDaRotina(ev), versaoDaRotina(horario));
  assert.notEqual(versaoDaRotina(ev), versaoDaRotina({ ...ev, gatilho: { ...ev.gatilho, consulta: "b" } }));
  assert.notEqual(versaoDaRotina(ev), versaoDaRotina({ ...ev, executor: { tipo: "claude-code", conta: "c", repo: "a/b" } }));
  assert.notEqual(versaoDaRotina(ev), versaoDaRotina({ ...ev, entrega: { x: 1 } }));
  // a ordem das chaves do gatilho não muda a versão
  assert.equal(versaoDaRotina(ev), versaoDaRotina({ ...ev, gatilho: { consulta: "a", alvo: "prs", tipo: "github" } }));
});

test("a contagem de sins não libera rotina de evento; a de horário libera; a liberação manual vale nas duas", () => {
  const cheia = { arriscadas: { [EMAIL]: EXECUCOES_COM_SIM } };
  assert.equal(decidirNaRotina(aprovado(cheia), EMAIL, {}), "passa");
  const evento = { ...base, gatilho: { tipo: "github", alvo: "prs", consulta: "is:open" } };
  const deEvento = (extra) => ({ ...evento, acoes: [EMAIL], versao: versaoDaRotina(evento), arriscadas: {}, liberadas: [], ...extra });
  assert.equal(decidirNaRotina(deEvento(cheia), EMAIL, {}), "pedir");
  assert.equal(decidirNaRotina(deEvento({ ...cheia, liberadas: [EMAIL] }), EMAIL, {}), "passa");
});

// --- Tarefa 1.6: "tem N esperando, faço essas também?" ---
const cronEv = { id: "r1", pessoa: "ana", nome: "Revisar PRs", pedido: "revisar", gatilho: { tipo: "github", alvo: "prs", consulta: "is:open" } };
const itemAnt = (n) => ({ id: `a/b#${n}`, titulo: `PR ${n}`, url: null, resumo: {} });
async function comBase(n = 5) {
  const registro = registroEmMemoria(), fila = filaEmMemoria();
  await fila.registrar("r1", Array.from({ length: n }, (_, i) => itemAnt(i + 1)), { estado: "antes", agora: 1000 });
  const pedido = pedidoDeAtrasados(cronEv, n, 1000);
  await registro.gravar(pedido);
  return { registro, fila, pedido };
}

test("pedidoDeAtrasados: campos do registro, validade de 24 h e pergunta em português", () => {
  const p = pedidoDeAtrasados(cronEv, 5, 1000);
  assert.equal(p.tipo, "atrasados");
  assert.equal(p.cron, "r1");
  assert.equal(p.agente, "ana");
  assert.equal(p.chave, "rotina:r1");
  assert.equal(p.n, 5);
  assert.equal(p.estado, "pendente");
  assert.equal(p.onde, "Rotina");
  assert.equal(p.expira, 1000 + VALIDADE_ATRASADOS_MS);
  assert.equal(p.titulo, 'Rodar a rotina "Revisar PRs" nos 5 itens que já esperavam');
  assert.equal(p.hash, null);
  assert.match(perguntaDeAtrasados(cronEv, 5), /^A rotina "Revisar PRs" começou\. Já tem 5 esperando de antes dela\. Faço essas também\? Responda sim ou não\.$/);
});

test("aceito: os itens de antes vão para a fila uma vez; o pedido vira usado", async () => {
  const { registro, fila, pedido } = await comBase(5);
  assert.equal(await fila.proximo(["r1"], 2000), null);
  assert.equal((await decidir(registro, { id: pedido.id, agente: "ana", decisao: "aceitar" }, 2000)).aprovacao.estado, "aceito");
  assert.equal(await liberarAtrasados({ registro, fila, agora: 3000 }), 5);
  assert.equal((await registro.ler(pedido.id)).estado, "usado");
  assert.ok(await fila.proximo(["r1"], 3000));
  assert.equal(await liberarAtrasados({ registro, fila, agora: 4000 }), 0);
});

test("dois processos ao mesmo tempo: só quem ganha a troca libera", async () => {
  const { registro, fila, pedido } = await comBase(3);
  await decidir(registro, { id: pedido.id, agente: "ana", decisao: "aceitar" }, 2000);
  let chamadas = 0;
  const original = fila.liberarAntes.bind(fila);
  fila.liberarAntes = async (...a) => { chamadas++; return original(...a); };
  const n = await Promise.all([liberarAtrasados({ registro, fila, agora: 3000 }), liberarAtrasados({ registro, fila, agora: 3000 })]);
  assert.deepEqual(n.sort(), [0, 3]);
  assert.equal(chamadas, 1);
});

test("recusado, pendente ou vencido: nada roda, nunca", async () => {
  for (const decisao of ["recusar", null, "vencer"]) {
    const { registro, fila, pedido } = await comBase(4);
    if (decisao === "recusar") await decidir(registro, { id: pedido.id, agente: "ana", decisao }, 2000);
    const agora = decisao === "vencer" ? 1000 + VALIDADE_ATRASADOS_MS + 1 : 3000;
    if (decisao === "vencer") assert.equal((await decidir(registro, { id: pedido.id, agente: "ana", decisao: "aceitar" }, agora)).erro, "O pedido expirou.");
    assert.equal(await liberarAtrasados({ registro, fila, agora }), 0);
    assert.equal(await fila.proximo(["r1"], agora + 10 * VALIDADE_ATRASADOS_MS), null);
    assert.equal(await liberarAtrasados({ registro, fila, agora: agora + 10 * VALIDADE_ATRASADOS_MS }), 0);
    assert.equal(await fila.proximo(["r1"], agora + 10 * VALIDADE_ATRASADOS_MS), null);
  }
});

test("aceito há mais de 24 h sem o timer ter rodado: não libera", async () => {
  const { registro, fila, pedido } = await comBase(2);
  await decidir(registro, { id: pedido.id, agente: "ana", decisao: "aceitar" }, 2000);
  assert.equal(await liberarAtrasados({ registro, fila, agora: 1000 + VALIDADE_ATRASADOS_MS + 1 }), 0);
  assert.equal(await fila.proximo(["r1"], 1000 + VALIDADE_ATRASADOS_MS + 1), null);
});

test("pedido de liberar aceito não libera itens de antes", async () => {
  const { registro, fila } = await comBase(2);
  const outro = { ...pedidoDeAtrasados(cronEv, 2, 1000), id: "c3c3c3c3c3c3c3c3", tipo: "liberar", tool: "x__y" };
  await registro.gravar({ ...outro, estado: "aceito", decidido: 2000 });
  assert.equal(await liberarAtrasados({ registro, fila, agora: 3000 }), 0);
  assert.equal(await fila.proximo(["r1"], 3000), null);
});

// Recusado ou vencido, religar e dizer "sim" à pergunta nova solta só o lote novo.
async function itensQueRodam(fila, agora) {
  const rodaram = [];
  for (let p; (p = await fila.proximo(["r1"], agora)); ) { rodaram.push(p.item); await fila.tomar("r1", p.item, agora); await fila.concluir("r1", p.item, { estado: "feito", agora }); }
  return rodaram.sort();
}
for (const [caso, primeira] of [["não", "recusar"], ["24 h sem resposta", null]]) {
  test(`${caso}, religar com itens novos e sim: só os novos rodam`, async () => {
    const { registro, fila, pedido } = await comBase(5);
    if (primeira) await decidir(registro, { id: pedido.id, agente: "ana", decisao: primeira }, 2000);
    else await registro.trocar({ ...pedido, estado: "expirado", decidido: 1000 + VALIDADE_ATRASADOS_MS }, "pendente");
    const depois = 1000 + VALIDADE_ATRASADOS_MS + 5000;
    await fila.registrar("r1", [itemAnt(6), itemAnt(7)], { estado: "antes", agora: depois });
    const novo = pedidoDeAtrasados(cronEv, 2, depois);
    await registro.gravar(novo);
    await decidir(registro, { id: novo.id, agente: "ana", decisao: "aceitar" }, depois + 1);
    assert.equal(await liberarAtrasados({ registro, fila, agora: depois + 2 }), 2);
    assert.deepEqual(await itensQueRodam(fila, depois + 3), ["a/b#6", "a/b#7"]);
  });
}

test("pedido aceito sem o momento da base não libera nada", async () => {
  const { registro, fila, pedido } = await comBase(2);
  const { base, ...semBase } = pedido;
  await registro.trocar({ ...semBase, estado: "aceito", decidido: 2000 }, "pendente");
  assert.equal(await liberarAtrasados({ registro, fila, agora: 3000 }), 0);
});

test("pedido de liberar: título e detalhes dizem a ação em frase; a tool crua fica só em `tool`, que é o que o Liberar grava", async () => {
  const { pedidoDeLiberar, perguntaDeLiberar } = await import("./rotinas.mjs");
  const cron = { id: "c1", pessoa: "gustavo", nome: "Resumo das horas", pedido: "somar as horas" };
  const p = pedidoDeLiberar(cron, "composio_gustavo__GMAIL_SEND_EMAIL", 1000);
  assert.equal(p.tool, "composio__GMAIL_SEND_EMAIL");
  assert.equal(p.titulo, 'Liberar a rotina "Resumo das horas" para mandar um e-mail pelo Gmail');
  assert.deepEqual(p.detalhes, [["Rotina", "Resumo das horas"], ["Ação que ficou de fora", "mandar um e-mail pelo Gmail"]]);
  assert.doesNotMatch(JSON.stringify([p.titulo, p.detalhes]), /GMAIL_SEND_EMAIL/);
  assert.equal(perguntaDeLiberar(cron, ["composio__GMAIL_SEND_EMAIL"]), 'Na rotina "Resumo das horas" não fiz: mandar um e-mail pelo Gmail. Quer liberar? Responda sim ou não.');
});

// O "sim" vale 10 minutos, e o timer pode estar no meio de outra rotina quando ele chega: o prazo conta de quando a rotina é
// retomada, senão o dono aprova, a ação não passa e ele recebe o mesmo pedido de novo.
test("no banco: o sim que esperou o timer ainda vale na retomada, uma vez; gateway que não responde não perde a aprovação", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true }), abrirBanco = async () => banco;
  const vinculos = vinculosNoBanco(abrirBanco), registro = registroNoBanco(abrirBanco), rotinas = rotinasDoTimer(raizCom([base]), { abrirBanco });
  const T = Date.now(), M = 60_000;
  const chamada = { agente: "gustavo", chave: "agent:gustavo:explicit:s1", sessao: "s1", toolName: EMAIL, params: { to: "ana@x.com", body: "oi" }, cron: "c1" };
  const pedir = async (sessao, quando) => {
    await rotinas.marcar(sessao, base);
    const { aprovacao } = await conferir(registro, { ...chamada, chave: `agent:gustavo:explicit:${sessao}`, sessao }, quando);
    await vinculos.aguardar(sessao, aprovacao.id); await rotinas.encerrar(sessao, base);
    await decidir(registro, { id: aprovacao.id, agente: "gustavo", decisao: "aceitar" }, quando + M);
    return aprovacao.id;
  };
  await pedir("s1", T);
  // 41 minutos depois do sim. O gateway está fora: a aprovação fica para a próxima rodada.
  await assert.rejects(rotinas.retomar(async () => { throw new Error("o gateway não respondeu: x"); }, T + 42 * M), /não respondeu/);
  assert.equal((await vinculos.esperando()).length, 1);
  const passou = [];
  const perguntar = async () => { for (const quando of [T + 44 * M, T + 45 * M]) passou.push((await conferir(registro, chamada, quando)).passa); };
  assert.deepEqual(await rotinas.retomar(perguntar, T + 43 * M), ["c1"]);
  assert.deepEqual(passou, [true, false], "a mesma ação passa uma vez só");
  assert.deepEqual(await vinculos.esperando(), []);

  // Dez minutos sem usar depois de retomada: vence como sempre.
  const id = await pedir("s2", T);
  await rotinas.retomar(async () => {}, T + 20 * M);
  assert.equal((await registro.ler(id)).estado, "aceito");
  assert.equal((await conferir(registro, { ...chamada, chave: "agent:gustavo:explicit:s2", sessao: "s2" }, T + 31 * M)).passa, false);

  // Cortada por tempo já trabalhou: não repete. Sim de mais de um dia não vale mais.
  await pedir("s3", T);
  await assert.rejects(rotinas.retomar(async () => { throw new Error("passou do tempo: a rotina não terminou em 30 min"); }, T + 20 * M));
  assert.deepEqual(await vinculos.esperando(), []);
  await pedir("s4", T);
  assert.deepEqual(await rotinas.retomar(async () => assert.fail("retomou sim velho"), T + 25 * 60 * M), []);
  assert.deepEqual(await vinculos.esperando(), []);

  // A retomada que pede outro "sim" continua esperando por ele.
  await pedir("s5", T);
  await rotinas.retomar(async () => { await vinculos.aguardar("s5", "b".repeat(16)); }, T + 20 * M);
  assert.deepEqual((await vinculos.esperando()).map((v) => v.aguardando), ["b".repeat(16)]);
});
