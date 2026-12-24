import { idiomaDeTeste } from "../testes/idioma-de-teste.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, existsSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { decidir, lerSessoes, cuidarDasSessoes, AVISO, AVISO_APROVACAO } from "./sessoes.mjs";
import { registroEmMemoria, conferir } from "../aprovacao/aprovacao.mjs";

const H = 3_600_000;
const chave = "agent:gustavo:telegram:direct:123456";
const hora = (h) => Date.UTC(2026, 9, 24, h + 3); // no relógio de São Paulo, o fuso padrão
const sessao = (o = {}) => ({ chave, sessionId: "s1", lastInteractionAt: 0, totalTokens: 1000, temMensagemDepoisDoReset: true, ...o });

test("decidir: parada há 2h01 com mensagem limpa e avisa às 15h", () => {
  const agora = hora(15);
  const [d] = decidir({ sessoes: [sessao({ lastInteractionAt: agora - 2 * H - 60_000 })], guarda: {}, agora });
  assert.deepEqual(d, { chave, pessoa: "gustavo", canal: "telegram", chat: "123456", sessionId: "s1", acao: "limpar", lastInteractionAt: agora - 2 * H - 60_000, avisar: true });
});

test("decidir: às 23h limpa sem avisar", () => {
  const agora = hora(23);
  const [d] = decidir({ sessoes: [sessao({ lastInteractionAt: agora - 3 * H })], guarda: {}, agora });
  assert.equal(d.acao, "limpar");
  assert.equal(d.avisar, false);
});

test("decidir: nada para 1h59, sem mensagem depois do reset ou já limpa nesse instante", () => {
  const agora = hora(15);
  const parada = agora - 3 * H;
  assert.deepEqual(decidir({ sessoes: [sessao({ lastInteractionAt: agora - 2 * H + 60_000 })], guarda: {}, agora }), []);
  assert.deepEqual(decidir({ sessoes: [sessao({ lastInteractionAt: parada, temMensagemDepoisDoReset: false })], guarda: {}, agora }), []);
  assert.deepEqual(decidir({ sessoes: [sessao({ lastInteractionAt: parada })], guarda: { [chave]: { limpaEm: parada } }, agora }), []);
});

test("decidir: compacta acima de 400 mil, uma vez por lastInteractionAt; parada e grande só limpa", () => {
  const agora = hora(15), recente = agora - 60_000;
  assert.equal(decidir({ sessoes: [sessao({ lastInteractionAt: recente, totalTokens: 400_000 })], guarda: {}, agora }).length, 0);
  const [d] = decidir({ sessoes: [sessao({ lastInteractionAt: recente, totalTokens: 400_001 })], guarda: {}, agora });
  assert.equal(d.acao, "compactar");
  assert.deepEqual(decidir({ sessoes: [sessao({ lastInteractionAt: recente, totalTokens: 400_001 })], guarda: { [chave]: { compactadaEm: recente } }, agora }), []);
  const r = decidir({ sessoes: [sessao({ lastInteractionAt: agora - 3 * H, totalTokens: 500_000 })], guarda: {}, agora });
  assert.deepEqual(r.map((x) => x.acao), ["limpar"]);
});

async function sqliteComSessao(eventos, entry, k = chave) {
  const sqlite = await import("node:sqlite");
  const zlib = await import("node:zlib");
  const arquivo = join(mkdtempSync(join(tmpdir(), "sessoes-")), "o.sqlite");
  const db = new sqlite.DatabaseSync(arquivo);
  db.exec("create table session_nodes (session_key text primary key, current_session_id text, entry_json text, last_interaction_at integer)");
  db.exec("create table transcript_events (session_id text, seq integer, event_json text, event_zstd blob, created_at integer)");
  db.prepare("insert into session_nodes values (?,?,?,?)").run(k, "s1", JSON.stringify(entry), entry.lastInteractionAt);
  db.prepare("insert into session_nodes values (?,?,?,?)").run("agent:gustavo:main", "s9", "{}", 1);
  // Metade em texto, metade em zstd, para cobrir as duas colunas.
  eventos.forEach((e, i) => {
    const texto = JSON.stringify(e);
    if (i % 2) db.prepare("insert into transcript_events values (?,?,?,?,?)").run("s1", i, null, zlib.zstdCompressSync(Buffer.from(texto)), i);
    else db.prepare("insert into transcript_events values (?,?,?,?,?)").run("s1", i, texto, null, i);
  });
  db.close();
  return { arquivo, opcoes: { abrir: (a) => new sqlite.DatabaseSync(a, { readOnly: true }), descomprimir: zlib.zstdDecompressSync } };
}
const msg = (role) => ({ type: "message", message: { role } });

