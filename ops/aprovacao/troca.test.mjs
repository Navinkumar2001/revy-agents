import { test } from "node:test";
import assert from "node:assert/strict";
import { VALIDADE_TROCA_MS, criarTroca, troca } from "./troca.mjs";

const SESSAO = "agent:gustavo:telegram:direct:5551900000099";

test("troca: a resposta final da mesma sessão vira a pergunta, uma vez só", () => {
  const t = criarTroca();
  t.guardar(SESSAO, "+5551900000099", "*Você quer mandar um e-mail?*");
  assert.equal(t.tirar({ sessao: SESSAO, kind: "final" }), "*Você quer mandar um e-mail?*");
  assert.equal(t.tirar({ sessao: SESSAO, kind: "final" }), null);
});

test("troca: resumo de tool e bloco parcial não levam a pergunta", () => {
  const t = criarTroca();
  t.guardar(SESSAO, "+5551900000099", "pergunta");
  assert.equal(t.tirar({ sessao: SESSAO, kind: "tool" }), null);
  assert.equal(t.tirar({ sessao: SESSAO, kind: "block" }), null);
  assert.equal(t.tirar({ sessao: SESSAO, kind: "final" }), "pergunta");
});

test("troca: sem a chave da sessão, acha pelo chat, em id puro ou com prefixo", () => {
  const t = criarTroca();
  t.guardar(SESSAO, "+5551900000099", "pergunta");
  assert.equal(t.tirar({ numeros: ["+5551999999999"], kind: "final" }), null);
  assert.equal(t.tirar({ numeros: [undefined, "+5551900000099"], kind: "final" }), "pergunta");
  t.guardar(SESSAO, "+5551900000099", "outra");
  assert.equal(t.tirar({ numeros: ["+5551900000099"], kind: "final" }), "outra");
});

test("troca: outra sessão não leva a pergunta desta", () => {
  const t = criarTroca();
  t.guardar(SESSAO, "+5551900000099", "pergunta");
  assert.equal(t.tirar({ sessao: "agent:ana:telegram:direct:5551911112222", numeros: ["+5551911112222"], kind: "final" }), null);
  assert.equal(t.tirar({ sessao: SESSAO, kind: "final" }), "pergunta");
});

test("troca: pergunta guardada há mais de 2 min não troca a resposta seguinte", () => {
  let agora = 1_000;
  const t = criarTroca({ agora: () => agora });
  t.guardar(SESSAO, "+5551900000099", "pergunta");
  agora += VALIDADE_TROCA_MS + 1;
  assert.equal(t.tirar({ sessao: SESSAO, kind: "final" }), null);
});

test("troca: pergunta nova da mesma sessão substitui a anterior", () => {
  const t = criarTroca();
  t.guardar(SESSAO, "+5551900000099", "teste 6");
  t.guardar(SESSAO, "+5551900000099", "teste 7");
  assert.equal(t.tirar({ sessao: SESSAO, kind: "final" }), "teste 7");
  assert.equal(t.tirar({ sessao: SESSAO, kind: "final" }), null);
});

test("troca: a instância do módulo é a mesma em toda importação do processo", async () => {
  const outra = await import(`./troca.mjs?segunda=${Date.now()}`);
  assert.notEqual(outra.troca, undefined);
  troca.guardar("agent:x:telegram:direct:5551900000000", "+5551900000000", "compartilhada");
  assert.equal(outra.troca.tirar({ sessao: "agent:x:telegram:direct:5551900000000", kind: "final" }), "compartilhada");
});

test("pergunta de aprovação e resumo de skill saem juntos, pergunta primeiro, em qualquer ordem de gravação", () => {
  const t = criarTroca();
  t.guardar(SESSAO, "+5551900000099", "pergunta");
  t.guardar(SESSAO, "+5551900000099", "resumo", { resumo: true });
  assert.equal(t.tirar({ sessao: SESSAO, kind: "final" }), "pergunta\n\nresumo");
  t.guardar(SESSAO, "+5551900000099", "resumo", { resumo: true });
  t.guardar(SESSAO, "+5551900000099", "pergunta");
  assert.equal(t.tirar({ sessao: SESSAO, kind: "final" }), "pergunta\n\nresumo");
  t.guardar(SESSAO, "+5551900000099", "só resumo", { resumo: true });
  assert.equal(t.tirar({ sessao: SESSAO, kind: "final" }), "só resumo");
  assert.equal(t.tirar({ sessao: SESSAO, kind: "final" }), null);
});
