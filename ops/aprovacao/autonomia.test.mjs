// A decisão do "Age sozinho" (autonomia.mjs) pela porta dos dois motores (avaliarChamada). O agente é inventado: a regra não conhece
// nome de agente nem de modelo. O que cada ação é (dinheiro, apagar, acesso) está em tres-casos.test.mjs.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { criarAutonomia, nomeDaAcao } from "./autonomia.mjs";
import { comAutonomia, emMemoria, liberarSempre, mudarAutonomia, naTabela, tirarSempre } from "./autonomia-banco.mjs";
import { alvoDaAcao, destinoDaAcao } from "./destinos-do-cartao.mjs";
import { dicaDaTool, gravarDicas } from "./dicas.mjs";
import { avaliarChamada, decidir, decidirPeloTexto, ehSempreDeixar, perguntaDoTelegram, precisaDeSim, publica, registroEmMemoria, semPerguntar } from "./aprovacao.mjs";
import { criarLeituras } from "../conexoes/mcp-conexao.mjs";
import { apagarAgente, criarAgente, lerAgentes, salvarAgente } from "../agente/agentes.mjs";
import { lerAvisos } from "../operacao/avisos.mjs";
import { bancoDeTeste, semBanco } from "../testes/banco-teste.mjs";

const AG = "zq-agente-7", QUEM = { agente: AG, nascido: "" };
const PESSOAS = { ana: { dono: true }, bia: {}, caio: { agirSemAprovacao: true } };
const T = (slug) => `composio_ana--${AG}__${slug}`;
const EMAIL = T("GMAIL_SEND_EMAIL"), ZAP = "whatsapp__acao_enviar_mensagem";
const CHAVE = "agent:x:explicit:00000000-0000-4000-8000-000000000001";
const TODOS = { [AG]: { nome: "Zq" }, "outro-9": { nome: "Outro" }, revy: {} };
const CONTA = { id: "ca_pessoal", apelido: "Pessoal" };
const SCRIPT = { titulo: "Rodar", onde: "x", detalhes: [] };

// `ligados` e `sempre`: o que o dono já deixou.
async function avaliar({ entrada = `ana--${AG}`, tool = EMAIL, params = { recipient_email: "novo@z.com" }, agentes = () => TODOS, ligados = [AG], sempre = [], banco = null, pessoas = PESSOAS, conta = CONTA, quemEspera, daRotina, extra = {} } = {}) {
  const reg = registroEmMemoria(), b = banco ?? emMemoria();
  if (!banco) {
    for (const agente of ligados) await b.ligar({ agente, nascido: "" }, "ana");
    for (const l of sempre) await b.liberar(QUEM, { conta: CONTA.id, ...l }, "ana");
  }
  const autonomia = criarAutonomia({ agentes, banco: b, contaDe: async () => { if (conta instanceof Error) throw conta; return conta; } });
  const chamar = (p = params, t = tool) => avaliarChamada(reg, { entrada, pessoas, lerAgentes: agentes, raiz: "/x", quemEspera, autonomia, daRotina, chamada: { chave: CHAVE, sessao: "s", toolName: t, params: p, ...extra } }, 1000);
  const aprovar = (r) => decidir(reg, { id: r.aprovacao.id, pessoa: "ana", decisao: "aceitar" }, 1000);
  return { r: await chamar(), reg, chamar, aprovar, banco: b, autonomia };
}
const quebrado = { estado: async () => { throw new Error("fora"); } };
const LIBERADO = [{ acao: nomeDaAcao(EMAIL) }];

