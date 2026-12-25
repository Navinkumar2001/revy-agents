// A linha por resposta do que roda no gateway: canal de cada jeito de pedir, uma linha por resposta mesmo com nova tentativa,
// quem cortou o turno, tokens e custo iguais aos da aba Uso, e nada de texto.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PREAMBULO } from "../aprovacao/crons.mjs";
import { sessaoDaDelegacao } from "../agente/delegacao.mjs";
import { mensagemDoItem, PREAMBULO_EVENTO } from "../rotinas/rodada.mjs";
import { pedidoDeMelhoria, pedidoDeMelhoriaDoAgente } from "../../site/servidor/agente.mjs";
import { comFormatoDoPainel, pedidoDeApresentacao } from "../../site/servidor/apresentacao.mjs";
import { PEDIDO_DE_RESUMO } from "../../site/servidor/contexto-da-conversa.mjs";
import { CONTINUE_O_TRABALHO, RESPONDA_O_MEIO } from "../../site/servidor/meio-do-turno.mjs";
import { registrarPasso } from "../agente/passos.mjs";
import { FRASES, turnosEmMemoria, usarTurnos } from "./turnos.mjs";
import { criarTurnosDoGateway, marcaDoPedido, registrarSemGateway } from "./turnos-do-gateway.mjs";

const CONVERSA = "0f8fad5b-d9cb-469f-a165-70867728950e";
const AGENTE = "zq-inventado-7", ENTRADA = `ana--${AGENTE}`;

function montar(t, { vinculos = {}, inicio = 1_000_000 } = {}) {
  const raiz = mkdtempSync(join(tmpdir(), "turnos-gw-"));
  t.after(() => rmSync(raiz, { recursive: true, force: true, maxRetries: 5 }));
  mkdirSync(join(raiz, "config"), { recursive: true });
  writeFileSync(join(raiz, "config", "pessoas.json"), JSON.stringify({ ana: { nome: "Ana", dono: true } }));
  writeFileSync(join(raiz, "config", "agentes.json"), JSON.stringify({ agentes: { [AGENTE]: { nome: "Zq Inventado", personagem: "ideias", faz: "", instrucoes: "" } } }));
  const memoria = turnosEmMemoria(), relogio = { t: inicio }, esperas = [];
  const g = criarTurnosDoGateway({
    raiz, registrar: (x) => memoria.registrar(x), vinculoDaSessao: async (s) => vinculos[s] ?? null, agora: () => relogio.t,
    esperar: (fn, ms) => { const e = { fn, ms, vale: true }; esperas.push(e); return () => { e.vale = false; }; },
  });
  // Passa o tempo da espera e deixa as gravações terminarem.
  const assentar = async () => { for (const e of esperas.splice(0)) if (e.vale) e.fn(); await new Promise((r) => setTimeout(r, 20)); return memoria.linhas; };
  const ctx = (mais = {}) => ({ sessionId: CONVERSA, sessionKey: `agent:${ENTRADA}:explicit:${CONVERSA}`, agentId: ENTRADA, runId: "r1", ...mais });
  // Uma resposta inteira, como o OpenClaw a conta: llm_input, agent_end, llm_output, fim.
  const responder = (c, { prompt = "oi", fim = { success: true, messages: [] }, saida = null, dura = 500 } = {}) => {
    const s = c.sessionId;
    g.abrir(s, c, { provider: "provedor-x", model: "modelo-y", prompt }, relogio.t);
    relogio.t += dura;
    g.acabou(s, c, fim);
    if (saida) g.saida(s, saida);
    g.fechar(s, relogio.t);
  };
  return { raiz, g, memoria, relogio, esperas, assentar, ctx, responder };
}

