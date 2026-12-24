import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { PassThrough } from "node:stream";
import { fileURLToPath } from "node:url";
import { arquivoPessoas } from "./caminhos.mjs";
import { lerEscondido, SAIDA_CANCELADO, SAIDA_SEM_TERMINAL } from "./terminal.mjs";

const tty = () => {
  const entrada = Object.assign(new PassThrough(), { isTTY: true, chamadas: [], setRawMode(v) { this.chamadas.push(v); } });
  return entrada;
};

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
  const r = mkdtempSync(join(tmpdir(), "term-"));
  try {
    mkdirSync(dirname(arquivoPessoas(r)), { recursive: true });
    writeFileSync(arquivoPessoas(r), JSON.stringify({ ana: { dono: true } }));
    const senha = fileURLToPath(new URL("../pessoas/senha.mjs", import.meta.url));
    const roda = (...args) => spawnSync(process.execPath, [senha, ...args], { input: "", encoding: "utf8", env: { ...process.env, BRAIN_WORKSPACE: r } });
    assert.equal(SAIDA_SEM_TERMINAL, 2);
    assert.equal(SAIDA_CANCELADO, 130);
    assert.equal(roda("definir", "ana").status, 2);
    assert.equal(roda("definir", "zed").status, 1);
  } finally { rmSync(r, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }); }
});

test("devolve o terminal ao normal e solta os ouvintes depois de Enter e de Ctrl-C", async () => {
  for (const [digitado, deveResolver] of [["ab\r", true], ["ab\u0003", false]]) {
    const entrada = tty();
    const p = lerEscondido("x: ", { entrada, saida: new PassThrough() });
    entrada.write(digitado);
    if (deveResolver) await p; else await assert.rejects(p, /cancelado/);
    assert.equal(entrada.chamadas.at(-1), false);
    assert.equal(entrada.listenerCount("data"), 0);
  }
});

test("entrada que acaba ou dá erro cancela, restaura o terminal e solta os ouvintes", async () => {
  for (const encerra of [(e) => e.end(), (e) => e.destroy(), (e) => e.destroy(new Error("quebrou"))]) {
    const entrada = tty();
    const p = lerEscondido("x: ", { entrada, saida: new PassThrough() });
    encerra(entrada);
    await assert.rejects(p, { codigo: "CANCELADO" });
    assert.equal(entrada.chamadas.at(-1), false);
    for (const ev of ["data", "end", "close", "error"]) assert.equal(entrada.listenerCount(ev), 0, ev);
  }
});
