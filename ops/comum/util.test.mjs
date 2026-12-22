import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { dormirParado, ehObjeto, erro, escapar, gravarAtomico, lerJson, opcao, semAcento } from "./util.mjs";

const pasta = () => mkdtempSync(join(tmpdir(), "util-"));

test("gravarAtomico grava o conteúdo e não deixa o temporário", () => {
  const a = join(pasta(), "x.json");
  gravarAtomico(a, "um");
  gravarAtomico(a, "dois");
  assert.equal(readFileSync(a, "utf8"), "dois");
  assert.deepEqual(readdirSync(dirname(a)), ["x.json"]);
});

// Painel, timer e gateway gravam o mesmo arquivo: com um temporário só, o rename de um levava o do outro (ENOENT) ou meio JSON.
test("dois processos gravando o mesmo arquivo não perdem gravação nem deixam JSON quebrado", async () => {
  const a = join(pasta(), "x.json"), UTIL = pathToFileURL(join(import.meta.dirname, "util.mjs")).href;
  gravarAtomico(a, "[]");
  const codigo = `import { gravarAtomico } from ${JSON.stringify(UTIL)}; import { readFileSync } from "node:fs";
    const [, a, n] = process.argv; let ruins = 0;
    const insistir = (f) => { for (let i = 0; ; i++) try { return f(); } catch (e) { if (i > 200 || !["EPERM", "EACCES", "EBUSY"].includes(e.code)) throw e; } };
    for (let i = 0; i < 400; i++) {
      try { insistir(() => gravarAtomico(a, JSON.stringify(Array(200 * n).fill(n)))); } catch { ruins++; }
      try { JSON.parse(insistir(() => readFileSync(a, "utf8"))); } catch { ruins++; }
    }
    console.log(ruins);`;
  const rodar = (n) => promisify(execFile)(process.execPath, ["--input-type=module", "-e", codigo, a, n]);
  const saidas = await Promise.all([rodar("1"), rodar("9")]);
  assert.deepEqual(saidas.map((s) => s.stdout.trim()), ["0", "0"]);
  assert.deepEqual(readdirSync(dirname(a)), ["x.json"]);
});

test("gravarAtomico que falha tira o temporário e deixa o arquivo como estava", () => {
  const d = pasta(), a = join(d, "x");
  mkdirSync(join(a, "dentro"), { recursive: true }); // uma pasta no lugar do arquivo: o rename falha
  assert.throws(() => gravarAtomico(a, "um"));
  assert.deepEqual(readdirSync(d), ["x"]);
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