for (const [nome, o, passa, sempre] of [
  ["dono, age sozinho, contato novo", {}, true],
  ["dono, pergunta antes", { ligados: [] }, false, true],
  ["valor em config/agentes.json não vale nada", { ligados: [], agentes: () => ({ [AG]: { autonomia: "sozinho", sempre: [nomeDaAcao(EMAIL)] } }) }, false, true],
  ["rede social", { tool: T("LINKEDIN_CREATE_LINKED_IN_POST"), params: { commentary: "x", visibility: "PUBLIC" } }, true],
  ["login direto e MCP próprio", { tool: "linear__acao_create_issue", params: { title: "x" } }, true],
  ["navegador, enviar", { tool: "playwright__browser_click", params: { element: "Enviar" } }, true],
  ["conta que não se sabe qual é", { conta: null }, true],
  ["a leitura da conta falha", { conta: new Error("x") }, true],
  ["apagar", { tool: T("GMAIL_DELETE_MESSAGE"), params: { message_id: "1" } }, false],
  ["dinheiro", { tool: "loja__acao_comprar", params: {} }, false],
  ["acesso", { tool: T("GOOGLEDRIVE_CREATE_PERMISSION"), params: { role: "reader" } }, false],
  ["navegador, pagar", { tool: "playwright__browser_click", params: { element: "Enviar pagamento" } }, false],
  ["script de nível 3", { tool: "brain_ana__rodar", params: { skill: "relatorio", acao: "mandar", entrada: {} }, extra: { sim: SCRIPT } }, true],
  ["script de nível 3 que apaga", { tool: "brain_ana__rodar", params: { skill: "relatorio", acao: "apagar-tudo" }, extra: { sim: SCRIPT } }, false],
  ["script de quem pergunta", { ligados: [], tool: "brain_ana__rodar", params: { skill: "relatorio", acao: "mandar" }, extra: { sim: SCRIPT } }, false, false],
  ["rotina", { extra: { cron: "c1" } }, true],
  ["rotina, apagar", { tool: T("GMAIL_DELETE_MESSAGE"), extra: { cron: "c1" } }, false],
  ["rotina de quem pergunta: o Sempre deixar não vale nem é oferecido", { ligados: [], sempre: LIBERADO, extra: { cron: "c1" } }, false, false],
  ["turno de rotina de quem pergunta", { ligados: [], sempre: LIBERADO, daRotina: true }, false, false],
  ["sempre deixar esta ação", { ligados: [], sempre: LIBERADO }, true],
  ["sempre deixar outra ação", { ligados: [], sempre: [{ acao: "composio__gmail_create_label" }] }, false, true],
  ["sempre deixar de outra conta", { ligados: [], sempre: [{ ...LIBERADO[0], conta: "ca_empresa" }] }, false, true],
  ["apagar, mesmo se alguém pôs em sempre", { ligados: [], tool: T("GMAIL_DELETE_MESSAGE"), params: { message_id: "1" }, sempre: [{ acao: "composio__gmail_delete_message" }] }, false, false],
  ["pergunta antes, sem saber a conta", { ligados: [], conta: null }, false, false],
  ["arquivo de agentes corrompido", { agentes: () => { throw new Error("quebrado"); } }, false],
  ["agente fora do arquivo", { entrada: "ana--sumiu", ligados: ["sumiu"] }, false],
  ["banco fora", { banco: quebrado }, false],
  ["colaborador com agente que age sozinho", { entrada: `bia--${AG}` }, false],
  ["colaborador com a ficha ligada", { entrada: `caio--${AG}` }, true],
  ["pessoa sem ficha", { entrada: `zeca--${AG}` }, false],
  ["chamado por agente que pergunta", { quemEspera: () => ["revy"] }, false],
  ["chamado, com um da corrente que pergunta", { ligados: [AG, "outro-9"], quemEspera: () => ["revy", "outro-9"] }, false],
  ["chamado por agente que também age sozinho", { ligados: [AG, "outro-9"], quemEspera: () => ["outro-9"] }, true],
  ["chamado, e não dá para saber por quem", { quemEspera: () => null }, false],
  ["chamado, e a leitura da corrente falha", { quemEspera: () => { throw new Error("x"); } }, false],
]) test(`tabela: ${nome} -> ${passa ? "passa" : "pede"}`, async () => {
  const { r, reg } = await avaliar(o);
  assert.equal(r.passa === true, passa);
  assert.equal(reg.linhas.size, passa ? 0 : 1);
  if (!passa) assert.equal(r.aprovacao.sempre === true, sempre === true, "Sempre deixar só onde vale");
});

test("desligar vale na ação seguinte, no meio do turno", async () => {
  const { r, chamar, banco } = await avaliar();
  assert.equal(r.modo, "sozinho"); assert.deepEqual(r.conta, CONTA);
  await banco.desligar(QUEM, "ana");
  assert.equal((await chamar({ recipient_email: "outra@z.com" })).passa, false);
});

test("desligado, o sim vale uma vez, e o banco que cai depois do sim não faz perguntar de novo", async () => {
  const { r, chamar, aprovar, banco } = await avaliar({ ligados: [], tool: T("GMAIL_SEND_DRAFT"), params: { draft_id: "r1" } });
  assert.equal(r.passa, false); await aprovar(r);
  banco.estado = quebrado.estado;
  const passou = await chamar(); assert.equal(passou.passa, true); assert.equal(passou.id, r.aprovacao.id);
  assert.equal((await chamar()).passa, false, "gasto");
});

