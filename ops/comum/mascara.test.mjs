import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mascarar, segredosDoEnv, segredosDoProcesso } from "./mascara.mjs";

test("valor do .env vira •••; valor curto fica", () => {
  const dir = mkdtempSync(join(tmpdir(), "mascara-"));
  const env = join(dir, ".env");
  writeFileSync(env, '# comentário\n\nPORTA=3000\nSENHA_X="valor-bem-longo-123"\nOUTRO=\'abcdefgh\'\n');
  const segredos = segredosDoEnv(env);
  assert.deepEqual(segredos.sort(), ["abcdefgh", "valor-bem-longo-123"]);
  assert.equal(mascarar("usa valor-bem-longo-123 e abcdefgh na porta 3000", segredos), "usa ••• e ••• na porta 3000");
  assert.deepEqual(segredosDoEnv(join(dir, "nao-existe.env")), []);
});

test("chave no formato que acharSegredos conhece vira •••", () => {
  const chave = "sk-" + "a1B2c3D4e5F6g7H8i9J0k1L2";
  const saida = mascarar(`antes\nANTHROPIC=${chave}\ndepois`, []);
  assert.ok(!saida.includes(chave));
  assert.ok(saida.includes("•••"));
  assert.ok(saida.includes("antes") && saida.includes("depois"));
});

test("chave privada PEM vira ••• inteira, também sem o END", () => {
  const corpo = "-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXktdjEAAAAA\nlinha2linha2linha2\n-----END OPENSSH PRIVATE KEY-----";
  const saida = mascarar(`antes\n${corpo}\ndepois`, []);
  assert.ok(!saida.includes("b3BlbnNz") && !saida.includes("linha2"));
  assert.ok(saida.includes("antes") && saida.includes("depois"));
  const solta = mascarar("x\n-----BEGIN RSA PRIVATE KEY-----\nabcdef\nghijkl", []);
  assert.ok(!solta.includes("abcdef") && solta.startsWith("x"));
});

test("segredos do ambiente do processo entram pelo nome da variável", () => {
  const amb = { MINHA_API_KEY: "valor-da-chave-1", PORTA: "12345678900", CURTO_TOKEN: "abc", NOME: "nome-longo-qualquer" };
  assert.deepEqual(segredosDoProcesso(amb), ["valor-da-chave-1"]);
});

test("comentário no fim da linha do .env não entra no valor", () => {
  const dir = mkdtempSync(join(tmpdir(), "mascara-"));
  const env = join(dir, ".env");
  writeFileSync(env, "KEY=abc12345xyz # prod\n");
  assert.deepEqual(segredosDoEnv(env), ["abc12345xyz"]);
});

test("segredo com aspas e barra também some na forma escapada de JSON", () => {
  const s = 'ab"cd\efgh1234';
  const saida = mascarar(JSON.stringify({ x: s }), [s]);
  assert.ok(!saida.includes("efgh1234"));
});
