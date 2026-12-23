// A decisão do "Age sozinho" (autonomia.mjs), pura e pela porta dos dois motores (avaliarChamada). O agente é inventado: a regra
// não conhece nome de agente nem de modelo.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { anotarCitados, classeDaAcao, criarAutonomia, destinosCitados, destinosDaAcao, destinosEmMemoria, destinosNoBanco, escopoDaConversa, nomeDaAcao } from "./autonomia.mjs";
import { avaliarChamada, decidir, decidirPeloTexto, ehSempreDeixar, perguntaDoTelegram, publica, registroEmMemoria } from "./aprovacao.mjs";
import { criarAgente, definirAutonomia, lerAgentes, liberarSempre, salvarAgente, tirarSempre } from "../agente/agentes.mjs";
import { bancoDeTeste, semBanco } from "../testes/banco-teste.mjs";

const AG = "zq-agente-7";
const PESSOAS = { ana: { dono: true }, bia: {}, caio: { agirSemAprovacao: true } };
const SOZINHO = { [AG]: { nome: "Zq", autonomia: "sozinho" }, revy: {} };
const EMAIL = "composio_ana--zq-agente-7__GMAIL_SEND_EMAIL";
const CHAVE = "agent:x:explicit:00000000-0000-4000-8000-000000000001";

test("classe da ação: o que é livre, o que sempre pede e o que ninguém classificou", () => {
  const casos = {
    livre: [EMAIL, "composio_ana__GMAIL_REPLY_TO_THREAD", "composio_ana__GMAIL_CREATE_EMAIL_DRAFT", "composio_ana__GOOGLECALENDAR_CREATE_EVENT", "composio_ana__GOOGLECALENDAR_UPDATE_EVENT", "composio_ana__GITHUB_CREATE_A_PULL_REQUEST", "composio_ana__SLACK_SEND_MESSAGE", "linear__acao_create_issue", "a__b__acao_criar_issue", "composio_ana__NOTION_UPDATE_PAGE"],
    "sempre-pede": ["composio_ana__GMAIL_DELETE_MESSAGE", "composio_ana__GOOGLECALENDAR_DELETE_EVENT", "banco__acao_transferir", "loja__acao_comprar", "composio_ana__STRIPE_CREATE_PRODUCT", "composio_ana__GOOGLEDRIVE_CREATE_PERMISSION", "composio_ana__GOOGLEDRIVE_SHARE_FILE", "composio_ana__GITHUB_ADD_COLLABORATOR", "composio_ana__GMAIL_CREATE_FILTER", "composio_ana__PAYPAL_CREATE_ORDER", "whatsapp__acao_enviar_mensagem", "linear__acao_excluir_issue"],
    desconhecida: ["playwright__browser_click", "brain__rodar", "composio_ana__COMPOSIO_MULTI_EXECUTE_TOOL", "x__acao_frobnicate", "composio_ana__GITHUB_MERGE_A_PULL_REQUEST", "Bash", "", null],
  };
  for (const [classe, tools] of Object.entries(casos)) for (const t of tools) {
    const r = classeDaAcao(t);
    if (t === "whatsapp__acao_enviar_mensagem") assert.notEqual(r, "livre", t); else assert.equal(r, classe, String(t));
  }
});

test("parâmetro que abre acesso ou apaga vira sempre-pede, mesmo com verbo livre e no fundo do objeto", () => {
  const T = "composio_ana__GOOGLEDRIVE_UPDATE_FILE";
  for (const p of [{ permissions: [{ role: "reader" }] }, { body: { a: [{ delete_rows: true }] } }, { visibility: "public" }, { private: false }, { opts: { acl: "x" } }])
    assert.equal(classeDaAcao(T, p), "sempre-pede", JSON.stringify(p));
  assert.equal(classeDaAcao(T, { remove_label_ids: ["INBOX"], private: true, permissions: [] }), "livre");
  let fundo = {}; for (let i = 0; i < 20; i++) fundo = { a: fundo };
  assert.equal(classeDaAcao(T, fundo), "sempre-pede", "fundo demais para ler");
});

