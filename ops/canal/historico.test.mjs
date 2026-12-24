import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { zstdCompressSync, zstdDecompressSync } from "node:zlib";
import { bancoDeTeste, semBanco } from "../testes/banco-teste.mjs";
import { listar } from "../empresa/conversas.mjs";
import { copiarHistorico, gravarTurnos, idDaConversa, lerTurnos, reformuladas, textoDe } from "./historico.mjs";
import { JANELA_REFORMULADA_MS } from "../empresa/sinais.mjs";

// Um sqlite com só as duas tabelas que a cópia lê, no formato do OpenClaw.
function perfil(t, pessoa) {
  const estado = mkdtempSync(join(tmpdir(), "oc-"));
  mkdirSync(join(estado, "agents", pessoa, "agent"), { recursive: true });
  const db = new DatabaseSync(join(estado, "agents", pessoa, "agent", "openclaw-agent.sqlite"));
  db.exec("create table transcript_events (session_id text, seq integer, event_json text, created_at integer, event_zstd blob); create table session_windows (session_id text, session_key text, channel text)");
  db.prepare("insert into session_windows values (?, ?, ?)").run("tg-1", `agent:${pessoa}:telegram:direct:123456`, "telegram");
  db.prepare("insert into session_windows values (?, ?, ?)").run("wa-1", `agent:${pessoa}:whatsapp:direct:+5551900000002`, "whatsapp");
  db.prepare("insert into session_windows values (?, ?, ?)").run("painel-1", `agent:${pessoa}:explicit:painel-1`, null);
  let seq = 0;
  const evento = (sessao, quando, message) => db.prepare("insert into transcript_events values (?, ?, ?, ?, null)").run(sessao, seq++, JSON.stringify({ type: "message", message }), quando);
  // Fecha antes de apagar: no Windows o arquivo aberto não sai.
  t.after(() => { db.close(); rmSync(estado, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }); });
  // O reset do OpenClaw: mesmo session_id, evento `reset` no meio da transcrição (json ou zstd).
  const reset = (sessao, quando, motivo = "idle", { zstd = false } = {}) => {
    const json = JSON.stringify({ type: "reset", reason: motivo, timestamp: quando });
    db.prepare("insert into transcript_events values (?, ?, ?, ?, ?)").run(sessao, seq++, zstd ? null : json, quando, zstd ? zstdCompressSync(Buffer.from(json)) : null);
  };
  return { estado, evento, reset };
}
const opcoesSqlite = { abrir: (a) => new DatabaseSync(a, { readOnly: true }), descomprimir: zstdDecompressSync };
const arquivoDe = (estado, pessoa) => join(estado, "agents", pessoa, "agent", "openclaw-agent.sqlite");

test("textoDe junta só os blocos de texto e o id da conversa é um uuid estável", () => {
  assert.equal(textoDe({ content: [{ type: "text", text: "a" }, { type: "toolCall", name: "x" }, { type: "text", text: "b" }] }), "a\nb");
  assert.equal(textoDe({ content: "  oi " }), "oi");
  assert.match(idDaConversa("ana", "tg-1"), /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(idDaConversa("ana", "tg-1"), idDaConversa("ana", "tg-1"));
  assert.notEqual(idDaConversa("ana", "tg-1"), idDaConversa("bia", "tg-1"));
});

test("copia só o Telegram, sem tool, e na passada seguinte só o que é novo", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const { estado, evento } = perfil(t, "gustavo");
  evento("tg-1", 1000, { role: "user", content: [{ type: "text", text: "quantas horas hoje?" }] });
  evento("tg-1", 1001, { role: "assistant", content: [{ type: "toolCall", name: "composio" }] });
  evento("tg-1", 1002, { role: "toolResult", content: [{ type: "text", text: "SEGREDO_TOOL" }] });
  evento("tg-1", 1003, { role: "assistant", content: [{ type: "text", text: "6 horas." }] });
  evento("painel-1", 1004, { role: "user", content: "do painel" });
  assert.deepEqual((await copiarHistorico({ banco, estado, pessoas: ["gustavo", "sem-perfil"] })).copiados, { gustavo: 2 });
  let [c] = await listar(banco, "gustavo");
  assert.equal(c.canal, "telegram");
  assert.equal(c.titulo, "quantas horas hoje?");
  assert.deepEqual(c.mensagens.map((m) => [m.role, m.texto]), [["user", "quantas horas hoje?"], ["assistant", "6 horas."]]);
  assert.deepEqual((await copiarHistorico({ banco, estado, pessoas: ["gustavo"] })).copiados, {});
  evento("tg-1", 2000, { role: "user", content: "e ontem?" });
  await copiarHistorico({ banco, estado, pessoas: ["gustavo"] });
  [c] = await listar(banco, "gustavo");
  assert.deepEqual(c.mensagens.map((m) => m.texto), ["quantas horas hoje?", "6 horas.", "e ontem?"]);
  assert.equal((await listar(banco, "gustavo")).length, 1);
});

