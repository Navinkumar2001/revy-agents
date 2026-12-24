import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { esquecerAjudantes, pastaDosAjudantes } from "./ajudantes-pasta.mjs";

function raizDeTeste(t) {
  const raiz = mkdtempSync(join(tmpdir(), "ajudantes-pasta-"));
  t.after(() => rmSync(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  return raiz;
}
const comArquivos = (dir, ...nomes) => { mkdirSync(dir, { recursive: true }); for (const n of nomes) writeFileSync(join(dir, n), ""); return dir; };

test("esquecerAjudantes: apaga só a pasta da sessão; as outras sessões ficam", (t) => {
  const raiz = raizDeTeste(t), sessao = randomUUID(), outra = randomUUID();
  comArquivos(join(pastaDosAjudantes(raiz), sessao), "t1", "t2");
  comArquivos(join(pastaDosAjudantes(raiz), outra), "t3");
  assert.equal(esquecerAjudantes(raiz, sessao), true);
  assert.equal(existsSync(join(pastaDosAjudantes(raiz), sessao)), false);
  assert.deepEqual(readdirSync(join(pastaDosAjudantes(raiz), outra)), ["t3"]);
});

test("esquecerAjudantes: sem pasta (nenhum ajudante aberto), não faz nada e não lança", (t) => {
  const raiz = raizDeTeste(t);
  assert.equal(esquecerAjudantes(raiz, randomUUID()), false);
  comArquivos(pastaDosAjudantes(raiz));
  assert.equal(esquecerAjudantes(raiz, randomUUID()), false);
});

test("esquecerAjudantes: sessão que não é UUID não apaga nada (nem a pasta de todos, nem fora dela)", (t) => {
  const raiz = raizDeTeste(t), base = pastaDosAjudantes(raiz), sessao = randomUUID();
  comArquivos(join(base, sessao), "t1");
  comArquivos(join(raiz, "estado", "outra-coisa"), "importante");
  for (const ruim of ["", ".", "..", "../outra-coisa", `${sessao}/..`, `../ajudantes-claude/${sessao}`, "abc", null, undefined, 7, { toString: () => sessao }]) {
    assert.equal(esquecerAjudantes(raiz, ruim), false, String(ruim));
  }
  assert.deepEqual(readdirSync(join(base, sessao)), ["t1"]);
  assert.deepEqual(readdirSync(join(raiz, "estado", "outra-coisa")), ["importante"]);
});

test("esquecerAjudantes: a pasta da sessão que é link para fora não é seguida nem apagada", (t) => {
  const raiz = raizDeTeste(t), base = pastaDosAjudantes(raiz), sessao = randomUUID();
  const fora = comArquivos(join(raiz, "fora"), "importante");
  mkdirSync(base, { recursive: true });
  try { symlinkSync(fora, join(base, sessao), process.platform === "win32" ? "junction" : "dir"); }
  catch (e) { return t.skip(`sem link simbólico aqui: ${e.code}`); }
  assert.equal(esquecerAjudantes(raiz, sessao), false);
  assert.deepEqual(readdirSync(fora), ["importante"]);
});

test("esquecerAjudantes: a pasta de todos que é link para fora não é seguida", (t) => {
  const raiz = raizDeTeste(t), sessao = randomUUID();
  const fora = comArquivos(join(raiz, "fora", sessao), "importante");
  mkdirSync(join(raiz, "estado"), { recursive: true });
  try { symlinkSync(join(raiz, "fora"), pastaDosAjudantes(raiz), process.platform === "win32" ? "junction" : "dir"); }
  catch (e) { return t.skip(`sem link simbólico aqui: ${e.code}`); }
  assert.equal(esquecerAjudantes(raiz, sessao), false);
  assert.deepEqual(readdirSync(fora), ["importante"]);
});

test("esquecerAjudantes: arquivo no lugar da pasta da sessão fica como está", (t) => {
  const raiz = raizDeTeste(t), sessao = randomUUID();
  comArquivos(pastaDosAjudantes(raiz), sessao);
  assert.equal(esquecerAjudantes(raiz, sessao), false);
  assert.ok(existsSync(join(pastaDosAjudantes(raiz), sessao)));
});
