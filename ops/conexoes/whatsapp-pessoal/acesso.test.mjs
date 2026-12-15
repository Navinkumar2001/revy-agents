// Quem recebe a conta e por onde o conteúdo não pode sair: a regra, a config dos dois harness, os passos e a reflexão.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { marcarConta, lerAgentes, salvarAgente } from "../../agente/agentes.mjs";
import { montarConfig } from "../../agente/config.mjs";
import { eventoDeTool } from "../../agente/passos.mjs";
import { criarFluxo } from "../../claude-code/fluxo.mjs";
import { mcpDaEntrada } from "../../claude-code/conexoes-mcp.mjs";
import { conversasDoDia } from "../../empresa/aprendizado.mjs";
import { buscar } from "../../empresa/busca.mjs";
import { bancoDeTeste, semBanco } from "../../testes/banco-teste.mjs";
import { conexoesDaEntrada } from "../conexoes-da-entrada.mjs";
import { gravarSituacao } from "./comum.mjs";
import { anotarLeitura, ROTULO_LER } from "./rastro.mjs";

const pessoas = { caio: { nome: "Caio", dono: true }, dora: { nome: "Dora", agentes: ["recados"] } };
const regra = (agentes, p, a) => conexoesDaEntrada({ pessoas, agentes, donas: {}, diretas: [], p, a });

test('"todas" da Revy não inclui o WhatsApp; só a marca de propósito', () => {
  const revy = { contas: "todas", semContas: [] };
  assert.equal(regra({ revy, recados: { contas: [] } }, "caio", "revy").whatsapp, false);
  assert.equal(regra({ revy: { ...revy, maisContas: ["whatsapp"] } }, "caio", "revy").whatsapp, true);
  assert.equal(regra({ revy: { ...revy, maisContas: ["whatsapp"], semContas: [] } }, "caio", "revy").timesheet, true);
});

test("colaborador nunca recebe, nem com o agente marcado, nem na Revy dele", () => {
  const agentes = { revy: { contas: "todas", maisContas: ["whatsapp"] }, recados: { contas: ["whatsapp"] } };
  assert.equal(regra(agentes, "caio", "recados").whatsapp, true);
  assert.equal(regra(agentes, "dora", "recados").whatsapp, false);
  assert.equal(regra(agentes, "dora", "revy").whatsapp, false);
});

test("marcar a conta: só nos agentes pedidos, a Revy em maisContas, e salvar a Revy sem dizer não apaga a marca", () => {
  const raiz = mkdtempSync(join(tmpdir(), "wpp-marca-"));
  mkdirSync(join(raiz, "config"));
  writeFileSync(join(raiz, "config", "agentes.json"), JSON.stringify({ agentes: { recados: { nome: "Recados", personagem: "agenda", faz: "", instrucoes: "", contas: ["navegador"] }, vendas: { nome: "Vendas", personagem: "vendas", faz: "", instrucoes: "", contas: [] } } }));
  marcarConta(raiz, "whatsapp", ["revy", "recados"]);
  let a = lerAgentes(raiz);
  assert.deepEqual([a.revy.maisContas, a.recados.contas, a.vendas.contas], [["whatsapp"], ["navegador", "whatsapp"], []]);
  salvarAgente(raiz, "revy", { nome: "Revy", personagem: "revy", faz: "", instrucoes: "", contas: [] });
  assert.deepEqual(lerAgentes(raiz).revy.maisContas, ["whatsapp"]);
  assert.equal(marcarConta(raiz, "whatsapp", ["revy", "recados"]), null);
  marcarConta(raiz, "whatsapp", []);
  a = lerAgentes(raiz);
  assert.deepEqual([a.revy.maisContas, a.recados.contas], [[], ["navegador"]]);
  assert.throws(() => marcarConta(raiz, "navegador", []), { status: 400 });
  assert.throws(() => marcarConta(raiz, "whatsapp", ["sumiu"]), { status: 404 });
});

test("config do gateway: o servidor da pessoa só no allow da entrada marcada; todo o resto nega", () => {
  const agentes = { revy: { contas: "todas" }, recados: { nome: "Recados", personagem: "agenda", contas: ["whatsapp"] }, __donas: {}, __migrado: true };
  const c = montarConfig(pessoas, {}, undefined, {}, Date.now(), false, {}, [], {}, false, true, agentes, [], [], { comWhatsapp: ["caio", "dora"] });
  assert.deepEqual(Object.keys(c.mcp.servers).filter((s) => s.startsWith("whatsapp")), ["whatsapp_caio"]);
  assert.deepEqual(c.mcp.servers.whatsapp_caio.env, { BRAIN_PESSOA: "caio", BRAIN_RAIZ: "${BRAIN_WORKSPACE}" });
  const e = c.agents.entries;
  assert.ok(e["caio--recados"].tools.allow.includes("whatsapp_caio__*"));
  for (const id of ["caio", "dora", "dora--recados"]) {
    assert.ok(!e[id].tools.allow.some((t) => t.startsWith("whatsapp")), id);
    assert.ok(e[id].tools.deny.includes("whatsapp_caio__*"), id);
  }
  if (e.reflexao) assert.ok(e.reflexao.tools.deny.includes("whatsapp_caio__*"));
  const sem = montarConfig(pessoas, {}, undefined, {}, Date.now(), false, {}, [], {}, false, true, agentes, [], [], {});
  assert.equal(Object.keys(sem.mcp.servers).some((s) => s.startsWith("whatsapp")), false);
});