test("resposta do Telegram leva custo do turno e uso da última chamada, para a barra de contexto", async (t) => {
  const { estado, evento } = perfil(t, "gustavo");
  const ds = { provider: "opencode-go", model: "deepseek-v4.1-flash" };
  evento("tg-1", 1000, { role: "user", content: "quantas horas hoje?" });
  // Chamada com tool e chamada final: o custo soma as duas; o contexto é o da última.
  evento("tg-1", 1001, { role: "assistant", ...ds, content: [{ type: "toolCall", name: "composio" }], usage: { input: 2000, output: 50, cacheRead: 30000, cacheWrite: 0, cost: { total: 0.001 } } });
  evento("tg-1", 1002, { role: "toolResult", content: [{ type: "text", text: "x" }] });
  evento("tg-1", 1003, { role: "assistant", ...ds, content: [{ type: "text", text: "6 horas." }], usage: { input: 4000, output: 20, cacheRead: 36000, cacheWrite: 2000, cost: { total: 0.002 } } });
  // Sem custo gravado, a tabela de preços; modelo fora do catálogo fica sem janela.
  evento("tg-1", 2000, { role: "user", content: "e ontem?" });
  evento("tg-1", 2001, { role: "assistant", provider: "x", model: "y", content: "5 horas.", usage: { input: 1000, output: 10 } });
  evento("tg-1", 3000, { role: "user", content: "valeu" });
  evento("tg-1", 3001, { role: "assistant", content: "De nada." });
  const { turnos } = lerTurnos(join(estado, "agents", "gustavo", "agent", "openclaw-agent.sqlite"), 0, { abrir: (a) => new DatabaseSync(a, { readOnly: true }), descomprimir: () => Buffer.from("") });
  const [, seis, , cinco, , nada] = turnos;
  assert.equal(seis.custo, 0.003); assert.equal(seis.modelo, "opencode-go/deepseek-v4.1-flash");
  assert.deepEqual(seis.uso, { contexto: 42000, janela: 400000, cache: 36000 / 42000 });
  assert.equal(cinco.custo, undefined); assert.equal(cinco.modelo, "x/y");
  assert.deepEqual(cinco.uso, { contexto: 1000, janela: null, cache: 0 });
  assert.deepEqual([nada.custo, nada.uso], [undefined, undefined]);
  assert.equal(turnos[0].uso, undefined);
  // O que vai para o banco: quando, custo, modelo e uso em `dados`.
  const consultas = [];
  const q = async (sql, params) => { consultas.push(params); return sql.includes("max(ordem)") ? { rows: [{ proxima: 0 }] } : { rows: [] }; };
  await gravarTurnos({ transacao: (fn) => fn(q) }, "gustavo", { turnos, ate: 3001 });
  const linhas = JSON.parse(consultas.find((p) => typeof p?.[2] === "string" && p[2].startsWith("[")).at(2));
  // A resposta leva a sessão do gateway: com ela o painel acha o Trace do turno (/api/agente/turnos confere o id da conversa).
  assert.deepEqual(linhas[1].dados, { quando: 1003, custo: 0.003, modelo: "opencode-go/deepseek-v4.1-flash", uso: seis.uso, sessao: "tg-1" });
  assert.deepEqual(linhas[0].dados, { quando: 1000 });
});

