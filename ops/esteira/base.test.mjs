import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { falhaSoDaBase, rodarNaBase, testesQueFalharam } from "./base.mjs";

test("testesQueFalharam lê TAP e spec, sem duplicata", () => {
  assert.deepEqual(testesQueFalharam("not ok 3 - salva o agente\n✖ abre a tela (12ms)"), ["salva o agente", "abre a tela"]);
  assert.deepEqual(testesQueFalharam("not ok 1 - a\nnot ok 2 - a"), ["a"]);
});

test("falhaSoDaBase", () => {
  assert.equal(falhaSoDaBase({ saida: "not ok 1 - a" }, { ok: false, saida: "not ok 1 - a\nnot ok 2 - b" }), true);
  assert.equal(falhaSoDaBase({ saida: "not ok 1 - c" }, { ok: false, saida: "not ok 1 - a" }), false);
  assert.equal(falhaSoDaBase({ saida: "x", assinatura: "tempo esgotado" }, { ok: false, saida: "tempo esgotado", assinatura: "tempo esgotado" }), true);
  assert.equal(falhaSoDaBase({ saida: "not ok 1 - a" }, null), false);
  assert.equal(falhaSoDaBase({ saida: "not ok 1 - a" }, { ok: true, saida: "" }), false);
});

test("rodarNaBase tira teste que não existe na base, remove a worktree e usa cache", async (t) => {
  const repo = mkdtempSync(join(tmpdir(), "basegit-")); t.after(() => rmSync(repo, { recursive: true, force: true }));
  const g = (...a) => execFileSync("git", a, { cwd: repo, stdio: "pipe" });
  g("init", "-q"); g("config", "user.email", "a@b.c"); g("config", "user.name", "t");
  writeFileSync(join(repo, "a.test.mjs"), "");
  g("add", "."); g("commit", "-qm", "base");
  const vistos = [];
  const rodar = async (o) => { vistos.push(o); assert.ok(existsSync(o.cwd)); return { ok: false, saida: "not ok 1 - a", assinatura: "s" }; };
  const comando = "node --test a.test.mjs novo.test.mjs";
  const r = await rodarNaBase({ repoDir: repo, ref: "HEAD", comando, preparo: "npm ci", rodar });
  assert.deepEqual(r, { ok: false, saida: "not ok 1 - a", assinatura: "s" });
  assert.equal(vistos[0].checagem, "node --test a.test.mjs");
  assert.equal(vistos[0].preparo, "npm ci");
  assert.equal(existsSync(vistos[0].cwd), false);
  await rodarNaBase({ repoDir: repo, ref: "HEAD", comando, preparo: "npm ci", rodar });
  assert.equal(vistos.length, 1, "segunda chamada vem do cache");
  assert.equal(await rodarNaBase({ repoDir: join(repo, "nada"), ref: "HEAD", comando, rodar }), null);
});
