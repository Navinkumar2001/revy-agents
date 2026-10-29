import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { erro, escapar, gravarAtomico, lerJson } from "./util.mjs";

const pasta = () => mkdtempSync(join(tmpdir(), "util-"));

test("gravarAtomico grava o conteúdo e não deixa o temporário", () => {
  const a = join(pasta(), "x.json");
  gravarAtomico(a, "um");
  gravarAtomico(a, "dois");
  assert.equal(readFileSync(a, "utf8"), "dois");
  assert.equal(existsSync(a + ".tmp"), false);
});

test("lerJson lê o arquivo e devolve o padrão se faltar ou estiver quebrado", () => {
  const d = pasta(), ok = join(d, "ok.json"), ruim = join(d, "ruim.json");
  writeFileSync(ok, '{"a":1}');
  writeFileSync(ruim, "{nao");
  assert.deepEqual(lerJson(ok), { a: 1 });
  assert.equal(lerJson(join(d, "falta.json")), null);
  assert.deepEqual(lerJson(ruim, {}), {});
  assert.equal(lerJson(ruim, 7), 7);
});

test("erro leva o status", () => {
  const e = erro(404, "sumiu");
  assert.ok(e instanceof Error);
  assert.equal(e.status, 404);
  assert.equal(e.message, "sumiu");
});

test("escapar neutraliza os metacaracteres de regex", () => {
  const texto = "a.b*c(d)[e]";
  assert.ok(new RegExp(`^${escapar(texto)}$`).test(texto));
  assert.equal(new RegExp(escapar("a.c")).test("abc"), false);
});