test("canal: painel, Telegram, WhatsApp, rotina, agente e sistema, sem lista de nomes", async (t) => {
  const m = montar(t, { vinculos: { [CONVERSA]: null, "rot-1": { cron: "resumo-da-manha", sessao: "rot-1" } } });
  const origem = `agent:ana:explicit:${CONVERSA}`, delegada = sessaoDaDelegacao(origem, AGENTE);
  mkdirSync(join(m.raiz, "estado", "delegacoes", "ana", "agentes", AGENTE, "sessoes"), { recursive: true });
  writeFileSync(join(m.raiz, "estado", "delegacoes", "ana", "agentes", AGENTE, "sessoes", `${delegada}.chave`), origem);
  const casos = [
    [{}, {}, ["painel", CONVERSA, null]],
    [{ agentId: "ana", sessionKey: `agent:ana:explicit:${CONVERSA}`, messageProvider: "webchat" }, {}, ["painel", CONVERSA, null]],
    [{ sessionId: "s-tel", sessionKey: `agent:${ENTRADA}:telegram:direct:123`, messageProvider: "telegram" }, {}, ["telegram", null, null]],
    [{ sessionId: "s-zap", sessionKey: "agent:ana:whatsapp:direct:+5511999990000", agentId: "ana" }, {}, ["whatsapp", null, null]],
    [{ sessionId: "s-main", sessionKey: "agent:ana:main", agentId: "ana", messageProvider: "telegram" }, {}, ["telegram", null, null]],
    [{ sessionId: "rot-1", sessionKey: `agent:${ENTRADA}:explicit:rot-1` }, { prompt: `${PREAMBULO}faça o resumo` }, ["rotina", null, "resumo-da-manha"]],
    [{ sessionId: "s-cron", sessionKey: "agent:ana:cron:x", agentId: "ana", jobId: "j1" }, {}, ["rotina", null, null]],
    [{ sessionId: delegada, sessionKey: `agent:${ENTRADA}:explicit:${delegada}` }, {}, ["agente", CONVERSA, null]],
    [{ sessionId: "s-rev", sessionKey: `agent:ana--revy:explicit:s-rev`, agentId: "ana--revy" }, {}, ["agente", null, null]],
    [{ sessionId: "s-sub", sessionKey: `agent:${ENTRADA}:subagent:abc` }, {}, ["agente", null, null]],
    [{ sessionId: "s-ref", sessionKey: "agent:reflexao:explicit:s-ref", agentId: "reflexao" }, { prompt: `${PREAMBULO}[Reflexão noturna` }, ["sistema", null, null]],
    [{ sessionId: "s-hb", sessionKey: "agent:ana:main", agentId: "ana", trigger: "heartbeat" }, {}, ["sistema", null, null]],
    [{}, { prompt: PEDIDO_DE_RESUMO }, ["sistema", CONVERSA, null]],
    [{}, { prompt: CONTINUE_O_TRABALHO }, ["sistema", CONVERSA, null]],
    [{}, { prompt: pedidoDeMelhoria("texto da pessoa") }, ["sistema", null, null]],
  ];
  for (const [i, [mais, opcoes, esperado]] of casos.entries()) {
    m.memoria.linhas.length = 0;
    m.relogio.t += 1000;
    m.responder(m.ctx({ runId: `run-${i}`, ...mais }), opcoes);
    const [l] = await m.assentar();
    assert.deepEqual([l?.canal, l?.conversa, l?.rotina], esperado, JSON.stringify(mais) + (opcoes.prompt ?? "").slice(0, 60));
    assert.equal(l.motor, "openclaw");
  }
});

test("as marcas batem com os textos que o painel e o timer mandam, e fala de gente não vira marca", (t) => {
  const { raiz } = montar(t);
  const sistema = [PEDIDO_DE_RESUMO, CONTINUE_O_TRABALHO, RESPONDA_O_MEIO(["cadê?"]), comFormatoDoPainel(pedidoDeApresentacao(raiz, "ana", AGENTE)), `[Painel]\n${PEDIDO_DE_RESUMO}`];
  for (const x of sistema) assert.equal(marcaDoPedido(x), "sistema", x.slice(0, 80));
  for (const x of [pedidoDeMelhoria("x"), pedidoDeMelhoriaDoAgente({ nome: "x" })]) assert.equal(marcaDoPedido(x), "avulsa");
  for (const x of [`${PREAMBULO}olá`, `[Thu 2026-12-24 08:00 GMT-3] ${PREAMBULO}olá`, PREAMBULO_EVENTO, mensagemDoItem({ pedido: "x" }, { titulo: "t" })]) assert.equal(marcaDoPedido(x), "rotina", x.slice(0, 80));
  for (const x of ["oi", "o que é uma [Painel: tarefa avulsa, fora de qualquer conversa.]?", null, comFormatoDoPainel("me ajuda com a rotina")]) assert.equal(marcaDoPedido(x), null);
});