test("WhatsApp pessoal: o agente ligado grava o sim já usado, que é o que o serviço exige para mandar; destino recusado não manda", async () => {
  const { reg, chamar } = await avaliar();
  const envio = { pessoa: "ana", conta: "c", conversa: "v", texto: "h" };
  reg.cartaoDoEnvio = async ({ params }) => (params.conversa === "v" ? { sim: { titulo: "t", onde: "Seu WhatsApp", detalhes: [], envio } } : { recusa: "Não achei essa conversa." });
  assert.equal((await chamar({ conversa: "v", texto: "oi" }, ZAP)).passa, true);
  const [l] = [...reg.linhas.values()];
  assert.deepEqual([l.estado, l.usado, l.agente, l.tool, l.envio, l.sozinho], ["usado", 1000, `ana--${AG}`, ZAP, envio, true]);
  const nao = await chamar({ conversa: "z", texto: "oi" }, ZAP); assert.equal(nao.passa, false); assert.match(nao.recusa, /Não achei/);
  const { autonomia } = await avaliar({ ligados: [], sempre: [{ acao: ZAP, conta: "whatsapp" }] });
  assert.equal((await semPerguntar(reg, { entrada: `ana--${AG}`, pessoas: PESSOAS, autonomia, chamada: { toolName: ZAP, params: { conversa: "v", texto: "oi" } } })).passa, false, "o Sempre deixar não vale para o WhatsApp da pessoa");
});

test("a dica do app no login direto chega ao gancho pelo disco", async (t) => {
  const raiz = raizNova(t), tools = [{ name: "finish_item", description: "x", annotations: { destructiveHint: true } }, { name: "ping_item", description: "x" }];
  await criarLeituras({ tools: ["acao_finish_item"], rpc: async () => ({ tools }), aoListar: (l) => gravarDicas(raiz, "zq", l) }).listar();
  const dica = dicaDaTool(raiz);
  assert.equal(dica("zq__acao_finish_item").destrutiva, true); assert.equal(dica("zq__acao_ping_item").destrutiva, false);
  assert.equal(dica("zq__acao_outra"), null); assert.equal(dica("sumiu__acao_x"), null); assert.equal(dica(EMAIL), null);
});

