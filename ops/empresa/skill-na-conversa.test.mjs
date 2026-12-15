import { test } from "node:test";
import assert from "node:assert/strict";
import { paramsComConversa, conversaValida, sessaoValida, textoDaPropostaNaConversa } from "./skill-na-conversa.mjs";

test("propor_skill na conversa do painel ou do Telegram ganha a chave do contexto; o que o modelo mandou some", () => {
  const ev = { toolName: "brain_ana__propor_skill", params: { nome: "x", conversa: "agent:bia:explicit:z", sessao: "z" } };
  assert.deepEqual(paramsComConversa(ev, { sessionKey: "agent:ana:explicit:c1", sessionId: "c1" }, { ligado: true }).params,
    { nome: "x", conversa: "agent:ana:explicit:c1", sessao: "c1" });
  assert.deepEqual(paramsComConversa(ev, { sessionKey: "agent:ana:explicit:c1" }, { ligado: false }).params, { nome: "x", conversa: null, sessao: null });
  assert.deepEqual(paramsComConversa(ev, { sessionKey: "agent:ana:explicit:c1", jobId: "j" }, { ligado: true }).params, { nome: "x", conversa: null, sessao: null });
  assert.equal(paramsComConversa({ toolName: "brain_ana__propor", params: {} }, {}, { ligado: true }), undefined);
});

test("rotina, delegada, cron, heartbeat, WhatsApp e chave estranha: conversa e sessao viram null", () => {
  const ev = { toolName: "brain_ana__propor_skill", params: { nome: "x", conversa: "forjada", sessao: "forjada" } };
  const nulo = { nome: "x", conversa: null, sessao: null };
  const ctx = { sessionKey: "agent:ana:explicit:c1", sessionId: "c1" };
  assert.deepEqual(paramsComConversa(ev, ctx, { ligado: true, rotina: true }).params, nulo);
  assert.deepEqual(paramsComConversa(ev, ctx, { ligado: true, delegada: true }).params, nulo);
  assert.deepEqual(paramsComConversa(ev, { ...ctx, trigger: "cron" }, { ligado: true }).params, nulo);
  assert.deepEqual(paramsComConversa(ev, { ...ctx, trigger: "heartbeat" }, { ligado: true }).params, nulo);
  assert.deepEqual(paramsComConversa(ev, { sessionKey: "agent:ana:whatsapp:direct:+5551999999999", sessionId: "w" }, { ligado: true }).params, nulo);
  assert.deepEqual(paramsComConversa(ev, {}, { ligado: true }).params, nulo);
  assert.deepEqual(paramsComConversa(ev, undefined, { ligado: true }).params, nulo);
  assert.deepEqual(paramsComConversa({ toolName: "brain_ana__propor_skill" }, ctx, {}).params, { conversa: null, sessao: null });
  // sessionId que não é texto não passa
  assert.equal(paramsComConversa(ev, { ...ctx, sessionId: 5 }, { ligado: true }).params.sessao, null);
});

test("conversaValida confere o formato e a pessoa da chave", () => {
  assert.equal(conversaValida("agent:ana:explicit:c1", "ana"), true);
  assert.equal(conversaValida("agent:ana--financas:telegram:direct:9", "ana"), true);
  assert.equal(conversaValida("agent:bia:explicit:c1", "ana"), false);
  assert.equal(conversaValida("agent:bia--x:telegram:direct:9", "ana"), false);
  assert.equal(conversaValida("agent:anabela:explicit:c1", "ana"), false);
  for (const v of [null, undefined, "", "agent:ana:whatsapp:direct:+5551999999999", 42, {}, ["agent:ana:explicit:c1"], `agent:ana:explicit:${"a".repeat(300)}`, "agent:ana:explicit:c1\n"]) assert.equal(conversaValida(v, "ana"), false, String(v).slice(0, 30));
  assert.equal(conversaValida("agent:ana:explicit:c1", ""), false);
});

test("sessaoValida: uuid ou nada", () => {
  assert.equal(sessaoValida(null), true);
  assert.equal(sessaoValida(undefined), true);
  assert.equal(sessaoValida("11111111-2222-3333-4444-555555555555"), true);
  for (const v of ["c1", "", 5, {}, "x".repeat(36)]) assert.equal(sessaoValida(v), false, String(v));
});

test("texto da proposta: dono aprova ali; colaborador espera o dono; nos dois, nada gravado", () => {
  const p = { id: "abc-123456", nome: "relatorio" };
  assert.match(textoDaPropostaNaConversa(p, { dono: true }), /relatorio.*aprovar aqui na conversa.*Nada foi gravado/s);
  assert.match(textoDaPropostaNaConversa(p, { dono: false }), /dono.*Nada foi gravado/s);
});