test("uma linha: hora da linha `inicio`, duração, primeiro sinal, ferramentas, tokens e custo das mensagens deste turno", async (t) => {
  const m = montar(t), c = m.ctx({ sessionId: "s1", sessionKey: `agent:${ENTRADA}:telegram:direct:1` }), t0 = m.relogio.t;
  m.g.abrir("s1", c, { provider: "deepseek", model: "deepseek-v4.1-flash", prompt: "oi" }, t0);
  m.g.passo("s1", { tipo: "modelo", fase: "inicio", id: "modelo-1", desde: t0 }, t0);
  m.g.passo("s1", { tipo: "passo", fase: "inicio", id: "a", tool: "exec", rotulo: "Rodando um comando", detalhe: "cat .env" }, t0 + 700);
  m.g.passo("s1", { tipo: "passo", fase: "fim", id: "a", tool: "exec", rotulo: "Rodando um comando", detalhe: "cat .env", saida: "SENHA=1", ms: 90, ok: false }, t0 + 800);
  m.g.barrou("s1", "b");
  m.g.passo("s1", { tipo: "passo", fase: "fim", id: "b", tool: "composio__GMAIL_SEND_EMAIL", rotulo: "Mandando o e-mail", ms: 5, ok: false }, t0 + 900);
  const uso = (input, output, cacheRead) => ({ role: "assistant", provider: "deepseek", model: "deepseek-v4.1-flash", usage: { input, output, cacheRead, cacheWrite: 0 } });
  m.relogio.t = t0 + 2000;
  m.g.acabou("s1", c, { success: true, messages: [{ ...uso(9e6, 9e6, 0), timestamp: t0 - 5 }, { ...uso(1000, 100, 5000), timestamp: t0 + 600 }, { role: "toolResult", timestamp: t0 + 800 }, { ...uso(200, 50, 6000), timestamp: t0 + 1900 }] });
  // O llm_output traz a soma da tentativa: conta uma vez só.
  m.g.saida("s1", { provider: "deepseek", model: "deepseek-v4.1-flash", usage: { input: 1200, output: 150, cacheRead: 11000 } });
  m.g.fechar("s1", t0 + 2000);
  const [l] = await m.assentar();
  assert.equal(l.quando.getTime(), t0);
  assert.deepEqual([l.pessoa, l.agente, l.modelo, l.sessao], ["ana", AGENTE, "deepseek/deepseek-v4.1-flash", "s1"]);
  assert.deepEqual([l.duracao_ms, l.primeira_ms, l.entrada, l.saida, l.cache_lido, l.cache_escrito], [2000, 700, 1200, 150, 11000, 0]);
  assert.equal(l.custo, Math.round((1200 * 0.3 + 150 * 1.2 + 11000 * 0.006)) / 1e6);
  assert.deepEqual(l.ferramentas, [{ nome: "Rodando um comando", n: 1, erros: 1, ms: 90 }, { nome: "Mandando o e-mail", n: 1, erros: 0, ms: 5 }]);
});

test("sem as mensagens, valem os tokens do llm_output; modelo sem preço fica com custo nulo; texto que chega inteiro é o primeiro sinal", async (t) => {
  const m = montar(t);
  m.responder(m.ctx(), { saida: { provider: "provedor-novo", model: "modelo-novo", usage: { input: 10, output: 2 } } });
  const [l] = await m.assentar();
  assert.deepEqual([l.modelo, l.entrada, l.saida, l.custo, l.primeira_ms, l.resultado], ["provedor-novo/modelo-novo", 10, 2, null, 500, "ok"]);
});