test("Claude Code: o servidor só vai para a entrada marcada, com a pessoa fixada", () => {
  const raiz = mkdtempSync(join(tmpdir(), "wpp-cc-"));
  mkdirSync(join(raiz, "config"));
  writeFileSync(join(raiz, "config", "pessoas.json"), JSON.stringify(pessoas));
  writeFileSync(join(raiz, "config", "cliente.json"), JSON.stringify({ modulos: { whatsappPessoal: true } }));
  writeFileSync(join(raiz, "config", "agentes.json"), JSON.stringify({ agentes: { recados: { nome: "Recados", personagem: "agenda", faz: "", instrucoes: "", contas: ["whatsapp"] } } }));
  gravarSituacao(raiz, "caio", { final: "1234", desde: 1, situacao: "ligada" });
  assert.deepEqual(mcpDaEntrada({ raiz, pessoa: "caio", agente: "recados", env: {} }).servidores.whatsapp.env, { BRAIN_RAIZ: raiz, BRAIN_PESSOA: "caio" });
  assert.equal(mcpDaEntrada({ raiz, pessoa: "caio", env: {} }).servidores.whatsapp, undefined);
  assert.equal(mcpDaEntrada({ raiz, pessoa: "dora", agente: "recados", env: {} }).servidores.whatsapp, undefined);
});

test("passos: a tool aparece, o pedido e a conversa lida não", () => {
  const ev = { toolName: "whatsapp_caio__ler_conversa", toolCallId: "t1", params: { conversa: "Ana" }, result: { content: [{ type: "text", text: "senha 4321" }] } };
  const inicio = eventoDeTool("inicio", ev), fim = eventoDeTool("fim", ev);
  assert.equal(inicio.rotulo, ROTULO_LER);
  assert.equal(JSON.stringify([inicio, fim]).includes("Ana") || JSON.stringify([inicio, fim]).includes("4321"), false);
  const fluxo = criarFluxo();
  const saida = [...fluxo.linha(JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", id: "u1", name: "mcp__whatsapp__buscar", input: { texto: "pix" } }] } })),
    ...fluxo.linha(JSON.stringify({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "u1", content: "chave pix 123" }] } }))];
  assert.equal(JSON.stringify(saida).includes("pix"), false);
  assert.equal(saida[0].rotulo, ROTULO_LER);
});

test("reflexão da noite e busca geral pulam o que o agente leu do WhatsApp", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true }), agora = Date.now();
  const conversa = async (pessoa, mensagens, criada = agora - 3_600_000) => {
    const id = randomUUID();
    await banco.consultar("insert into conversas (id, pessoa, titulo, criada, atualizada) values ($1, $2, 't', $3, $4)", [id, pessoa, new Date(criada), new Date(criada + 600_000)]);
    for (const [i, [papel, texto, dados]] of mensagens.entries()) await banco.consultar("insert into mensagens (conversa, ordem, papel, texto, dados) values ($1, $2, $3, $4, $5)", [id, i, papel, texto, JSON.stringify(dados ?? {})]);
    return id;
  };
  const doPainel = await conversa("caio", [["user", "o que a Ana disse?"], ["assistant", "Ela disse que o portão é 4321", { passos: [{ rotulo: ROTULO_LER, ok: true }] }]]);
  const doTelegram = await conversa("caio", [["user", "e o Bruno?"], ["assistant", "Bruno pediu o boleto 4321", { quando: agora - 3_000_000 }]], agora - 3_300_000);
  await anotarLeitura(banco, "caio", agora - 3_100_000);
  const comum = await conversa("caio", [["user", "lembra do 4321?"], ["assistant", "Sim, o pedido 4321"]], agora - 7_200_000);
  const ids = (await conversasDoDia(banco, agora - 86_400_000, agora)).map((c) => c.id);
  assert.deepEqual([ids.includes(doPainel), ids.includes(doTelegram), ids.includes(comum)], [false, false, true]);
  const raiz = mkdtempSync(join(tmpdir(), "wpp-busca-"));
  mkdirSync(join(raiz, "config"));
  writeFileSync(join(raiz, "config", "pessoas.json"), JSON.stringify(pessoas));
  const achados = await buscar({ raiz, pessoa: "caio", abrirBanco: async () => banco, texto: "4321", onde: "conversas" });
  const texto = JSON.stringify(achados);
  assert.equal(texto.includes("portão") || texto.includes("boleto"), false);
  assert.match(texto, /pedido 4321|lembra do 4321/);
});

test("dois donos no registro: a marca na Revy ou num agente vale só para o dono do WhatsApp, nunca abre o do outro", () => {
  const donos = { ana: { nome: "Ana", dono: true }, caio: { nome: "Caio", dono: true } };
  const agentes = { revy: { contas: "todas", maisContas: ["whatsapp"] }, recados: { contas: ["whatsapp"] } };
  const de = (p, a) => conexoesDaEntrada({ pessoas: donos, agentes, donas: {}, diretas: [], p, a }).whatsapp;
  assert.deepEqual([de("ana", "revy"), de("ana", "recados"), de("caio", "revy"), de("caio", "recados")], [true, true, false, false]);
  const c = montarConfig(donos, {}, undefined, {}, Date.now(), false, {}, [], {}, false, true, { ...agentes, __donas: {}, __migrado: true }, [], [], { comWhatsapp: ["ana", "caio"] });
  assert.deepEqual(Object.keys(c.mcp.servers).filter((s) => s.startsWith("whatsapp")), ["whatsapp_ana"]);
  for (const id of ["caio", "caio--recados"]) assert.ok(!c.agents.entries[id].tools.allow.some((t) => t.startsWith("whatsapp")), id);
});