test("lerSessoes: só conversas do Telegram; mensagem depois do último reset", async () => {
  const entry = { lastInteractionAt: 5000, totalTokens: 777, sessionId: "s1" };
  const a = await sqliteComSessao([msg("user"), { type: "reset", reason: "idle" }, msg("assistant")], entry);
  assert.deepEqual(lerSessoes(a.arquivo, a.opcoes), [{ chave, sessionId: "s1", lastInteractionAt: 5000, totalTokens: 777, temMensagemDepoisDoReset: false }]);
  const b = await sqliteComSessao([msg("user"), { type: "reset", reason: "new" }, msg("user")], entry);
  assert.equal(lerSessoes(b.arquivo, b.opcoes)[0].temMensagemDepoisDoReset, true);
  // Não candidata (parada há menos de 2 h, ou já limpa nesse lastInteractionAt): a transcrição nem é lida.
  assert.equal(lerSessoes(b.arquivo, { ...b.opcoes, agora: 5000 + 60_000 })[0].temMensagemDepoisDoReset, false);
  assert.equal(lerSessoes(b.arquivo, { ...b.opcoes, guarda: { [chave]: { limpaEm: 5000 } } })[0].temMensagemDepoisDoReset, false);
});

function cenario(extra = {}) {
  const raiz = mkdtempSync(join(tmpdir(), "sessoes-raiz-"));
  const estado = mkdtempSync(join(tmpdir(), "sessoes-estado-"));
  mkdirSync(join(estado, "agents", "gustavo", "agent"), { recursive: true });
  writeFileSync(join(estado, "agents", "gustavo", "agent", "openclaw-agent.sqlite"), "");
  const agora = hora(15), parada = agora - 3 * H;
  const chamadas = [], enviados = [];
  const base = {
    raiz, agora, pessoas: ["gustavo"], estado,
    lerSessoes: () => [sessao({ lastInteractionAt: parada })],
    chamar: async (m, p) => { chamadas.push([m, p]); },
    enviar: async (m) => { enviados.push(m); },
    registro: registroEmMemoria(),
    ...extra,
  };
  return { base, chamadas, enviados, raiz, agora, parada };
}

test("cuidarDasSessoes: reset que lança não avisa nem grava a guarda", async () => {
  const c = cenario({ chamar: async () => { throw new Error("gateway fora"); } });
  const r = await cuidarDasSessoes(c.base);
  assert.deepEqual(r.limpas, []);
  assert.equal(r.falhas.length, 1);
  assert.deepEqual(c.enviados, []);
  assert.equal(existsSync(join(c.raiz, "estado", "sessoes-guarda.json")), false);
});

test("cuidarDasSessoes: limpa, vence a aprovação pendente, avisa e grava a guarda", async () => {
  const c = cenario();
  const reg = c.base.registro;
  await conferir(reg, { agente: "gustavo", chave, sessao: "x", toolName: "composio__GMAIL_SEND_EMAIL", params: { to: "a@x.com" } }, c.agora - 60_000);
  const r = await cuidarDasSessoes(c.base);
  assert.deepEqual(r.limpas, [chave]);
  assert.deepEqual(c.chamadas, [["sessions.reset", { key: chave, agentId: "gustavo", reason: "reset", expectedSessionId: "s1" }]]);
  assert.deepEqual(c.enviados, [{ para: "dono", texto: `${AVISO}\n${AVISO_APROVACAO}` }]);
  assert.equal([...reg.linhas.values()][0].estado, "expirado");
  const guarda = JSON.parse(readFileSync(join(c.raiz, "estado", "sessoes-guarda.json"), "utf8"));
  assert.deepEqual(guarda, { [chave]: { limpaEm: c.parada } });
});

