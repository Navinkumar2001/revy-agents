// Em que agente a rotina proposta pela conversa vai rodar: vem do contexto do gateway, nunca do que o modelo escreve.
import { test } from "node:test";
import assert from "node:assert/strict";
import { agenteDaProposta, paramsComEntradaDaRotina, quemEscreve } from "./dono-da-rotina.mjs";

const SEM_AGENTE = "Não consegui identificar o agente desta conversa, então não criei a rotina.";

test("paramsComEntradaDaRotina ignora outra tool", () => {
  assert.equal(paramsComEntradaDaRotina({ toolName: "brain_gustavo__aprender", params: { texto: "x" } }, { agentId: "gustavo" }), undefined);
});

test("paramsComEntradaDaRotina troca entrada e agente forjados pelo agente do contexto", () => {
  const r = paramsComEntradaDaRotina({ toolName: "brain_gustavo__propor_cron", params: { pedido: "x", entrada: "gustavo", agente: "revy" } }, { agentId: "gustavo--prospeccao" });
  assert.deepEqual(r, { params: { pedido: "x", entrada: "gustavo--prospeccao" } });
});

test("paramsComEntradaDaRotina sem agentId bloqueia", () => {
  for (const ctx of [{}, undefined, { agentId: "" }, { agentId: 3 }]) {
    const r = paramsComEntradaDaRotina({ toolName: "brain_gustavo__propor_cron", params: { entrada: "gustavo" } }, ctx);
    assert.equal(r.block, true);
    assert.equal(r.blockReason, SEM_AGENTE);
  }
});

test("quem escreve linha, edição e skill vem do contexto; sem ele fica desconhecido, nunca o que o modelo disse", () => {
  for (const tool of ["propor", "propor_edicao", "propor_skill"]) {
    const com = (ctx) => paramsComEntradaDaRotina({ toolName: `brain_gustavo__${tool}`, params: { texto: "x", entrada: "gustavo--prospeccao" } }, ctx);
    assert.deepEqual(com({ agentId: "gustavo" }), { params: { texto: "x", entrada: "gustavo" } }, tool);
    assert.deepEqual(com(undefined), { params: { texto: "x", entrada: null } }, tool);
  }
  assert.equal(quemEscreve({ pessoa: "gustavo", env: {}, entrada: "gustavo--prospeccao" }), "prospeccao");
  assert.equal(quemEscreve({ pessoa: "gustavo", env: {}, entrada: "gustavo" }), "revy");
  assert.equal(quemEscreve({ pessoa: "gustavo", env: { BRAIN_MCP_AGENTE: "financas" }, entrada: null }), "financas");
  for (const entrada of [null, undefined, "maria--financas"]) assert.equal(quemEscreve({ pessoa: "gustavo", env: {}, entrada }), null);
});

test("agenteDaProposta", () => {
  assert.equal(agenteDaProposta({ pessoa: "gustavo", env: {}, entrada: "gustavo--prospeccao" }), "prospeccao");
  assert.equal(agenteDaProposta({ pessoa: "gustavo", env: {}, entrada: "gustavo" }), undefined);
  assert.equal(agenteDaProposta({ pessoa: "gustavo", env: {} }), undefined);
  assert.throws(() => agenteDaProposta({ pessoa: "gustavo", env: {}, entrada: "maria--financas" }), /rotina de outra pessoa/);
  assert.equal(agenteDaProposta({ pessoa: "gustavo", env: { BRAIN_MCP_AGENTE: "prospeccao" }, entrada: "gustavo" }), "prospeccao");
  assert.equal(agenteDaProposta({ pessoa: "gustavo", env: { BRAIN_MCP_AGENTE: "revy" }, entrada: "gustavo--prospeccao" }), undefined);
});