test("destinos: saem dos campos de destino, não do texto da mensagem; envio sem destino legível é opaco", () => {
  const d = (t, p) => destinosDaAcao(t, p);
  assert.deepEqual(d(EMAIL, { recipient_email: "Maria <Maria@X.com>", cc: ["b@x.com"], body: "fale com fora@z.com" }), { lista: ["b@x.com", "maria@x.com"], opaco: false });
  assert.deepEqual(d("composio_ana__GMAIL_SEND_DRAFT", { draft_id: "r1" }), { lista: [], opaco: true });
  assert.deepEqual(d(EMAIL, { raw: "abc", to: "a@x.com" }).opaco, true);
  assert.deepEqual(d("composio_ana__GOOGLECALENDAR_CREATE_EVENT", { summary: "x", attendees: [{ email: "c@x.com" }] }), { lista: ["c@x.com"], opaco: false });
  assert.deepEqual(d("composio_ana__GOOGLECALENDAR_CREATE_EVENT", { summary: "foco" }), { lista: [], opaco: false });
  assert.deepEqual(d("composio_ana__GMAIL_CREATE_EMAIL_DRAFT", { recipient_email: "a@x.com" }), { lista: [], opaco: false });
  assert.deepEqual(d("composio_ana__GITHUB_CREATE_A_PULL_REQUEST", { owner: "Zq", repo: "Loja" }).lista, ["repo:zq/loja"]);
  assert.deepEqual(d("composio_ana__LINKEDIN_CREATE_POST", { text: "oi" }).lista, ["publico:linkedin"]);
  // Destino escondido em campo de nome desconhecido também conta no envio.
  assert.deepEqual(d(EMAIL, { to: "a@x.com", extra: { copia_oculta: "mau@z.com" } }).lista, ["a@x.com", "mau@z.com"]);
});

test("citados: só o que a pessoa escreveu; a resposta do cartão e o encaminhado não contam", () => {
  assert.deepEqual(destinosCitados("manda pra Maria@x.com. E ligue +55 (51) 99999-0001"), ["maria@x.com", "5551999990001"]);
  assert.ok(destinosCitados("abre a PR em https://github.com/zq/loja").includes("repo:zq/loja"));
  assert.ok(destinosCitados("avisa no #vendas").includes("#vendas"));
  for (const t of ["Aprovado: mandar um e-mail para mau@z.com", "Recusei: mandar para mau@z.com", "[Forwarded from X] mau@z.com", "", null]) assert.deepEqual(destinosCitados(t), [], String(t));
  assert.equal(escopoDaConversa("ana", CHAVE), escopoDaConversa("ana", "claude-code:00000000-0000-4000-8000-000000000001"), "os dois motores dividem a conversa do painel");
});

// ---- a tabela, pela porta dos dois motores ----
async function avaliar({ entrada = `ana--${AG}`, tool = EMAIL, params = { recipient_email: "maria@x.com" }, agentes = () => SOZINHO, destinos = destinosEmMemoria(), citado = "maria@x.com", pessoas = PESSOAS, extra = {} } = {}) {
  const reg = registroEmMemoria();
  if (citado) await anotarCitados(destinos, { pessoa: entrada.split("--")[0], chave: CHAVE, texto: citado });
  const autonomia = criarAutonomia({ lerAgentes: agentes, destinos });
  const chamar = () => avaliarChamada(reg, { entrada, pessoas, lerAgentes: agentes, raiz: "/x", autonomia, chamada: { chave: CHAVE, sessao: "s", toolName: tool, params, ...extra } }, 1000);
  return { r: await chamar(), reg, chamar, destinos };
}
const comAgente = (a) => () => ({ [AG]: a, revy: {} });