test("a mesma resposta tentada de novo no mesmo run é uma linha só, com a hora da primeira e o resultado da última", async (t) => {
  const m = montar(t), c = m.ctx(), t0 = m.relogio.t;
  m.responder(c, { fim: { success: false, error: "HTTP 503 Service Unavailable", messages: [] } });
  assert.equal(m.memoria.linhas.length, 0, "a falha espera");
  m.relogio.t += 1000;
  m.responder(c, { fim: { success: true, messages: [] }, saida: { provider: "outro", model: "reserva", usage: { input: 1, output: 1 } } });
  const linhas = await m.assentar();
  assert.equal(linhas.length, 1);
  assert.deepEqual([linhas[0].quando.getTime(), linhas[0].duracao_ms, linhas[0].resultado, linhas[0].motivo, linhas[0].modelo], [t0, 2000, "ok", null, "outro/reserva"]);
  m.responder(m.ctx({ runId: "r2" }));
  assert.equal((await m.assentar()).length, 2, "outro run é outra resposta");
});

test("falha: o motivo sai do erro cru, que não é guardado; a frase é a de sempre", async (t) => {
  const m = montar(t);
  const casos = [
    [{ success: false, error: "401 invalid api key sk-abc /home/ana/segredo" }, "login"],
    [{ success: false, error: "429 rate limit reached for org-ana" }, "limite"],
    [{ success: true, messages: [{ role: "assistant", stopReason: "error", errorMessage: "connect ECONNREFUSED 10.1.2.3:443", timestamp: 9e15 }] }, "conexao"],
    [{ success: false, messages: [] }, "tempo"],
  ];
  for (const [i, [fim, motivo]] of casos.entries()) {
    m.memoria.linhas.length = 0; m.relogio.t += 1000;
    m.responder(m.ctx({ runId: `f${i}` }), { fim });
    const [l] = await m.assentar();
    assert.deepEqual([l.resultado, l.motivo, l.erro], ["falhou", motivo, FRASES[motivo]]);
  }
});

test("quem cortou: o Parar do painel e a mensagem que para no Telegram são `parado`; o prazo do gateway é falha", async (t) => {
  const m = montar(t), cortado = { success: false, messages: [] };
  const ciclo = (runId, data) => m.g.ciclo({ runId, stream: "lifecycle", data: { phase: "end", ...data } });
  const passar = async (runId, fazer, mais = {}) => {
    m.memoria.linhas.length = 0; m.relogio.t += 60_000;
    const c = m.ctx({ runId, ...mais });
    m.g.abrir(c.sessionId, c, {}, m.relogio.t); m.relogio.t += 30_000;
    fazer(() => { m.g.acabou(c.sessionId, c, cortado); m.g.fechar(c.sessionId, m.relogio.t); }, c);
    const [l] = await m.assentar();
    return [l.resultado, l.motivo];
  };
  assert.deepEqual(await passar("p1", (acabar) => { ciclo("p1", { status: "cancelled", aborted: true, stopReason: "rpc" }); acabar(); }), ["parado", null]);
  assert.deepEqual(await passar("p2", (acabar) => { acabar(); ciclo("p2", { status: "cancelled", aborted: true, stopReason: "rpc" }); }), ["parado", null], "o aviso pode vir depois");
  assert.deepEqual(await passar("p3", (acabar) => { ciclo("p3", { status: "cancelled", aborted: true, stopReason: "timeout" }); acabar(); }), ["falhou", "tempo"]);
  assert.deepEqual(await passar("p4", (acabar) => { ciclo("p4", { aborted: true, stopReason: "aborted" }); acabar(); }), ["falhou", "tempo"], "cortado sem dizer por quem: o prazo");
  assert.deepEqual(await passar("p5", (acabar) => { ciclo("p5", { aborted: true, stopReason: "restart" }); acabar(); }), ["falhou", "outro"]);
  const tel = { sessionId: "s-tel", sessionKey: `agent:${ENTRADA}:telegram:direct:9` };
  assert.deepEqual(await passar("p6", (acabar, c) => { m.g.chegou(c.sessionKey); acabar(); }, tel), ["parado", null]);
  assert.deepEqual(await passar("p7", (acabar, c) => { m.g.chegou(c.sessionKey); m.relogio.t += 60_000; acabar(); }, tel), ["falhou", "tempo"], "a mensagem de um minuto antes não parou nada");
});

