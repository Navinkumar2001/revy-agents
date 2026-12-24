import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { avisoDoPedido, perguntaDoTelegram, precisaDeSim, fraseDaTool, respostaDeTexto } from "../aprovacao/aprovacao.mjs";
import { textoDaPergunta, textoDoAviso } from "../esteira/avisos.mjs";
import { confirmaAbrir, ehConfirmacao } from "../canal/proposta-de-card.mjs";
import { dataDoPedido } from "../../site/publico/idiomas/en-pedidos.mjs";
import { respostasDoTexto } from "../../site/servidor/telegram-painel.mjs";
import { idiomaDoDono, noIdiomaDe, tx, txFrase } from "./texto.mjs";

function casaEm(t, cliente, perfil) {
  const raiz = mkdtempSync(join(tmpdir(), "texto-")), antes = process.env.BRAIN_RAIZ;
  mkdirSync(join(raiz, "config", "perfis"), { recursive: true });
  writeFileSync(join(raiz, "config", "cliente.json"), JSON.stringify(cliente));
  writeFileSync(join(raiz, "config", "pessoas.json"), JSON.stringify({ ana: { dono: true } }));
  if (perfil) writeFileSync(join(raiz, "config", "perfis", "ana.json"), JSON.stringify(perfil));
  process.env.BRAIN_RAIZ = raiz;
  t.after(() => { if (antes === undefined) delete process.env.BRAIN_RAIZ; else process.env.BRAIN_RAIZ = antes; });
}
const PT = /[ãõçáéíóúâêô]|\b(você|para|quer|não)\b/i;

test("a escolha do dono vence o idioma da instalação; em português nada muda", (t) => {
  casaEm(t, { idioma: "en" }, { idioma: "pt" });
  assert.equal(idiomaDoDono(), "pt"); assert.equal(tx`Retomei o card #${3}.`, "Retomei o card #3.");
  casaEm(t, { idioma: "pt" }, { idioma: "en" });
  assert.equal(tx`Retomei o card #${3}.`, "I resumed card #3.");
  assert.equal(tx`Frase sem tradução ${1}`, "Frase sem tradução 1");
});

test("o pedido de aprovação sai inteiro em inglês, com o dado da pessoa como está", (t) => {
  casaEm(t, { idioma: "en" });
  const casos = [
    ["composio__GMAIL_SEND_EMAIL", { recipient_email: "ana@example.com", subject: "Lunch" }, /^\*Do you want to send an email\?\* \(Gmail\)\nTo: ana@example\.com\nSubject: Lunch/],
    ["composio__GOOGLECALENDAR_CREATE_EVENT", { summary: "Board" }, /create the event "Board" in the calendar\?\* \(Google Calendar\)/],
    ["composio__NOTION_CREATE_PAGE", { title: "Plan" }, /Do you want to create "Plan" in Notion\?/],
    ["timesheet_ana__acao_iniciar_relogio", {}, /Do you want to start the clock in the timesheet\?/],
    ["playwright__browser_evaluate", { code: "1" }, /Can I do this\? \*Run code on the page\* \(Browser · your Chrome\)/],
  ];
  for (const [tool, params, espera] of casos) {
    const p = { ...precisaDeSim(tool, params), tool, criado: 1 }, texto = perguntaDoTelegram(p);
    assert.match(texto, espera, tool); assert.match(texto, /Reply yes or no\. Valid for 30 min\.$/);
    assert.doesNotMatch(texto, PT, tool); assert.doesNotMatch(avisoDoPedido(p).corpo, PT, tool);
  }
  for (const tool of ["composio__GMAIL_SEND_EMAIL", "composio__NOTION_CREATE_PAGE", "timesheet_ana__acao_criar_task", "composio__GOOGLEDRIVE_SHARE_FILE"]) assert.doesNotMatch(txFrase(fraseDaTool(tool)), PT, tool);
});

