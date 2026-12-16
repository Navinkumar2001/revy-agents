import { test } from "node:test";
import assert from "node:assert/strict";
import { ambienteDoAjudante, configOpenClaw, decidir, ehAjudante, orientacao } from "./ajudantes.mjs";

const SO_PAINEL = "Ajudantes só na conversa pelo painel.";
const painel = { chave: "agent:revy:explicit:7f3c" };
const ajudante = { chave: "agent:revy:subagent:9a1b-22" };
const abrir = { tool: "sessions_spawn", params: { task: "ler a pasta A", collect: true } };

test("ehAjudante: só a chave de subagente", () => {
  assert.equal(ehAjudante("agent:revy:subagent:9a1b-22"), true);
  assert.equal(ehAjudante("agent:ana--agente:subagent:x"), true);
  assert.equal(ehAjudante("agent:revy:explicit:7f3c"), false);
  assert.equal(ehAjudante("agent:revy:telegram:direct:123"), false);
  assert.equal(ehAjudante(undefined), false);
});

test("decidir: no painel, com o módulo ligado, abre ajudante e espera", () => {
  assert.deepEqual(decidir({ ligado: true, ...abrir, sessao: painel }), { ok: true });
  assert.deepEqual(decidir({ ligado: true, tool: "agents_wait", params: {}, sessao: painel }), { ok: true });
});

test("decidir: com o módulo desligado, a tool de ajudante é barrada até no painel", () => {
  assert.deepEqual(decidir({ ligado: false, ...abrir, sessao: painel }), { ok: false, motivo: SO_PAINEL });
  assert.deepEqual(decidir({ ligado: false, tool: "agents_wait", params: {}, sessao: painel }), { ok: false, motivo: SO_PAINEL });
});

test("decidir: fora do painel (Telegram, WhatsApp, rotina, cron, delegação) a tool de ajudante é barrada", () => {
  const fora = [
    { chave: "agent:revy:telegram:direct:123" },
    { chave: "agent:revy:whatsapp:direct:+5511" },
    { chave: "agent:revy:explicit:7f3c", rotina: true },
    { chave: "agent:revy:explicit:7f3c", jobId: "j1" },
    { chave: "agent:revy:explicit:7f3c", gatilho: "cron" },
    { chave: "agent:revy:explicit:7f3c", gatilho: "heartbeat" },
    { chave: "agent:revy:explicit:7f3c", delegada: true },
    {},
  ];
  for (const sessao of fora) {
    assert.deepEqual(decidir({ ligado: true, ...abrir, sessao }), { ok: false, motivo: SO_PAINEL }, JSON.stringify(sessao));
    assert.deepEqual(decidir({ ligado: true, tool: "agents_wait", params: {}, sessao }), { ok: false, motivo: SO_PAINEL }, JSON.stringify(sessao));
  }
  assert.deepEqual(decidir({ ligado: true, ...abrir, sessao: { ...painel, gatilho: "user" } }), { ok: true });
});

test("decidir: ajudante não abre outro ajudante", () => {
  const r = decidir({ ligado: true, ...abrir, sessao: ajudante });
  assert.equal(r.ok, false);
  assert.match(r.motivo, /não abre outro ajudante/);
});

test("decidir: ajudante aberto sem collect seria entregue depois do turno, então é barrado com o jeito certo", () => {
  const r = decidir({ ligado: true, tool: "sessions_spawn", params: { task: "ler" }, sessao: painel });
  assert.equal(r.ok, false);
  assert.match(r.motivo, /collect: true/);
  assert.match(r.motivo, /agents_wait/);
});

test("decidir: no ajudante, a ação que pediria o sim é barrada e manda devolver a quem chamou", () => {
  const r = decidir({ ligado: true, tool: "GMAIL_SEND_EMAIL", params: {}, sessao: ajudante, sim: { titulo: "Enviar email para o fornecedor" } });
  assert.deepEqual(r, { ok: false, motivo: "Precisa do sim do dono: Enviar email para o fornecedor. Não faça. Devolva a quem te chamou o que faltou fazer." });
});

test("decidir: tool comum passa, no ajudante e fora dele; o sim fora do ajudante segue a aprovação de sempre", () => {
  assert.deepEqual(decidir({ ligado: true, tool: "read", params: {}, sessao: ajudante, sim: null }), { ok: true });
  assert.deepEqual(decidir({ ligado: false, tool: "read", params: {}, sessao: { chave: "agent:revy:telegram:direct:1" } }), { ok: true });
  assert.deepEqual(decidir({ ligado: true, tool: "GMAIL_SEND_EMAIL", params: {}, sessao: painel, sim: { titulo: "Enviar email" } }), { ok: true });
});

test("configOpenClaw: profundidade 1, até 4, pensamento no máximo, tempo abaixo do teto do turno; modelo e agentes herdados", () => {
  const c = configOpenClaw();
  assert.deepEqual(c, { maxSpawnDepth: 1, maxChildrenPerAgent: 4, maxConcurrent: 4, thinking: "max", runTimeoutSeconds: 480 });
  assert.ok(c.runTimeoutSeconds < 600);
  assert.equal("model" in c, false);
  assert.equal("allowAgents" in c, false);
});

test("ambienteDoAjudante: sem provedor nada; com provedor o ajudante fica preso ao modelo dele, no esforço máximo", () => {
  assert.deepEqual(ambienteDoAjudante(null), {});
  assert.deepEqual(ambienteDoAjudante({ baseUrl: "https://x", chave: "k", modelo: "deepseek-v4.1-flash" }), {
    CLAUDE_CODE_SUBAGENT_MODEL: "deepseek-v4.1-flash",
    CLAUDE_CODE_SUBAGENT_MODEL_FORCE: "1",
    CLAUDE_CODE_SUBAGENT_EFFORT: "max",
  });
});

test("orientacao: assinatura escolhe Haiku ou Sonnet; provedor e OpenClaw usam o mesmo modelo; todas dizem o limite", () => {
  const assinatura = orientacao("assinatura"), provedor = orientacao("provedor"), openclaw = orientacao("openclaw");
  for (const t of [assinatura, provedor, openclaw]) {
    assert.match(t, /até 4 ajudantes/);
    assert.match(t, /não abre outro ajudante/);
  }
  assert.match(assinatura, /haiku/);
  assert.match(assinatura, /sonnet/);
  assert.match(assinatura, /pedir um modelo/);
  for (const t of [provedor, openclaw]) {
    assert.doesNotMatch(t, /haiku|sonnet/i);
    assert.match(t, /mesmo modelo/);
  }
  assert.match(openclaw, /collect: true/);
  assert.match(openclaw, /agents_wait/);
  assert.match(openclaw, /sim/);
  assert.throws(() => orientacao("outro"));
});

test("orientacao: o modelo pedido pelo dono vale onde ele existe; se não existir, o padrão e um aviso", () => {
  // Assinatura: só os aliases da tool Agent existem.
  assert.match(orientacao("assinatura"), /haiku, sonnet ou opus/);
  assert.match(orientacao("assinatura"), /avise o dono/);
  // OpenClaw: sessions_spawn aceita `model` por chamada; os modelos do provedor existem ali.
  assert.match(orientacao("openclaw"), /`model` do sessions_spawn/);
  assert.match(orientacao("openclaw"), /avise o dono/);
  // Claude Code com provedor: o ambiente prende o ajudante no modelo da conversa, nenhum pedido muda isso.
  assert.match(orientacao("provedor"), /usa o mesmo/);
});
