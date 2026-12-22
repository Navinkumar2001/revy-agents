import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mascarar, segredosDoEnv, segredosDoProcesso } from "./mascara.mjs";

test("valor do .env vira •••; valor curto fica", () => {
  const dir = mkdtempSync(join(tmpdir(), "mascara-"));
  const env = join(dir, ".env");
  writeFileSync(env, '# comentário\n\nPORTA=3000\nSENHA_X="valor-bem-longo-123"\nOUTRO_TOKEN=\'abcdefgh\'\n');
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

test(".env: só chave com cara de segredo (ou _URL) vira segredo; o resto fica visível", () => {
  const dir = mkdtempSync(join(tmpdir(), "mascara-"));
  const env = join(dir, ".env");
  writeFileSync(env, "BRAIN_ENTREGA=telegram\nPAINEL_DOMINIO=painel.exemplo.com.br\nBACKUP_DESTINO=/srv/backup/x\nGITHUB_TOKEN=ghp_abcdefghijk123\nBACKUP_S3_SEGREDO=abcdefgh12345678\nBRAIN_DB_URL=postgres://u:senhaSecreta1@h/db\n");
  const segredos = segredosDoEnv(env);
  assert.deepEqual(segredos.sort(), ["abcdefgh12345678", "ghp_abcdefghijk123", "postgres://u:senhaSecreta1@h/db"]);
  const saida = mascarar("telegram painel.exemplo.com.br /srv/backup/x ghp_abcdefghijk123 abcdefgh12345678", segredos);
  assert.equal(saida, "telegram painel.exemplo.com.br /srv/backup/x ••• •••");
});

test("GIT_AUTHOR_NAME do processo não é segredo", () => {
  assert.deepEqual(segredosDoProcesso({ GIT_AUTHOR_NAME: "gustavocardoso12", GIT_COMMITTER_EMAIL: "gustavocardoso@x.com" }), []);
});

test("_URL que é só o endereço de um site não é segredo; com senha, caminho ou query, é", () => {
  const amb = {
    GITHUB_SERVER_URL: "https://github.com", PAINEL_URL: "http://127.0.0.1:8789/", BRAIN_DB_URL: "postgres://u:senhaSecreta1@h/db",
    SLACK_WEBHOOK_URL: "https://hooks.slack.com/services/T1/B2/abc", ICAL_URL: "https://x.com/?token=abc123", COM_USUARIO_URL: "https://u:p@x.com",
  };
  assert.deepEqual(segredosDoProcesso(amb).sort(), ["https://hooks.slack.com/services/T1/B2/abc", "https://u:p@x.com", "https://x.com/?token=abc123", "postgres://u:senhaSecreta1@h/db"]);
  assert.equal(mascarar("https://github.com/acme/app/pull/7", segredosDoProcesso(amb)), "https://github.com/acme/app/pull/7");
  const dir = mkdtempSync(join(tmpdir(), "mascara-"));
  writeFileSync(join(dir, ".env"), "GITHUB_SERVER_URL=https://github.com\nAPI_KEY=https://github.com\n");
  assert.deepEqual(segredosDoEnv(join(dir, ".env")), ["https://github.com"]); // pelo nome API_KEY, não pela URL
});