test("cuidarDasSessoes: sem aprovação o aviso é só a frase fixa; compactar chama sessions.compact", async () => {
  const c = cenario();
  await cuidarDasSessoes(c.base);
  assert.deepEqual(c.enviados, [{ para: "dono", texto: AVISO }]);
  const recente = hora(15) - 60_000;
  const d = cenario({ lerSessoes: () => [sessao({ lastInteractionAt: recente, totalTokens: 410_000 })] });
  const r = await cuidarDasSessoes(d.base);
  assert.deepEqual(r.compactadas, [chave]);
  assert.deepEqual(d.chamadas, [["sessions.compact", { key: chave, agentId: "gustavo" }]]);
  assert.deepEqual(d.enviados, []);
  const guarda = JSON.parse(readFileSync(join(d.raiz, "estado", "sessoes-guarda.json"), "utf8"));
  assert.equal(guarda[chave].compactadaEm, recente);
});

// ---- WhatsApp (segundo canal) ----
const NUM = "+5551900000002";
const chaveZap = `agent:ana:whatsapp:direct:${NUM}`;
const sessaoZap = (o = {}) => sessao({ chave: chaveZap, ...o });

test("decidir: conversa do WhatsApp limpa e avisa pelo número, com canal", () => {
  const agora = hora(15);
  const [d] = decidir({ sessoes: [sessaoZap({ lastInteractionAt: agora - 2 * H - 60_000 })], guarda: {}, agora });
  assert.deepEqual(d, { chave: chaveZap, pessoa: "ana", canal: "whatsapp", numero: NUM, sessionId: "s1", acao: "limpar", lastInteractionAt: agora - 2 * H - 60_000, avisar: true });
});

test("lerSessoes: com canais telegram e whatsapp lê as duas; sem eles só o Telegram", async () => {
  const entry = { lastInteractionAt: 5000, totalTokens: 777, sessionId: "s1" };
  const z = await sqliteComSessao([msg("user"), { type: "reset", reason: "idle" }, msg("assistant")], entry, chaveZap);
  assert.deepEqual(lerSessoes(z.arquivo, { ...z.opcoes, canais: ["telegram", "whatsapp"] }), [{ chave: chaveZap, sessionId: "s1", lastInteractionAt: 5000, totalTokens: 777, temMensagemDepoisDoReset: false }]);
  assert.deepEqual(lerSessoes(z.arquivo, z.opcoes), []);
  const b = await sqliteComSessao([msg("user"), { type: "reset", reason: "new" }, msg("user")], entry, chaveZap);
  assert.equal(lerSessoes(b.arquivo, { ...b.opcoes, canais: ["whatsapp"] })[0].temMensagemDepoisDoReset, true);
});

test("cuidarDasSessoes: conversa do WhatsApp limpa, vence a aprovação pendente, avisa o número e grava a guarda", async () => {
  const c = cenario({ canais: ["telegram", "whatsapp"], pessoas: ["ana"], lerSessoes: () => [sessaoZap({ lastInteractionAt: hora(15) - 3 * H })] });
  mkdirSync(join(c.base.estado, "agents", "ana", "agent"), { recursive: true });
  writeFileSync(join(c.base.estado, "agents", "ana", "agent", "openclaw-agent.sqlite"), "");
  const reg = c.base.registro;
  await conferir(reg, { agente: "ana", chave: chaveZap, sessao: "x", toolName: "composio__GMAIL_SEND_EMAIL", params: { to: "a@x.com" } }, c.agora - 60_000);
  const r = await cuidarDasSessoes(c.base);
  assert.deepEqual(r.limpas, [chaveZap]);
  assert.deepEqual(c.chamadas, [["sessions.reset", { key: chaveZap, agentId: "ana", reason: "reset", expectedSessionId: "s1" }]]);
  assert.deepEqual(c.enviados, [{ canal: "whatsapp", numero: NUM, texto: `${AVISO}
${AVISO_APROVACAO}` }]);
  assert.equal([...reg.linhas.values()][0].estado, "expirado");
  assert.deepEqual(JSON.parse(readFileSync(join(c.raiz, "estado", "sessoes-guarda.json"), "utf8")), { [chaveZap]: { limpaEm: c.parada } });
});