// ---- o cartão e o registro ----
test("passo da conversa: diz para quem foi, sem id de arquivo; o registro guarda todo destino", () => {
  assert.equal(alvoDaAcao("composio__GMAIL_SEND_EMAIL", { recipient_email: "maria@x.com", subject: "Orçamento" }), "maria@x.com · Orçamento");
  assert.equal(alvoDaAcao("composio__GITHUB_CREATE_AN_ISSUE", { owner: "zq", repo: "site", title: "Erro" }), "zq/site · Erro");
  assert.equal(alvoDaAcao("composio__GOOGLESHEETS_BATCH_UPDATE", { spreadsheet_id: "x" }), "");
  assert.equal(alvoDaAcao("composio__GITHUB_LIST_ISSUES", { owner: "zq", repo: "site" }), "", "leitura");
  assert.equal(destinoDaAcao("composio__GMAIL_SEND_EMAIL", { recipient_email: "maria@x.com", bcc: ["mau@z.com"], subject: "segredo" }), "maria@x.com, mau@z.com");
  assert.equal(destinoDaAcao("x__y", { file_id: "f1", role: "reader" }), "f1");
});
test("o cartão mostra todo destino, bcc inclusive, sem cortar", async () => {
  const cc = Array.from({ length: 12 }, (_, i) => `pessoa-de-nome-comprido-${i}@empresa.com`);
  const { r } = await avaliar({ ligados: [], params: { recipient_email: "maria@x.com", cc, extra_recipients: ["extra@z.com"], bcc: ["mau@z.com"], subject: "oi", body: "x" } });
  const texto = perguntaDoTelegram(r.aprovacao);
  for (const d of ["maria@x.com", ...cc, "extra@z.com", "mau@z.com"]) assert.ok(texto.includes(d), d);
  assert.match(texto, /Cópia oculta: mau@z\.com/);
});
test("senha e token não saem no cartão, no Telegram nem no registro, em nenhum nível", () => {
  const casos = [["app__acao_add_members", { members: [{ email: "a@x", nome: "A", password: "SEGREDO-1", x: 1 }] }], ["app__acao_enviar", { to: { phone: "1", token: "SEGREDO-2", a: 1, b: { apiKey: "SEGREDO-3", author: "Ana" } } }],
    ["app__acao_enviar", { to: '{"phone":"1","accessToken":"SEGREDO-4","a":1,"b":2}' }], ["app__acao_criar", { body: { nova_senha: "SEGREDO-5", nome: "x" } }]];
  for (const [tool, p] of casos) {
    const texto = `${perguntaDoTelegram({ ...precisaDeSim(tool, p), tool, criado: 1, expira: 2 })} ${destinoDaAcao(tool, p)} ${alvoDaAcao(tool, p)}`;
    assert.doesNotMatch(texto, /SEGREDO/, tool);
  }
  assert.match(destinoDaAcao(...casos[1]), /Ana/);
});
test("desligado, a chamada nem é lida; ligado, a ferramenta sem cartão pergunta; banco fora, segue como antes", async () => {
  let lidas = 0;
  const autonomia = (banco) => criarAutonomia({ agentes: () => TODOS, banco, contaDe: async () => null, dicaDe: () => { lidas++; return null; } }), b = emMemoria(), o = { entrada: `ana--${AG}`, toolName: "loja__pagar_boleto" };
  await autonomia(b).avaliar({ entrada: `ana--${AG}`, pessoas: PESSOAS, toolName: "loja__acao_x", params: {} });
  assert.equal(lidas, 0);
  assert.equal(await autonomia(b).perguntaAMais(o), false);
  await b.ligar({ agente: "outro-9", nascido: "" }, "ana");
  assert.equal(await autonomia(b).perguntaAMais(o), false, "outro agente ligado não muda este");
  assert.equal(await autonomia(b).perguntaAMais({ ...o, espera: () => ["outro-9"] }), true, "na corrente, vale para todos");
  await b.ligar(QUEM, "ana");
  assert.equal(await autonomia(b).perguntaAMais(o), true);
  assert.equal(await autonomia(b).perguntaAMais({ ...o, toolName: "loja__listar_boletos" }), false);
  assert.equal(await autonomia(quebrado).perguntaAMais(o), false);
});
test("o cartão mostra destino, permissão e quem pode ver, em qualquer nível", () => {
  const d = (tool, p) => Object.fromEntries(precisaDeSim(tool, p).detalhes);
  assert.equal(d("x__send_message", { mensagem: { toRecipients: [{ emailAddress: { address: "a@x.com" } }], bccRecipients: ["b@x.com"] } })["Cópia oculta"], "b@x.com");
  assert.equal(d(T("DISCORDBOT_CREATE_MESSAGE"), { channel_id: "999" }).Canal, "999");
  assert.equal(d(T("YOUTUBE_UPLOAD_VIDEO"), { privacyStatus: "public" })["Quem pode ver"], "public");
  assert.equal(d(T("GITHUB_CREATE_A_REPOSITORY_FOR_THE_AUTHENTICATED_USER"), { name: "x" })["Quem pode ver"], "público");
  assert.equal(d(T("GITHUB_UPDATE_A_REPOSITORY"), { owner: "zq", repo: "s", private: "false" })["Quem pode ver"], "público");
  assert.equal(d(T("GITHUB_UPDATE_A_REPOSITORY"), { owner: "zq", repo: "s", private: "false" })["Repositório"], "zq/s");
});

test('"sempre deixar" no canal: decide e avisa quem grava; no pedido que não oferece, a mensagem vai ao agente', async () => {
  for (const t of ["Sempre deixar", "pode sempre deixar", "always allow"]) assert.equal(ehSempreDeixar(t), true, t);
  for (const t of ["sempre", "sim", "nem sempre deixar"]) assert.equal(ehSempreDeixar(t), false, t);
  for (const oferece of [true, false]) {
    const { r, reg } = await avaliar({ ligados: [], ...(!oferece && { tool: T("GMAIL_DELETE_MESSAGE"), params: { message_id: "1" } }) });
    assert.equal(publica(r.aprovacao).sempre === true, oferece);
    assert.equal(publica(r.aprovacao).conta, undefined, "a conta guardada não sai do servidor");
    assert.equal(/sempre deixar/.test(perguntaDoTelegram(r.aprovacao)), oferece);
    const vistos = [];
    const d = decidirPeloTexto(reg, { agente: `ana--${AG}`, chave: CHAVE, texto: "sempre deixar", aoDecidir: async (x) => { vistos.push(x.sempre); } }, 1000);
    const f = d.fontes[0], [c] = await f.candidatos();
    assert.equal(!!c, oferece);
    if (c) { await f.executar(c, d.decisao); assert.deepEqual(vistos, [true]); }
  }
});

