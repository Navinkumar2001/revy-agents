import { test } from "node:test";
import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import { lerEscondido, SAIDA_CANCELADO, SAIDA_SEM_TERMINAL } from "./terminal.mjs";

const tty = () => Object.assign(new PassThrough(), { isTTY: true, setRawMode() {} });

test("sem terminal, recusa na hora", async () => {
  const entrada = Object.assign(new PassThrough(), { isTTY: false });
  await assert.rejects(lerEscondido("x: ", { entrada, saida: new PassThrough() }), /rode no seu terminal: o valor é pedido sem eco/);
  await assert.rejects(lerEscondido("x: ", { entrada, saida: new PassThrough() }), { codigo: "SEM_TERMINAL" });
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
  await assert.rejects(p, { message: "cancelado", codigo: "CANCELADO" });
});

test("a CLI sai com 2 sem terminal e 1 para erro comum", async () => {
  const { spawnSync } = await import("node:child_process");
  const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { arquivoPessoas } = await import("./caminhos.mjs");
  const { dirname } = await import("node:path");
  const r = mkdtempSync(join(tmpdir(), "term-"));
  try {
    mkdirSync(dirname(arquivoPessoas(r)), { recursive: true });
    writeFileSync(arquivoPessoas(r), JSON.stringify({ ana: { dono: true } }));
    const senha = new URL("../pessoas/senha.mjs", import.meta.url).pathname.replace(/^\/(\w:)/, "$1");
    const roda = (...args) => spawnSync(process.execPath, [senha, ...args], { input: "", encoding: "utf8", env: { ...process.env, BRAIN_WORKSPACE: r } });
    assert.equal(SAIDA_SEM_TERMINAL, 2);
    assert.equal(SAIDA_CANCELADO, 130);
    assert.equal(roda("definir", "ana").status, 2);
    assert.equal(roda("definir", "zed").status, 1);
  } finally { rmSync(r, { recursive: true, force: true }); }
});
