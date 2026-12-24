import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { definirVariavel, lerVariaveis } from "./env-arquivo.mjs";

const pasta = () => mkdtempSync(join(tmpdir(), "env-"));
const COM = "# chaves\nA=1\nTS_TOKEN_ANA=velho\nB=2\n";

test("troca só a linha certa, mantém o comentário e as outras", () => {
  const r = pasta();
  try {
    writeFileSync(join(r, ".env"), COM);
    definirVariavel(r, "TS_TOKEN_ANA", "novo");
    assert.equal(readFileSync(join(r, ".env"), "utf8"), "# chaves\nA=1\nTS_TOKEN_ANA=novo\nB=2\n");
    assert.ok(!existsSync(join(r, ".env.tmp")));
  } finally { rmSync(r, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }); }
});

test("null remove a linha; sem a linha entra no fim; sem arquivo cria", () => {
  const r = pasta();
  try {
    writeFileSync(join(r, ".env"), COM);
    definirVariavel(r, "TS_TOKEN_ANA", null);
    assert.equal(readFileSync(join(r, ".env"), "utf8"), "# chaves\nA=1\nB=2\n");
    definirVariavel(r, "NOVA", "x");
    assert.equal(readFileSync(join(r, ".env"), "utf8"), "# chaves\nA=1\nB=2\nNOVA=x\n");
    rmSync(join(r, ".env"));
    definirVariavel(r, "TS_TOKEN_ANA", null);
    assert.ok(!existsSync(join(r, ".env")));
    definirVariavel(r, "X", "1");
    assert.equal(readFileSync(join(r, ".env"), "utf8"), "X=1\n");
    if (process.platform !== "win32") assert.equal(statSync(join(r, ".env")).mode & 0o777, 0o600);
  } finally { rmSync(r, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }); }
});

test("recusa nome fora de [A-Z_][A-Z0-9_]* e valor com quebra de linha", () => {
  const r = pasta();
  try {
    for (const nome of ["ts", "1A", "A-B", "A=B", ""]) assert.throws(() => definirVariavel(r, nome, "x"), /nome de variável/, nome);
    assert.throws(() => definirVariavel(r, "A", "x\ny"), /quebra de linha/);
    assert.throws(() => definirVariavel(r, "A", "x\ry"), /quebra de linha/);
    assert.ok(!existsSync(join(r, ".env")));
  } finally { rmSync(r, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }); }
});

test("lerVariaveis lê nome=valor, tira aspas externas e ignora comentário; sem arquivo devolve {}", () => {
  const raiz = mkdtempSync(join(tmpdir(), "env-ler-"));
  assert.deepEqual(lerVariaveis(raiz), {});
  writeFileSync(join(raiz, ".env"), "# c\nA=1\nexport B=\"dois\"\nA=3\nVAZIA=\n");
  assert.deepEqual(lerVariaveis(raiz), { A: "1", B: "dois", VAZIA: "" });
});