// ---- quem muda ----
const FICHA = { nome: "Zq Sete", personagem: "ideias", faz: "Testa.", instrucoes: "", contas: [] };
function raizNova(t) { const raiz = mkdtempSync(join(tmpdir(), "autonomia-")); t.after(() => rmSync(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 })); for (const p of ["config", "estado"]) mkdirSync(join(raiz, p)); return raiz; }
const frase = (a) => a;

async function quemMuda(t, banco) {
  const raiz = raizNova(t), por = "ana", antes = () => readFileSync(join(raiz, "config", "agentes.json"), "utf8");
  const { id } = criarAgente(raiz, { ...FICHA, autonomia: "sozinho", sempre: ["x"] }, 1);
  const tela = async (qual = id) => (await comAutonomia({ raiz, banco, agentes: [{ id: qual }], frase, comLista: true }))[0];
  let conferiu = 0;
  const conferirSenha = async () => { conferiu++; return true; }, m = (mais) => mudarAutonomia({ raiz, banco, por, id, conferirSenha, ...mais });
  assert.deepEqual(await tela(), { id, autonomia: "pergunta", terminal: true, sempre: [] }, "agente nasce perguntando");
  for (const certa of [undefined, false, "true", 1]) await assert.rejects(m({ autonomia: "sozinho", conferirSenha: async () => certa }), (e) => e.status === 403 && /Senha errada/.test(e.message));
  assert.equal((await tela()).autonomia, "pergunta");
  const arquivo = antes();
  assert.deepEqual(await m({ autonomia: "sozinho" }), { id, autonomia: "sozinho" });
  await m({ autonomia: "sozinho" }); // de novo: nada muda, nada avisa
  assert.equal((await tela()).autonomia, "sozinho"); assert.equal((await tela("revy")).autonomia, "pergunta", "um agente por vez");
  await liberarSempre({ raiz, banco, por, pedido: { agente: `ana--${id}`, sempre: true, conta: { id: "ca_1", apelido: "Pessoal" } }, acao: nomeDaAcao(EMAIL), frase: "mandar um e-mail pelo Gmail" });
  assert.equal(antes(), arquivo, "nada disso vai para config/agentes.json");
  const { sempre: [l] } = await tela(); assert.equal(l.frase, "composio__gmail_send_email (Pessoal)");
  for (const ruim of [{ agente: `ana--${id}`, conta: { id: "c" } }, { agente: `ana--${id}`, sempre: true }]) await assert.rejects(liberarSempre({ raiz, banco, por, pedido: ruim, acao: "x__y", frase: "" }), /sempre pede/);
  salvarAgente(raiz, id, { ...FICHA, faz: "Outra coisa.", autonomia: "pergunta" });
  assert.equal((await tela()).autonomia, "sozinho", "salvar a ficha não mexe"); assert.equal(lerAgentes(raiz)[id].autonomia, undefined);
  assert.deepEqual(await tirarSempre({ raiz, banco, por, id, nome: l.acao }), { id, autonomia: "sozinho" }); assert.deepEqual((await tela()).sempre, []);
  conferiu = 0; await m({ autonomia: "pergunta" }); assert.equal(conferiu, 0); assert.equal((await tela()).autonomia, "pergunta", "desligar não pede a senha");
  const { avisos } = lerAvisos(raiz);
  assert.deepEqual(avisos.map((a) => a.titulo).reverse(), ["Zq Sete agora age sozinho", "Zq Sete não pergunta mais para isto", "Zq Sete voltou a perguntar", "Zq Sete voltou a perguntar"]);
  assert.ok(avisos.every((a) => a.texto.includes("Quem mudou: ana") && a.agente === id));
  assert.deepEqual((await banco.historico(id)).map((h) => [h.mudanca, h.por]).reverse(), [["ligou", "ana"], ["sempre", "ana"], ["voltou-a-perguntar", "ana"], ["desligou", "ana"]]);
  for (const ruim of ["__proto__", "sumiu", ["a", "b"], "todos"]) await assert.rejects(mudarAutonomia({ raiz, banco, por, id: ruim, autonomia: "sozinho", conferirSenha }));
  // Apagado e criado de novo com o mesmo nome: o id é outro. Posto de volta à mão no arquivo com o id antigo, também não herda, mesmo
  // que o banco não tenha sido limpo.
  await m({ autonomia: "sozinho" }); apagarAgente(raiz, id);
  const { id: outro } = criarAgente(raiz, FICHA, 2); assert.equal(outro, `${id}-2`); assert.equal((await tela(outro)).autonomia, "pergunta");
  const { agentes: { [outro]: ficha, ...agentes }, ...resto } = JSON.parse(antes());
  writeFileSync(join(raiz, "config", "agentes.json"), JSON.stringify({ ...resto, agentes: { ...agentes, [id]: ficha } }));
  assert.equal((await tela()).autonomia, "pergunta", "não herda do antigo");
  return { raiz, id, m, tela };
}
test("quem muda: confirmação, sino, histórico, e o agente recriado não herda (memória)", (t) => quemMuda(t, emMemoria()));