const tg = (pessoa, id) => sessao({ chave: `agent:${pessoa}:telegram:direct:${id}`, lastInteractionAt: hora(15) - 3 * H });
const zap = (pessoa, numero) => sessao({ chave: `agent:${pessoa}:whatsapp:direct:${numero}`, lastInteractionAt: hora(15) - 3 * H });

test("cuidarDasSessoes padrão: só Telegram, aviso com a forma de hoje", async () => {
  const c = cenario({ pessoas: ["gustavo"] });
  await cuidarDasSessoes({ ...c.base, lerSessoes: () => [tg("gustavo", 1), zap("gustavo", NUM)] });
  assert.deepEqual(c.enviados, [{ para: "dono", texto: AVISO }]);
  assert.deepEqual(c.chamadas.map(([, p]) => p.key), ["agent:gustavo:telegram:direct:1"]);
});

test("telegramPorPessoa: o aviso do Telegram leva pessoa e chat da conversa", async () => {
  const c = cenario({ pessoas: ["gustavo"], telegramPorPessoa: true });
  await cuidarDasSessoes({ ...c.base, lerSessoes: () => [tg("gustavo", 990000000001)] });
  assert.deepEqual(c.enviados, [{ canal: "telegram", pessoa: "gustavo", chat: "990000000001", texto: AVISO }]);
});

test("com WhatsApp: o aviso vai para o número da conversa", async () => {
  const c = cenario({ pessoas: ["gustavo"], canais: ["telegram", "whatsapp"] });
  await cuidarDasSessoes({ ...c.base, lerSessoes: () => [zap("gustavo", NUM)] });
  assert.deepEqual(c.enviados, [{ canal: "whatsapp", numero: NUM, texto: AVISO }]);
});

// ---- entradas de agente (pessoa--agente) ----
test("decidir: a chave de um agente traz a entrada inteira em pessoa", () => {
  const agora = hora(15);
  const k = "agent:gustavo--financas:telegram:direct:123456";
  const [d] = decidir({ sessoes: [sessao({ chave: k, lastInteractionAt: agora - 3 * H })], guarda: {}, agora });
  assert.equal(d.pessoa, "gustavo--financas");
});

test("cuidarDasSessoes: acha as sessões das entradas de agente, reseta pela entrada e trata a pessoa", async () => {
  const c = cenario({ telegramPorPessoa: true });
  mkdirSync(join(c.base.estado, "agents", "gustavo--financas", "agent"), { recursive: true });
  writeFileSync(join(c.base.estado, "agents", "gustavo--financas", "agent", "openclaw-agent.sqlite"), "");
  // Entrada de quem não está na lista de pessoas: fica de fora.
  mkdirSync(join(c.base.estado, "agents", "zoe--financas", "agent"), { recursive: true });
  writeFileSync(join(c.base.estado, "agents", "zoe--financas", "agent", "openclaw-agent.sqlite"), "");
  const k = "agent:gustavo--financas:telegram:direct:990000000001";
  const lidos = [];
  const lerSessoes = (sqlite) => { lidos.push(sqlite); return sqlite.includes("gustavo--financas") ? [sessao({ chave: k, lastInteractionAt: c.parada })] : []; };
  const reg = c.base.registro;
  await conferir(reg, { agente: "gustavo--financas", chave: k, sessao: "x", toolName: "composio__GMAIL_SEND_EMAIL", params: { to: "a@x.com" } }, c.agora - 60_000);
  const r = await cuidarDasSessoes({ ...c.base, lerSessoes });
  assert.equal(lidos.length, 2);
  assert.deepEqual(r.limpas, [k]);
  assert.deepEqual(c.chamadas, [["sessions.reset", { key: k, agentId: "gustavo--financas", reason: "reset", expectedSessionId: "s1" }]]);
  // O pedido de aprovação fica na entrada (gustavo--financas), e o aviso vai à pessoa, não à entrada.
  assert.equal([...reg.linhas.values()][0].estado, "expirado");
  // A conversa é com o bot do agente: o aviso leva a entrada para sair pelo mesmo bot.
  assert.deepEqual(c.enviados, [{ canal: "telegram", pessoa: "gustavo", entrada: "gustavo--financas", chat: "990000000001", texto: `${AVISO}\n${AVISO_APROVACAO}` }]);
});

