// Em que agente a rotina proposta pela conversa vai rodar: vem do contexto do gateway, nunca do que o modelo escreve.
import { test } from "node:test";
import assert from "node:assert/strict";
import { agenteDaProposta, paramsComEntradaDaRotina } from "./dono-da-rotina.mjs";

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

test("agenteDaProposta", () => {
  assert.equal(agenteDaProposta({ pessoa: "gustavo", env: {}, entrada: "gustavo--prospeccao" }), "prospeccao");
  assert.equal(agenteDaProposta({ pessoa: "gustavo", env: {}, entrada: "gustavo" }), undefined);
  assert.equal(agenteDaProposta({ pessoa: "gustavo", env: {} }), undefined);
  assert.throws(() => agenteDaProposta({ pessoa: "gustavo", env: {}, entrada: "maria--financas" }), /rotina de outra pessoa/);
  assert.equal(agenteDaProposta({ pessoa: "gustavo", env: { BRAIN_MCP_AGENTE: "prospeccao" }, entrada: "gustavo" }), "prospeccao");
  assert.equal(agenteDaProposta({ pessoa: "gustavo", env: { BRAIN_MCP_AGENTE: "revy" }, entrada: "gustavo--prospeccao" }), undefined);
});