test("pergunta refeita no Telegram: só mensagem da pessoa, contra a anterior dela, dentro da janela", () => {
  const u = (texto, quando, sessao = "tg-1") => ({ sessao, papel: "user", texto, quando });
  const turnos = [u("quantas horas a Carla fez na obra Moinhos?", 1000), { sessao: "tg-1", papel: "assistant", texto: "quantas horas a Carla fez na obra Moinhos?", quando: 1500 }, u("quantas horas a carla fez na moinhos", 61_000), u("e o Diego?", 62_000)];
  const achadas = reformuladas(turnos);
  assert.equal(achadas.length, 1);
  assert.equal(achadas[0].sessao, "tg-1");
  assert.equal(achadas[0].detalhe.canal, "telegram");
  assert.match(achadas[0].detalhe.anterior, /obra Moinhos/);
  // A primeira do lote compara com a última já copiada; fora da janela não conta.
  assert.equal(reformuladas([u("quantas horas a carla fez na moinhos", 2000)], { texto: "quantas horas a Carla fez na obra Moinhos?", quando: 1000 }).length, 1);
  assert.equal(reformuladas([u("quantas horas a carla fez na moinhos", 1000 + JANELA_REFORMULADA_MS + 1)], { texto: "quantas horas a Carla fez na obra Moinhos?", quando: 1000 }).length, 0);
});

test("a cópia grava o sinal reformulada uma vez, inclusive entre passadas", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const { estado, evento } = perfil(t, "gustavo");
  const gravados = [], sinais = { registrar: async (s) => { gravados.push(s); } };
  evento("tg-1", 1000, { role: "user", content: "quantas horas a Carla fez na obra Moinhos?" });
  evento("tg-1", 1001, { role: "assistant", content: "Não achei." });
  await copiarHistorico({ banco, estado, pessoas: ["gustavo"], sinais });
  assert.equal(gravados.length, 0);
  evento("tg-1", 60_000, { role: "user", content: "quantas horas a carla fez na moinhos" });
  await copiarHistorico({ banco, estado, pessoas: ["gustavo"], sinais });
  assert.equal(gravados.length, 1);
  assert.deepEqual({ ...gravados[0], detalhe: undefined }, { pessoa: "gustavo", tipo: "reformulada", conversa: idDaConversa("gustavo", "tg-1"), detalhe: undefined });
  await copiarHistorico({ banco, estado, pessoas: ["gustavo"], sinais });
  assert.equal(gravados.length, 1);
});

// ---- Reset do OpenClaw: o trecho entre dois resets é uma conversa ----