test("conversa da colaboradora com o bot do agente, sem telegramPorPessoa: o aviso leva a entrada e o chat dela, nunca { para: 'dono' }", async () => {
  const c = cenario({ pessoas: ["dono", "ana"], telegramPorPessoa: false });
  mkdirSync(join(c.base.estado, "agents", "ana--financas", "agent"), { recursive: true });
  writeFileSync(join(c.base.estado, "agents", "ana--financas", "agent", "openclaw-agent.sqlite"), "");
  const k = "agent:ana--financas:telegram:direct:123";
  const lerSessoes = (sqlite) => (sqlite.includes("ana--financas") ? [sessao({ chave: k, lastInteractionAt: c.parada })] : []);
  const r = await cuidarDasSessoes({ ...c.base, lerSessoes });
  assert.deepEqual(r.limpas, [k]);
  assert.deepEqual(c.enviados, [{ canal: "telegram", pessoa: "ana", entrada: "ana--financas", chat: "123", texto: AVISO }]);
});

test("aviso que falha na conversa do bot do agente vira falha, sem outro envio", async () => {
  const c = cenario({ pessoas: ["dono", "ana"], enviar: async (m) => { if (m.entrada) throw new Error("bot do agente desligado"); c.enviados.push(m); } });
  mkdirSync(join(c.base.estado, "agents", "ana--financas", "agent"), { recursive: true });
  writeFileSync(join(c.base.estado, "agents", "ana--financas", "agent", "openclaw-agent.sqlite"), "");
  const k = "agent:ana--financas:telegram:direct:123";
  const r = await cuidarDasSessoes({ ...c.base, lerSessoes: (sqlite) => (sqlite.includes("ana--financas") ? [sessao({ chave: k, lastInteractionAt: c.parada })] : []) });
  assert.deepEqual(r.falhas, [{ chave: k, causa: "aviso: bot do agente desligado" }]);
  assert.deepEqual(c.enviados, []);
});

test("conversa com o número de um agente: o aviso do WhatsApp leva a entrada, para sair pela conta dele; a da Revy segue sem entrada", async () => {
  const c = cenario({ pessoas: ["gustavo"], canais: ["telegram", "whatsapp"] });
  mkdirSync(join(c.base.estado, "agents", "gustavo--zq-teste", "agent"), { recursive: true });
  writeFileSync(join(c.base.estado, "agents", "gustavo--zq-teste", "agent", "openclaw-agent.sqlite"), "");
  const doAgente = "agent:gustavo--zq-teste:whatsapp:direct:+5551900000001", daRevy = "agent:gustavo:whatsapp:direct:+5551900000001";
  const lerSessoes = (sqlite) => [sessao({ chave: sqlite.includes("zq-teste") ? doAgente : daRevy, lastInteractionAt: c.parada })];
  const r = await cuidarDasSessoes({ ...c.base, lerSessoes });
  assert.deepEqual(r.limpas.sort(), [daRevy, doAgente].sort());
  assert.deepEqual(c.enviados.sort((a, b) => (a.entrada ? 1 : 0) - (b.entrada ? 1 : 0)), [
    { canal: "whatsapp", numero: "+5551900000001", texto: AVISO },
    { canal: "whatsapp", numero: "+5551900000001", pessoa: "gustavo", entrada: "gustavo--zq-teste", texto: AVISO },
  ]);
});

test("o aviso de conversa nova sai no idioma de quem conversava, com qualquer agente", async (t) => {
  idiomaDeTeste(t, { perfis: { ana: "en" } });
  const c = cenario({ pessoas: ["dono", "ana"], telegramPorPessoa: false });
  mkdirSync(join(c.base.estado, "agents", "ana--horta", "agent"), { recursive: true });
  writeFileSync(join(c.base.estado, "agents", "ana--horta", "agent", "openclaw-agent.sqlite"), "");
  const k = "agent:ana--horta:telegram:direct:123";
  await cuidarDasSessoes({ ...c.base, lerSessoes: (sqlite) => (sqlite.includes("ana--horta") ? [sessao({ chave: k, lastInteractionAt: c.parada })] : []) });
  assert.match(c.enviados[0].texto, /^Our chat was idle for 2 hours/);
});
