import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, statSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cifrar, decifrar } from "./cifra.mjs";

const chaveNova = () => randomBytes(32).toString("base64");

function cenario(conteudo = randomBytes(300_000)) {
  const pasta = mkdtempSync(join(tmpdir(), "cifra-"));
  const a = join(pasta, "a.tgz");
  writeFileSync(a, conteudo);
  return { pasta, a, b: join(pasta, "a.tgz.gbb"), c: join(pasta, "volta.tgz"), k: chaveNova() };
}

test("ida e volta devolve os mesmos bytes; o cifrado tem cabeçalho GBB1 e não deixa o claro à vista", async () => {
  const { a, b, c, k } = cenario();
  await cifrar(a, b, k);
  const cifrado = readFileSync(b);
  assert.equal(cifrado.subarray(0, 4).toString(), "GBB1");
  assert.equal(cifrado.length, 4 + 12 + readFileSync(a).length + 16);
  assert.ok(!cifrado.includes(readFileSync(a).subarray(0, 64)));
  await decifrar(b, c, k);
  assert.deepEqual(readFileSync(c), readFileSync(a));
  assert.equal(existsSync(c + ".parcial"), false);
});

test("arquivo vazio também faz a viagem; o IV muda a cada cifra; arquivos saem 0600", async () => {
  const { a, b, c, k, pasta } = cenario(Buffer.alloc(0));
  await cifrar(a, b, k);
  if (process.platform !== "win32") assert.equal(statSync(b).mode & 0o777, 0o600);
  await decifrar(b, c, k);
  assert.equal(readFileSync(c).length, 0);
  if (process.platform !== "win32") assert.equal(statSync(c).mode & 0o777, 0o600);
  const b2 = join(pasta, "outra.gbb");
  await cifrar(a, b2, k);
  assert.notDeepEqual(readFileSync(b).subarray(4, 16), readFileSync(b2).subarray(4, 16));
});

test("chave errada: erro claro e nada gravado, nem o parcial", async () => {
  const { a, b, c, k } = cenario();
  await cifrar(a, b, k);
  await assert.rejects(decifrar(b, c, chaveNova()), /chave errada ou arquivo corrompido/);
  assert.ok(!existsSync(c) && !existsSync(c + ".parcial"));
});

test("arquivo truncado ou adulterado: erro e nada gravado", async () => {
  const { a, b, c, k } = cenario();
  await cifrar(a, b, k);
  const tamanho = statSync(b).size;
  truncateSync(b, tamanho - 10);
  await assert.rejects(decifrar(b, c, k), /chave errada ou arquivo corrompido/);
  assert.ok(!existsSync(c) && !existsSync(c + ".parcial"));
  await cifrar(a, b, k);
  const bytes = readFileSync(b);
  bytes[bytes.length - 20] ^= 1;
  writeFileSync(b, bytes);
  await assert.rejects(decifrar(b, c, k), /chave errada ou arquivo corrompido/);
  assert.ok(!existsSync(c) && !existsSync(c + ".parcial"));
  writeFileSync(b, Buffer.alloc(5));
  await assert.rejects(decifrar(b, c, k), /arquivo cifrado incompleto/);
});

test("cabeçalho que não é GBB1 é recusado", async () => {
  const { a, b, c, k } = cenario();
  await cifrar(a, b, k);
  const bytes = readFileSync(b);
  bytes.write("XXXX", 0);
  writeFileSync(b, bytes);
  await assert.rejects(decifrar(b, c, k), /não é um backup cifrado do brain/);
  assert.ok(!existsSync(c) && !existsSync(c + ".parcial"));
});

test("chave que não tem 32 bytes é recusada sem mostrar o valor", async () => {
  const { a, b, c } = cenario();
  const curta = Buffer.alloc(16, 7).toString("base64");
  for (const ruim of [curta, "", undefined, "não-é-base64-de-32-bytes"]) {
    await assert.rejects(cifrar(a, b, ruim), (e) => /BACKUP_CHAVE inválida/.test(e.message) && !e.message.includes(curta) && !e.message.includes("não-é"));
    await assert.rejects(decifrar(b, c, ruim), /BACKUP_CHAVE inválida/);
  }
  assert.ok(!existsSync(b));
});

test("erro de disco não vira \"chave errada\": mantém o código", async () => {
  const { a, b, k, pasta } = cenario();
  await cifrar(a, b, k);
  await assert.rejects(decifrar(b, join(pasta, "nao-ha", "volta.tgz"), k), (e) => e.code === "ENOENT" && /falha de leitura ou escrita: ENOENT/.test(e.message) && !/chave errada/.test(e.message));
  await assert.rejects(decifrar(join(pasta, "sumiu.gbb"), join(pasta, "x"), k), (e) => e.code === "ENOENT" && !/chave errada/.test(e.message));
});
