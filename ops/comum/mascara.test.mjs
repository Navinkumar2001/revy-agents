import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mascarar, segredosDoEnv } from "./mascara.mjs";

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
