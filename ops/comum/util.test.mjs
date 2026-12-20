import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dormirParado, ehObjeto, erro, escapar, gravarAtomico, lerJson, opcao, semAcento } from "./util.mjs";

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

test("ehObjeto: só objeto simples", () => {
  assert.equal(ehObjeto({}), true);
  assert.equal(ehObjeto({ a: 1 }), true);
  for (const v of [null, undefined, [], "x", 1, true]) assert.equal(ehObjeto(v), false, String(v));
});

test("semAcento: minúsculas e sem acento", () => {
  assert.equal(semAcento("Configurações À Vista"), "configuracoes a vista");
  assert.equal(semAcento("já"), "ja");
});

test("dormirParado espera o tempo pedido", () => {
  const t0 = Date.now();
  dormirParado(30);
  assert.ok(Date.now() - t0 >= 25);
});

test("opcao lê o valor depois de --nome; sem ele, null", () => {
  assert.equal(opcao("caso", ["node", "x.mjs", "--caso", "a"]), "a");
  assert.equal(opcao("caso", ["node", "x.mjs"]), null);
  assert.equal(opcao("caso", ["node", "x.mjs", "--caso"]), undefined);
});
