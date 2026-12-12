import assert from "node:assert/strict";
import { test } from "node:test";
import { CASOS_USUARIO } from "./casos.mjs";
import { conferir, montarCego } from "./cego.mjs";

const comTexto = (rotulo, texto) => ({ rotulo, repeticoes: 3, resultados: CASOS_USUARIO.flatMap((c) => [1, 2, 3].map((rodada) => ({ numero: c.numero, nome: c.nome, rodada, texto: `${texto} ${c.numero}`, ok: true }))) });

test("a página cega não diz qual é qual e escapa o texto da resposta", () => {
  const { html, chave } = montarCego(comTexto("base", "<b>oi</b>"), comTexto("nova", "olá"), () => 0.9);
  assert.doesNotMatch(html, /base|nova|<b>oi/);
  assert.match(html, /&lt;b&gt;oi&lt;\/b&gt;/);
  assert.equal(chave.length, 3);
});

test("o sorteio decide a ordem e a chave acompanha", () => {
  assert.equal(montarCego(comTexto("base", "x"), comTexto("nova", "y"), () => 0.1).chave[0].A, "base");
  assert.equal(montarCego(comTexto("base", "x"), comTexto("nova", "y"), () => 0.9).chave[0].A, "nova");
});

test("conferir soma o placar por rodada", () => {
  const { chave } = montarCego(comTexto("base", "x"), comTexto("nova", "y"), () => 0.1);
  const [a, b, c] = chave.map((k) => k.numero);
  assert.deepEqual(conferir(`${a}:A,${b}:B,${c}:E`, { chave }), { empate: 1, base: 1, nova: 1 });
  assert.throws(() => conferir("99:A", { chave }), /inválida/);
});
