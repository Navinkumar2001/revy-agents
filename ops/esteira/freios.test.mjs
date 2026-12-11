import test from "node:test";
import assert from "node:assert/strict";
import { avaliarVolta } from "./freios.mjs";

const F = { voltas: 5, semProgresso: 2, mesmaFalha: 3, processos: 2 };
const falha = (a = "x", mudou = true) => ({ ok: false, mudou, assinatura: a });

test("ok vai para pr", () => assert.equal(avaliarVolta({ volta: 1 }, { ok: true, mudou: true, assinatura: "" }, F).estado, "pr"));
test("falha com diff segue no dev e zera semProgresso", () => {
  const r = avaliarVolta({ volta: 1, semProgresso: 1, falhas: {} }, falha("a"), F);
  assert.equal(r.estado, "dev");
  assert.deepEqual(r.campos, { volta: 2, semProgresso: 0, falhas: { a: 1 } });
});
test("3 falhas iguais travam", () => {
  const r = avaliarVolta({ volta: 2, falhas: { a: 2 } }, falha("a"), F);
  assert.equal(r.estado, "travou");
  assert.match(r.motivo, /a mesma falha 3 vezes/);
});
test("2 voltas sem mudar travam", () => {
  const r = avaliarVolta({ volta: 1, semProgresso: 1, falhas: {} }, falha("b", false), F);
  assert.equal(r.estado, "travou");
  assert.match(r.motivo, /2 voltas sem mudar nada/);
});
test("volta 4 mais uma falha trava em 5 voltas", () => {
  const r = avaliarVolta({ volta: 4, semProgresso: 0, falhas: {} }, falha("n"), F);
  assert.equal(r.estado, "travou");
  assert.match(r.motivo, /5 voltas/);
});
test("mesma falha ganha de sem progresso", () => {
  const r = avaliarVolta({ volta: 2, semProgresso: 1, falhas: { a: 2 } }, falha("a", false), F);
  assert.match(r.motivo, /a mesma falha 3 vezes/);
});
test("o número do motivo vem dos freios", () => {
  const r = avaliarVolta({ volta: 6, semProgresso: 0, falhas: {} }, falha("nova"), { voltas: 7, semProgresso: 2, mesmaFalha: 3, processos: 2 });
  assert.equal(r.estado, "travou");
  assert.match(r.motivo, /7 voltas/);
});
