import test from "node:test";
import assert from "node:assert/strict";
import { bancoDeTeste, semBanco } from "../testes/banco-teste.mjs";
import { lerControle, mudarControle } from "./controle.mjs";

test("o controle nasce com o envio desligado e sem pausa", { skip: semBanco }, async (t) => {
  const b = await bancoDeTeste(t, { migrado: true });
  assert.deepEqual(await lerControle(b, "vendas"), { envioLigado: false, envioLigadoEm: null, travaAte: null, pausado: false, despertador: {}, rodizio: {} });
});

test("mudarControle grava o que a função devolve", { skip: semBanco }, async (t) => {
  const b = await bancoDeTeste(t, { migrado: true });
  const novo = await mudarControle(b, "vendas", (c) => ({ ...c, pausado: true, rodizio: { abertura: 2 } }));
  assert.equal(novo.pausado, true);
  assert.deepEqual((await lerControle(b, "vendas")).rodizio, { abertura: 2 });
  assert.equal((await lerControle(b, "outro")).pausado, false);
});
