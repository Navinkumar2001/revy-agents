import { test } from "node:test";
import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import { lerEscondido } from "./terminal.mjs";

const tty = () => Object.assign(new PassThrough(), { isTTY: true, setRawMode() {} });

test("sem terminal, recusa na hora", async () => {
  const entrada = Object.assign(new PassThrough(), { isTTY: false });
  await assert.rejects(lerEscondido("x: ", { entrada, saida: new PassThrough() }), /rode no seu terminal: o valor é pedido sem eco/);
});

test("lê até o Enter, apaga com backspace e não ecoa nada do que foi digitado", async () => {
  const entrada = tty(), saida = new PassThrough();
  let eco = "";
  saida.on("data", (d) => { eco += d; });
  const p = lerEscondido("Chave: ", { entrada, saida });
  entrada.write("abcX\u007fd\r");
  assert.equal(await p, "abcd");
  assert.equal(eco, "Chave: \n");
});

test("Ctrl-C cancela", async () => {
  const entrada = tty();
  const p = lerEscondido("Chave: ", { entrada, saida: new PassThrough() });
  entrada.write("ab\u0003");
  await assert.rejects(p, /cancelado/);
});