test("idDaConversa sem trecho é o id de sempre; trecho > 0 entra no hash", () => {
  // Valor fixado: as conversas já copiadas não podem trocar de id.
  assert.equal(idDaConversa("ana", "tg-1"), "5df4aebc-678f-595b-b16a-0e7ba52c01d1");
  assert.equal(idDaConversa("ana", "tg-1", 0), idDaConversa("ana", "tg-1"));
  assert.notEqual(idDaConversa("ana", "tg-1", 5000), idDaConversa("ana", "tg-1"));
  assert.notEqual(idDaConversa("ana", "tg-1", 5000), idDaConversa("ana", "tg-1", 6000));
  assert.match(idDaConversa("ana", "tg-1", 5000), /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

test("lerTurnos marca o trecho de cada turno pelo último reset da sessão", (t) => {
  const { estado, evento, reset } = perfil(t, "gustavo");
  evento("tg-1", 1000, { role: "user", content: "antes" });
  evento("tg-1", 1001, { role: "assistant", content: "ok" });
  reset("tg-1", 5000, "idle");
  evento("tg-1", 6000, { role: "user", content: "depois" });
  reset("tg-1", 9000, "new", { zstd: true });
  evento("tg-1", 9500, { role: "user", content: "depois do /new" });
  const { turnos } = lerTurnos(arquivoDe(estado, "gustavo"), 0, opcoesSqlite);
  assert.deepEqual(turnos.map((x) => [x.texto, x.trecho]), [["antes", 0], ["ok", 0], ["depois", 5000], ["depois do /new", 9000]]);
});

test("passada incremental acha o reset anterior ao ponto, em json e em zstd", (t) => {
  const { estado, evento, reset } = perfil(t, "gustavo");
  evento("tg-1", 1000, { role: "user", content: "antes" });
  reset("tg-1", 5000, "idle");
  evento("tg-1", 6000, { role: "user", content: "depois" });
  reset("tg-1", 7000, "new", { zstd: true });
  evento("tg-1", 8000, { role: "user", content: "outro" });
  const arq = arquivoDe(estado, "gustavo");
  // Depois do primeiro reset (json): o turno novo continua no trecho 5000.
  assert.deepEqual(lerTurnos(arq, 6000, opcoesSqlite).turnos.map((x) => [x.texto, x.trecho]), [["outro", 7000]]);
  assert.deepEqual(lerTurnos(arq, 5500, opcoesSqlite).turnos.map((x) => [x.texto, x.trecho]), [["depois", 5000], ["outro", 7000]]);
  // Depois do reset em zstd (o json_extract não o vê): o trecho é 7000.
  evento("tg-1", 8500, { role: "user", content: "mais um" });
  assert.deepEqual(lerTurnos(arq, 8000, opcoesSqlite).turnos.map((x) => [x.texto, x.trecho]), [["mais um", 7000]]);
});

test("gravarTurnos agrupa por sessão e trecho: cada trecho é uma conversa, a primeira com o id antigo", async () => {
  const chamadas = [];
  const q = async (sql, params) => { chamadas.push({ sql, params }); return sql.includes("max(ordem)") ? { rows: [{ proxima: 0 }] } : { rows: [] }; };
  const u = (texto, quando, trecho) => ({ sessao: "tg-1", trecho, papel: "user", texto, quando });
  await gravarTurnos({ transacao: (fn) => fn(q) }, "ana", { turnos: [u("primeira", 1000, 0), u("segunda", 6000, 5000)], ate: 6000 });
  const inserts = chamadas.filter((c) => c.sql.includes("insert into conversas"));
  assert.deepEqual(inserts.map((c) => [c.params[0], c.params[2]]), [[idDaConversa("ana", "tg-1"), "primeira"], [idDaConversa("ana", "tg-1", 5000), "segunda"]]);
  assert.match(inserts[0].sql, /oculta = false/);
});

test("reset do OpenClaw abre uma conversa nova no painel, e a passada seguinte continua nela", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const { estado, evento, reset } = perfil(t, "gustavo");
  evento("tg-1", 1000, { role: "user", content: "quantas horas hoje?" });
  evento("tg-1", 1001, { role: "assistant", content: "6 horas." });
  reset("tg-1", 5000, "idle");
  evento("tg-1", 6000, { role: "user", content: "oi de novo" });
  await copiarHistorico({ banco, estado, pessoas: ["gustavo"] });
  let lista = await listar(banco, "gustavo");
  assert.equal(lista.length, 2);
  const porId = (id) => lista.find((c) => c.id === id);
  assert.deepEqual(porId(idDaConversa("gustavo", "tg-1")).mensagens.map((m) => m.texto), ["quantas horas hoje?", "6 horas."]);
  assert.deepEqual(porId(idDaConversa("gustavo", "tg-1", 5000)).mensagens.map((m) => m.texto), ["oi de novo"]);
  assert.equal(porId(idDaConversa("gustavo", "tg-1", 5000)).titulo, "oi de novo");
  // Passada incremental: o turno novo vai para a segunda conversa, não volta para a primeira.
  evento("tg-1", 7000, { role: "user", content: "e ontem?" });
  await copiarHistorico({ banco, estado, pessoas: ["gustavo"] });
  lista = await listar(banco, "gustavo");
  assert.equal(lista.length, 2);
  assert.deepEqual(porId(idDaConversa("gustavo", "tg-1")).mensagens.length, 2);
  assert.deepEqual(porId(idDaConversa("gustavo", "tg-1", 5000)).mensagens.map((m) => m.texto), ["oi de novo", "e ontem?"]);
});

test("conversa do Telegram apagada do painel volta quando chega mensagem nova", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const { estado, evento } = perfil(t, "gustavo");
  evento("tg-1", 1000, { role: "user", content: "oi" });
  await copiarHistorico({ banco, estado, pessoas: ["gustavo"] });
  const id = idDaConversa("gustavo", "tg-1");
  await banco.consultar("update conversas set oculta = true where id = $1", [id]);
  evento("tg-1", 2000, { role: "user", content: "voltei" });
  await copiarHistorico({ banco, estado, pessoas: ["gustavo"] });
  const { rows } = await banco.consultar("select oculta from conversas where id = $1", [id]);
  assert.equal(rows[0].oculta, false);
});

const dois = { canais: ["telegram", "whatsapp"] };

function comDoisCanais(t) {
  const { estado, evento } = perfil(t, "ana");
  evento("tg-1", 1000, { role: "user", content: "[OpenClaw session new]" });
  evento("tg-1", 1001, { role: "assistant", content: "Oi pelo Telegram." });
  evento("wa-1", 2000, { role: "user", content: "[OpenClaw session new]" });
  evento("wa-1", 2001, { role: "assistant", content: "Oi pelo WhatsApp." });
  evento("wa-1", 2002, { role: "user", content: "e aí?" });
  return arquivoDe(estado, "ana");
}

test("padrão só Telegram: os turnos e os ids são os de hoje, a sessão do WhatsApp fica de fora", (t) => {
  const { turnos } = lerTurnos(comDoisCanais(t), 0, opcoesSqlite);
  assert.ok(turnos.length > 0);
  assert.ok(turnos.every((x) => x.canal === "telegram"));
  assert.equal(idDaConversa("ana", "s-tg"), idDaConversa("ana", "s-tg", 0, "telegram"));
});

test("com WhatsApp: turno do WhatsApp com canal e id próprios; a abertura do OpenClaw só some no WhatsApp", (t) => {
  const { turnos } = lerTurnos(comDoisCanais(t), 0, { ...opcoesSqlite, ...dois });
  assert.deepEqual([...new Set(turnos.map((x) => x.canal))].sort(), ["telegram", "whatsapp"]);
  assert.ok(!turnos.some((x) => x.canal === "whatsapp" && /^\[OpenClaw session/.test(x.texto)));
  assert.ok(turnos.some((x) => x.canal === "telegram" && /^\[OpenClaw session/.test(x.texto)), "Telegram como hoje");
  assert.notEqual(idDaConversa("ana", "s1", 0, "whatsapp"), idDaConversa("ana", "s1", 0, "telegram"));
});

test("sessão do WhatsApp reconhecida só pelo canal da janela também entra", (t) => {
  const { estado, evento } = perfil(t, "ana");
  const db = new DatabaseSync(arquivoDe(estado, "ana"));
  db.prepare("insert into session_windows values (?, ?, ?)").run("wa-2", "agent:ana:main", "whatsapp");
  db.close();
  evento("wa-2", 3000, { role: "user", content: "oi" });
  assert.equal(lerTurnos(arquivoDe(estado, "ana"), 0, opcoesSqlite).turnos.length, 0);
  assert.deepEqual(lerTurnos(arquivoDe(estado, "ana"), 0, { ...opcoesSqlite, ...dois }).turnos.map((x) => x.canal), ["whatsapp"]);
});

test("lerTurnos pula a mensagem que o OpenClaw grava no lugar do /new ou /clear sozinho", (t) => {
  const { estado, evento, reset } = perfil(t, "ana");
  reset("wa-1", 1000, "new");
  evento("wa-1", 1001, { role: "user", content: "[OpenClaw session new]" });
  evento("wa-1", 1002, { role: "assistant", content: "Bom dia." });
  evento("wa-1", 1003, { role: "user", content: "oi" });
  const { turnos } = lerTurnos(arquivoDe(estado, "ana"), 0, { ...opcoesSqlite, ...dois });
  assert.deepEqual(turnos.map((x) => [x.papel, x.texto]), [["assistant", "Bom dia."], ["user", "oi"]]);
});

test("copia só o WhatsApp, sem tool, e na passada seguinte só o que é novo", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const { estado, evento } = perfil(t, "ana");
  evento("wa-1", 1000, { role: "user", content: [{ type: "text", text: "quantas tarefas hoje?" }] });
  evento("wa-1", 1001, { role: "assistant", content: [{ type: "toolCall", name: "agenda" }] });
  evento("wa-1", 1002, { role: "toolResult", content: [{ type: "text", text: "SEGREDO_TOOL" }] });
  evento("wa-1", 1003, { role: "assistant", content: [{ type: "text", text: "3 tarefas." }] });
  evento("painel-1", 1004, { role: "user", content: "do painel" });
  const copiar = (pessoas) => copiarHistorico({ banco, estado, pessoas, ...dois });
  assert.deepEqual((await copiar(["ana", "sem-perfil"])).copiados, { ana: 2 });
  let [c] = await listar(banco, "ana");
  assert.equal(c.canal, "whatsapp");
  assert.equal(c.titulo, "quantas tarefas hoje?");
  assert.deepEqual(c.mensagens.map((m) => [m.role, m.texto]), [["user", "quantas tarefas hoje?"], ["assistant", "3 tarefas."]]);
  assert.deepEqual((await copiar(["ana"])).copiados, {});
  evento("wa-1", 2000, { role: "user", content: "e ontem?" });
  await copiar(["ana"]);
  [c] = await listar(banco, "ana");
  assert.deepEqual(c.mensagens.map((m) => m.texto), ["quantas tarefas hoje?", "3 tarefas.", "e ontem?"]);
  assert.equal((await listar(banco, "ana")).length, 1);
});

test("os dois canais na mesma passada: uma conversa por canal e um só ponto por pessoa", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const { estado, evento } = perfil(t, "ana");
  evento("tg-1", 1000, { role: "user", content: "pelo telegram" });
  evento("wa-1", 2000, { role: "user", content: "pelo zap" });
  assert.deepEqual((await copiarHistorico({ banco, estado, pessoas: ["ana"], ...dois })).copiados, { ana: 2 });
  assert.deepEqual((await listar(banco, "ana")).map((c) => c.canal).sort(), ["telegram", "whatsapp"]);
  const { rows } = await banco.consultar("select count(*)::int as n from historico_copiado where pessoa = 'ana'");
  assert.equal(rows[0].n, 1);
});

test("conversa do WhatsApp apagada do painel volta quando chega mensagem nova", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const { estado, evento } = perfil(t, "ana");
  evento("wa-1", 1000, { role: "user", content: "oi" });
  await copiarHistorico({ banco, estado, pessoas: ["ana"], ...dois });
  const id = idDaConversa("ana", "wa-1", 0, "whatsapp");
  await banco.consultar("update conversas set oculta = true where id = $1", [id]);
  evento("wa-1", 2000, { role: "user", content: "voltei" });
  await copiarHistorico({ banco, estado, pessoas: ["ana"], ...dois });
  const { rows } = await banco.consultar("select oculta from conversas where id = $1", [id]);
  assert.equal(rows[0].oculta, false);
});