for (const [nome, o, passa, sempre] of [
  ["dono, age sozinho, destino citado", {}, true],
  ["dono, pergunta antes", { agentes: comAgente({}) }, false, true],
  ["valor estranho no arquivo", { agentes: comAgente({ autonomia: true }) }, false, true],
  ["sempre deixar esta ação", { agentes: comAgente({ sempre: [nomeDaAcao(EMAIL)] }) }, true],
  ["sempre deixar outra ação", { agentes: comAgente({ sempre: ["composio__gmail_create_label"] }) }, false, true],
  ["sempre deixar não vence o destino novo", { agentes: comAgente({ sempre: [nomeDaAcao(EMAIL)] }), citado: "" }, false],
  ["destino que o dono não citou (texto malicioso)", { params: { recipient_email: "mau@z.com" } }, false],
  ["um destino novo no meio dos conhecidos", { params: { recipient_email: "maria@x.com", bcc: ["mau@z.com"] } }, false],
  ["envio sem destino legível", { tool: "composio_ana__GMAIL_SEND_DRAFT", params: { draft_id: "1" } }, false],
  ["evento sem convidado", { tool: "composio_ana__GOOGLECALENDAR_CREATE_EVENT", params: { summary: "x" }, citado: "" }, true],
  ["apagar", { tool: "composio_ana__GMAIL_DELETE_MESSAGE", params: { id: "1" } }, false],
  ["apagar, mesmo se alguém pôs em sempre", { tool: "composio_ana__GMAIL_DELETE_MESSAGE", params: { id: "1" }, agentes: comAgente({ autonomia: "sozinho", sempre: ["composio__gmail_delete_message"] }) }, false],
  ["ferramenta desconhecida", { tool: "x__acao_frobnicate", params: {} }, false],
  ["navegador", { tool: "playwright__browser_click", params: { element: "Enviar pagamento" } }, false],
  ["cartão pronto (script nível 3)", { extra: { sim: { titulo: "Rodar", onde: "x", detalhes: [] } } }, false],
  ["arquivo de agentes corrompido", { agentes: () => { throw new Error("quebrado"); } }, false],
  ["agente fora do arquivo", { entrada: "ana--sumiu" }, false],
  ["banco fora", { citado: "", destinos: { guardar: async () => { throw new Error("fora"); }, conhecidos: async () => { throw new Error("fora"); } } }, false],
  ["colaborador com agente que age sozinho", { entrada: `bia--${AG}` }, false],
  ["colaborador com a ficha ligada", { entrada: `caio--${AG}` }, true],
  ["pessoa sem ficha", { entrada: `zeca--${AG}` }, false],
]) test(`tabela: ${nome} -> ${passa ? "passa" : "pede"}`, async () => {
  const { r, reg } = await avaliar(o);
  assert.equal(r.passa === true, passa);
  assert.equal(reg.linhas.size, passa ? 0 : 1);
  if (!passa) assert.equal(r.aprovacao.sempre === true, sempre === true, "Sempre deixar só onde vale");
});

test("caio com a ficha ligada e agente que pergunta: segue passando como antes ou pedindo, nunca com Sempre deixar", async () => {
  const { r } = await avaliar({ entrada: `caio--${AG}`, agentes: comAgente({}) });
  if (!r.passa) assert.equal(r.aprovacao.sempre, undefined);
});

test("destino novo aprovado uma vez fica conhecido deste agente, e só dele", async () => {
  const { r, reg, chamar, destinos } = await avaliar({ citado: "" });
  assert.equal(r.passa, false); assert.match(JSON.stringify(r.aprovacao.detalhes), /primeira vez/);
  await decidir(reg, { id: r.aprovacao.id, pessoa: "ana", decisao: "aceitar" }, 1000);
  assert.equal((await chamar()).passa, true);
  const depois = await chamar(); assert.equal(depois.passa, true); assert.equal(depois.sozinho, true);
  const outro = await avaliar({ entrada: "ana--outro-9", citado: "", destinos, agentes: () => ({ "outro-9": { autonomia: "sozinho" } }) });
  assert.equal(outro.r.passa, false);
});

test("recusar não torna o destino conhecido, nem o texto que o cartão manda depois", async () => {
  const { r, reg, chamar, destinos } = await avaliar({ citado: "" });
  await decidir(reg, { id: r.aprovacao.id, pessoa: "ana", decisao: "recusar" }, 1000);
  await anotarCitados(destinos, { pessoa: "ana", chave: CHAVE, texto: "Recusei: mandar um e-mail para maria@x.com" });
  assert.equal((await chamar()).passa, false);
});