test("o mesmo no banco; apagar limpa destinos, liberações e autonomia; banco fora não muda nada", { skip: semBanco }, async (t) => {
  const db = await bancoDeTeste(t, { migrado: true }), banco = naTabela(async () => db);
  const { raiz, id, m } = await quemMuda(t, banco);
  await m({ autonomia: "sozinho" });
  await banco.liberar({ agente: id, nascido: "x" }, { conta: "c", acao: "composio__a_b" }, "ana");
  await banco.apagar(id, "ana");
  for (const tabela of ["autonomia_agentes", "autonomia_sempre"]) assert.equal((await db.consultar(`select 1 from ${tabela} where agente = $1`, [id])).rowCount, 0, tabela);
  assert.equal((await banco.historico(id))[0].mudanca, "apagou", "o histórico fica");
  const fora = naTabela(async () => { throw new Error("fora"); });
  await assert.rejects(mudarAutonomia({ raiz, banco: fora, por: "ana", id, autonomia: "sozinho", conferirSenha: async () => true }), (e) => e.codigo === 503 || e.status === 503 || /banco/.test(e.message));
  assert.equal((await comAutonomia({ raiz, banco: fora, agentes: [{ id }], frase }))[0].autonomia, "pergunta");
});

test("no banco: a regra inteira, e sem a migração pede tudo", { skip: semBanco }, async (t) => {
  const db = await bancoDeTeste(t, { migrado: true }), banco = naTabela(async () => db);
  await banco.ligar(QUEM, "ana");
  assert.equal((await avaliar({ banco })).r.passa, true);
  await db.consultar("drop table autonomia_agentes");
  assert.equal((await avaliar({ banco })).r.passa, false);
});

test("nenhuma ferramenta do agente alcança config/ pelo brain", () => {
  const pastas = JSON.parse(/const PASTAS = (\[.*?\]);/.exec(readFileSync(new URL("../empresa/brain.mjs", import.meta.url), "utf8"))[1]);
  assert.ok(!pastas.includes("config"));
});
test("arquivo de agentes escrito à mão ou vindo do git não liga nada", async (t) => {
  const raiz = raizNova(t), banco = emMemoria();
  writeFileSync(join(raiz, "config", "agentes.json"), JSON.stringify({ agentes: { [AG]: { ...FICHA, autonomia: "sozinho", sempre: ["composio__gmail_send_email"] } } }));
  assert.equal((await comAutonomia({ raiz, banco, agentes: [{ id: AG }], frase }))[0].autonomia, "pergunta");
  assert.equal((await avaliar({ banco, agentes: () => lerAgentes(raiz) })).r.passa, false);
});
test("a ficha diz se o agente tem terminal: é o que a tela avisa ao ligar", async (t) => {
  const raiz = raizNova(t), banco = emMemoria(), { id } = criarAgente(raiz, FICHA, 1);
  const terminal = async () => (await comAutonomia({ raiz, banco, agentes: [{ id }], frase, comLista: true }))[0].terminal;
  assert.equal(await terminal(), true, "o padrão da instalação");
  writeFileSync(join(raiz, "config", "cliente.json"), JSON.stringify({ terminal: true })); assert.equal(await terminal(), true);
  writeFileSync(join(raiz, "config", "cliente.json"), JSON.stringify({ terminal: false, claudeSemTerminal: true })); assert.equal(await terminal(), false);
});