test("card pelo Telegram em inglês, e o dono pode responder em inglês", (t) => {
  casaEm(t, { idioma: "en" });
  assert.equal(textoDoAviso({ estado: "pr-pronta", titulo: "Fix login", repo: "ana/site" }, { segredos: [] }), "PR ready: Fix login (ana/site)");
  assert.match(textoDaPergunta({ numero: 7, titulo: "Fix login" }, [{ question: "Which one?", options: [{ label: "A (Recommended)" }, { label: "B" }] }]), /1\. A \(recommended\)\n2\. B\n\nReply with the number/);
  assert.ok(confirmaAbrir("open the card")); assert.ok(ehConfirmacao("yes"));
  assert.equal(respostaDeTexto("yes"), "aceitar"); assert.equal(respostaDeTexto("no"), "recusar");
});

test("Telegram em inglês: a pergunta do painel, o motivo de quem travou e a resposta pelo rótulo em inglês", (t) => {
  casaEm(t, { idioma: "en" });
  const perguntas = [{ question: "Em qual repo é este pedido?", options: [{ label: "Criar o repo privado ana/loja", description: "Ou escreva outro nome." }, { label: "ana/site" }] }];
  assert.match(textoDaPergunta({ numero: 7, titulo: "Cart" }, perguntas), /Which repo is this request for\?\n1\. Create the private repo ana\/loja\n2\. ana\/site/);
  for (const escrito of ["1", "create the private repo ana/loja", "Criar o repo privado ana/loja"]) assert.deepEqual(respostasDoTexto(perguntas, escrito), { "Em qual repo é este pedido?": "Criar o repo privado ana/loja" }, escrito);
  assert.equal(textoDoAviso({ estado: "travou", titulo: "Cart", repo: "ana/site", motivo: "A etapa qa não fechou duas vezes: falta o qa.md." }, { segredos: [] }), "Stuck: Cart (ana/site): The qa stage failed to finish twice: qa.md is missing.");
  // A pergunta do agente vai como ele a escreveu.
  assert.match(textoDaPergunta({ numero: 7, titulo: "Cart" }, [{ question: "Abrir a loja?", options: [] }]), /Abrir a loja\?/);
});

test("data do cartão em inglês; texto da pessoa parecido com data não muda", () => {
  assert.equal(dataDoPedido("qui 18/12 às 10h30"), "Thu 12/18 at 10:30");
  assert.equal(dataDoPedido("sáb 02/01/2027"), "Sat 01/02/2027");
  assert.equal(dataDoPedido("qui 18/12 às 10h com a Bia"), "qui 18/12 às 10h com a Bia");
});

test("noIdiomaDe: o que sai para outra pessoa vai na língua dela, sem mudar a do dono", async (t) => {
  casaEm(t, { idioma: "pt" });
  writeFileSync(join(process.env.BRAIN_RAIZ, "config", "perfis", "bia.json"), JSON.stringify({ idioma: "en" }));
  const frase = () => tx`Retomei o card #${3}.`;
  assert.equal(frase(), "Retomei o card #3.");
  for (const quem of ["bia", "bia--horta"]) assert.equal(noIdiomaDe(quem, frase), "I resumed card #3.");
  assert.equal(await noIdiomaDe("bia", async () => { await null; return frase(); }), "I resumed card #3.", "vale depois de um await");
  assert.equal(noIdiomaDe("bia", () => noIdiomaDe("ana", frase)), "Retomei o card #3.");
  for (const quem of [null, undefined, ""]) assert.equal(noIdiomaDe(quem, frase), "Retomei o card #3.");
  // O pedido de aprovação e o push dele: quem pediu lê na língua dela; com aprovador, o push é do aprovador.
  const p = { ...precisaDeSim("composio__GMAIL_SEND_EMAIL", { recipient_email: "x@example.com" }), tool: "composio__GMAIL_SEND_EMAIL", criado: 1, agente: "bia--horta" };
  assert.match(perguntaDoTelegram(p), /Do you want to send an email/); assert.doesNotMatch(perguntaDoTelegram(p), PT);
  assert.equal(avisoDoPedido(p).titulo, "Needs your approval");
  assert.equal(avisoDoPedido({ ...p, aprovador: "ana" }).titulo, "Precisa da sua aprovação");
});