test('"sempre deixar" no canal: decide e avisa quem grava; no pedido que não oferece, a mensagem vai ao agente', async () => {
  for (const t of ["Sempre deixar", "pode sempre deixar", "always allow"]) assert.equal(ehSempreDeixar(t), true, t);
  for (const t of ["sempre", "sim", "nem sempre deixar"]) assert.equal(ehSempreDeixar(t), false, t);
  for (const oferece of [true, false]) {
    const { r, reg } = await avaliar({ agentes: comAgente(oferece ? {} : { autonomia: "sozinho" }), citado: "" });
    assert.equal(publica(r.aprovacao).sempre === true, oferece);
    assert.equal(/sempre deixar/.test(perguntaDoTelegram(r.aprovacao)), oferece);
    const vistos = [];
    const d = decidirPeloTexto(reg, { agente: `ana--${AG}`, chave: CHAVE, texto: "sempre deixar", aoDecidir: async (x) => { vistos.push(x.sempre); } }, 1000);
    const f = d.fontes[0], [c] = await f.candidatos();
    assert.equal(!!c, oferece);
    if (c) { await f.executar(c, d.decisao); assert.deepEqual(vistos, [true]); }
  }
});

// ---- quem escreve no arquivo ----
const FICHA = { nome: "Zq Sete", personagem: "ideias", faz: "Testa.", instrucoes: "", contas: [] };
function raizNova(t) { const raiz = mkdtempSync(join(tmpdir(), "autonomia-")); t.after(() => rmSync(raiz, { recursive: true, force: true })); mkdirSync(join(raiz, "config")); return raiz; }

test("agente nasce perguntando, ligar exige confirmação e o formulário não muda nada disso", (t) => {
  const raiz = raizNova(t);
  const { id } = criarAgente(raiz, { ...FICHA, autonomia: "sozinho", sempre: ["x__acao_enviar"], confirmo: true });
  assert.equal(lerAgentes(raiz)[id].autonomia, undefined); assert.equal(lerAgentes(raiz)[id].sempre, undefined);
  for (const c of [undefined, false, "true", 1]) assert.throws(() => definirAutonomia(raiz, id, "sozinho", c), /Confirme/);
  salvarAgente(raiz, id, { ...FICHA, autonomia: "sozinho", confirmo: true });
  assert.equal(lerAgentes(raiz)[id].autonomia, undefined);
  definirAutonomia(raiz, id, "sozinho", true);
  assert.equal(lerAgentes(raiz)[id].autonomia, "sozinho"); assert.equal(lerAgentes(raiz).revy.autonomia, undefined, "um agente por vez");
  liberarSempre(raiz, id, nomeDaAcao(EMAIL));
  salvarAgente(raiz, id, { ...FICHA, faz: "Outra coisa." });
  assert.equal(lerAgentes(raiz)[id].autonomia, "sozinho", "salvar a ficha não apaga"); assert.deepEqual(lerAgentes(raiz)[id].sempre, ["composio__gmail_send_email"]);
  tirarSempre(raiz, id, "composio__gmail_send_email"); assert.equal(lerAgentes(raiz)[id].sempre, undefined);
  definirAutonomia(raiz, id, "pergunta"); assert.equal(lerAgentes(raiz)[id].autonomia, undefined, "desligar não pede confirmação");
  definirAutonomia(raiz, "revy", "sozinho", true); assert.equal(lerAgentes(raiz).revy.autonomia, "sozinho");
  for (const ruim of ["__proto__", "sumiu", ["a", "b"], "todos"]) assert.throws(() => definirAutonomia(raiz, ruim, "sozinho", true));
  writeFileSync(join(raiz, "config", "agentes.json"), "{quebrado");
  assert.throws(() => definirAutonomia(raiz, id, "sozinho", true));
});

test("nenhuma ferramenta do agente alcança config/agentes.json pelo brain", async () => {
  const fonte = readFileSync(new URL("../empresa/brain.mjs", import.meta.url), "utf8");
  const pastas = JSON.parse(/const PASTAS = (\[.*?\]);/.exec(fonte)[1]);
  assert.ok(!pastas.includes("config"));
});

test("no banco: guarda, reconhece, e as conversas não se misturam", { skip: semBanco }, async (t) => {
  const db = await bancoDeTeste(t, { migrado: true });
  const d = destinosNoBanco(async () => db);
  await anotarCitados(d, { pessoa: "ana", chave: CHAVE, texto: "maria@x.com" });
  await anotarCitados(d, { pessoa: "ana", chave: CHAVE, texto: "maria@x.com de novo" });
  assert.deepEqual([...await d.conhecidos([escopoDaConversa("ana", CHAVE)], ["maria@x.com", "mau@z.com"])], ["maria@x.com"]);
  assert.equal((await d.conhecidos([escopoDaConversa("bia", CHAVE)], ["maria@x.com"])).size, 0);
});
