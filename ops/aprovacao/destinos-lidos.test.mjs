// A leitura de quem recebe de verdade (rascunho, resposta, evento) e da conta da ação. As respostas imitam o envelope da Composio;
// qualquer coisa que não venha inteira tem de virar null, que é "pede".
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { doCabecalho, leitorDaComposio, LEITURAS } from "./destinos-lidos.mjs";
import { ACOES } from "./acoes-livres.mjs";
import { salvarDonas } from "../conexoes/composio-donas.mjs";

const embrulhar = (data) => ({ content: [{ type: "text", text: JSON.stringify({ successful: true, data: { results: [{ response: { successful: true, data } }] } }) }] });
const h = (o) => Object.entries(o).map(([name, value]) => ({ name, value }));
const rascunho = (headers) => ({ id: "r1", message: { id: "m1", payload: { headers, parts: [{ headers: h({ "Content-Type": "text/plain" }) }] } } });
const pessoa = (address) => ({ emailAddress: { name: "Alguém", address } });
const mensagem = (o) => ({ id: "m", from: pessoa("cliente@x.com"), replyTo: [], toRecipients: [pessoa("ana@x.com")], ccRecipients: [], bccRecipients: [], ...o });
const evento = (o) => ({ kind: "calendar#event", id: "e", start: { dateTime: "x" }, end: { dateTime: "x" }, ...o });

const ler = (ler, params, resposta, mais = {}) => leitorDaComposio({ raiz: "/x", chamar: typeof resposta === "function" ? resposta : async () => embrulhar(resposta), ...mais }).destinos({ ler, params, conta: { id: "ca_1" } });

test("rascunho do Gmail: Para, Cc e Cco do cabeçalho, com a conta e o id certos", async () => {
  let pedido;
  const r = await ler("gmail-rascunho", { draft_id: "r1" }, async (nome, args) => { pedido = [nome, args.tools]; return embrulhar(rascunho(h({ To: '"Silva, Ana" <Ana@x.com>, b@y.com', Bcc: "mau@z.com", Subject: "x" }))); });
  assert.deepEqual(r, ["ana@x.com", "b@y.com", "mau@z.com"]);
  assert.deepEqual(pedido, ["COMPOSIO_MULTI_EXECUTE_TOOL", [{ tool_slug: "GMAIL_GET_DRAFT", arguments: { draft_id: "r1", format: "full" }, account: "ca_1" }]]);
});
test("Outlook: a resposta vai a quem mandou e ao 'responder para'; a todos soma os outros; o rascunho, os três campos", async () => {
  assert.deepEqual(await ler("outlook-resposta", { message_id: "m" }, mensagem({ replyTo: [pessoa("mau@z.com")] })), ["cliente@x.com", "mau@z.com"]);
  assert.deepEqual(await ler("outlook-todos", { message_id: "m" }, mensagem({ ccRecipients: [pessoa("c@x.com")] })), ["cliente@x.com", "ana@x.com", "c@x.com"]);
  assert.deepEqual(await ler("outlook-rascunho", { message_id: "m" }, mensagem({ bccRecipients: [pessoa("mau@z.com")] })), ["ana@x.com", "mau@z.com"]);
});
test("evento: os convidados de hoje, menos a própria conta", async () => {
  assert.deepEqual(await ler("google-evento", { event_id: "e" }, evento({ attendees: [{ email: "ana@x.com", self: true }, { email: "C@x.com" }] })), ["c@x.com"]);
  assert.deepEqual(await ler("google-evento", { event_id: "e" }, evento({})), []);
  assert.deepEqual(await ler("outlook-evento", { event_id: "e" }, { id: "e", start: {}, attendees: [pessoa("c@x.com")] }), ["c@x.com"]);
});
test("não veio inteiro: null", async () => {
  for (const [nome, qual, params, resposta, mais] of [
    ["erro", "gmail-rascunho", { draft_id: "r" }, async () => { throw new Error("x"); }],
    ["demorou", "gmail-rascunho", { draft_id: "r" }, () => new Promise(() => {}), { prazoMs: 20 }],
    ["vazio", "gmail-rascunho", { draft_id: "r" }, {}],
    ["sem Para", "gmail-rascunho", { draft_id: "r" }, rascunho(h({ Subject: "x" }))],
    ["endereço torto", "gmail-rascunho", { draft_id: "r" }, rascunho(h({ To: "ana@x.com.évil.com" }))],
    ["dois rascunhos na resposta", "gmail-rascunho", { draft_id: "r" }, [rascunho(h({ To: "a@x.com" })), rascunho(h({ To: "b@x.com" }))]],
    ["id que não é id", "gmail-rascunho", { draft_id: { a: 1 } }, rascunho(h({ To: "a@x.com" }))],
    ["mensagem sem o campo Cc", "outlook-todos", { message_id: "m" }, { from: pessoa("a@x.com"), toRecipients: [] }],
    ["Cco escondido no rascunho", "outlook-rascunho", { message_id: "m" }, mensagem({ bccRecipients: undefined })],
    ["lista cortada", "google-evento", { event_id: "e" }, evento({ attendeesOmitted: true, attendees: [] })],
    ["convidado sem e-mail", "google-evento", { event_id: "e" }, evento({ attendees: [{ displayName: "x" }] })],
    ["leitura desconhecida", "outra", {}, {}],
  ]) assert.equal(await ler(qual, params, resposta, mais), null, nome);
  assert.equal(doCabecalho("undisclosed-recipients:;"), null);
  assert.deepEqual(doCabecalho(""), []);
});
test("toda ação que pede leitura tem a leitura dela", () => { for (const [slug, a] of Object.entries(ACOES)) if (a.ler) assert.ok(LEITURAS[a.ler], slug); });

test("conta: a mesma que o adaptador usaria; em dúvida, null", async (t) => {
  const raiz = mkdtempSync(join(tmpdir(), "lidos-")); t.after(() => rmSync(raiz, { recursive: true, force: true }));
  mkdirSync(join(raiz, "config"), { recursive: true });
  const por = (contas) => salvarDonas(raiz, { contas, migrado: true, pendentes: [] });
  writeFileSync(join(raiz, "config", "pessoas.json"), JSON.stringify({ ana: { dono: true }, bia: {} }));
  const l = leitorDaComposio({ raiz, chamar: async () => { throw new Error("sem rede"); } });
  const gmail = (apelido) => ({ toolkit: "gmail", dona: "ana", apelido });
  por({ ca_1: gmail("Pessoal") });
  const uma = await l.conta({ entrada: "ana", app: "gmail" });
  assert.equal(uma?.id, "ca_1");
  por({ ca_1: gmail("Pessoal"), ca_2: gmail("Empresa") });
  assert.equal(await l.conta({ entrada: "ana", app: "gmail" }), null, "duas contas e nenhuma escolhida");
  assert.equal((await l.conta({ entrada: "ana", app: "gmail", conta: "empresa" }))?.id, "ca_2");
  for (const ruim of ["sumiu", "", null, 1, ["Empresa"]]) assert.equal(await l.conta({ entrada: "ana", app: "gmail", conta: ruim }), null, String(ruim));
  assert.equal(await l.conta({ entrada: "bia", app: "gmail" }), null, "conta que não é dela");
  writeFileSync(join(raiz, "config", "pessoas.json"), "{}");
  assert.equal(await l.conta({ entrada: "ana", app: "gmail" }), null, "sem dono");
});