test("o pedido que caiu antes de ir ao modelo e o teto do dia também deixam linha", async (t) => {
  const m = montar(t);
  m.relogio.t += 5000;
  m.g.acabou("s9", m.ctx({ sessionId: "s9", runId: "x1" }), { success: false, error: "prompt is too long", durationMs: 1200 });
  m.g.fechar("s9", m.relogio.t);
  const [a] = await m.assentar();
  assert.deepEqual([a.resultado, a.motivo, a.duracao_ms, a.quando.getTime()], ["falhou", "modelo", 1200, m.relogio.t - 1200]);
  m.memoria.linhas.length = 0;
  m.g.teto("s-tel", m.ctx({ sessionId: "s-tel", sessionKey: `agent:${ENTRADA}:telegram:direct:9` }), { cleanedBody: "segredo da ana" }, "Seu limite de uso de hoje acabou. Amanhã eu volto a responder.");
  const [b] = await m.assentar();
  assert.deepEqual([b.canal, b.resultado, b.motivo, b.erro], ["telegram", "falhou", "teto", "Seu limite de uso de hoje acabou. Amanhã eu volto a responder."]);
});

test("nenhum gancho lança, com o que vier, e a gravação que falha não aparece", async (t) => {
  const m = montar(t);
  for (const nome of Object.keys(m.g)) for (const args of [[], [null, null, null, null], ["s", {}, null], [{}, {}, {}, {}]]) assert.doesNotThrow(() => m.g[nome](...args), nome);
  await m.assentar();
  const g = criarTurnosDoGateway({ raiz: m.raiz, registrar: async () => { throw new Error("fora"); }, esperar: (fn) => { fn(); return () => {}; } });
  g.abrir("s", m.ctx(), {}); g.acabou("s", m.ctx(), { success: true }); g.fechar("s");
  await new Promise((r) => setTimeout(r, 20));
});

test("o gateway fora do ar: quem perguntou grava a falha; se o plugin já viu a resposta, a linha é dele", async (t) => {
  const { raiz } = montar(t), memoria = turnosEmMemoria(), estado = join(raiz, "estado-perfil");
  const base = { raiz, estado, pessoa: "ana", agente: AGENTE, sessao: CONVERSA, desde: 1000, agora: 4000 };
  assert.equal(await registrarSemGateway({ ...base, erro: "ECONNREFUSED" }), false, "sem banco não faz nada");
  usarTurnos(raiz, memoria);
  await registrarSemGateway({ ...base, erro: "Gateway is still starting em /home/ana", frase: "O agente está iniciando. Tente de novo em um minuto." });
  await registrarSemGateway({ ...base, desde: 2000, rotina: "resumo-da-manha", erro: "passou do tempo: a rotina não terminou em 30 min" });
  await registrarSemGateway({ ...base, desde: 3000, pedido: comFormatoDoPainel(pedidoDeApresentacao(raiz, "ana", AGENTE)), erro: "segredo da ana" });
  assert.deepEqual(memoria.linhas.map((l) => [l.canal, l.conversa, l.rotina, l.motivo, l.erro, l.duracao_ms]), [
    ["painel", CONVERSA, null, "conexao", "O agente está iniciando. Tente de novo em um minuto.", 3000],
    ["rotina", null, "resumo-da-manha", "tempo", FRASES.tempo, 2000],
    ["sistema", CONVERSA, null, "outro", FRASES.outro, 1000],
  ]);
  registrarPasso(estado, CONVERSA, { tipo: "inicio" });
  assert.equal(await registrarSemGateway({ ...base, desde: 5000, erro: "x" }), false);
  assert.equal(memoria.linhas.length, 3);
});
