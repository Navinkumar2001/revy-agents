import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { falhaSoDaBase } from "./base.mjs";
import { rodarChecagem } from "./checagem.mjs";
import { ambienteDasFerramentas, fraseDoAviso, linhasDosTestes, naoServeAqui, tirarAtalhosDeInstalacao } from "./ferramentas.mjs";

test("versão que não serve: aviso só quando o comando é daquela linguagem", () => {
  const r = (comando, saida) => naoServeAqui({ ok: false, comando, saida });
  assert.deepEqual(r("go test ./...", "go: go.mod requires go >= 1.99 (running go 1.22)"), { lingua: "Go", ferramenta: "Go", versao: true });
  assert.deepEqual(r("uv run --no-sync python -m pytest", "error: No interpreter found for Python >=3.99"), { lingua: "Python", ferramenta: "Python", versao: true });
  assert.deepEqual(r("dotnet test x", "A compatible .NET SDK was not found."), { lingua: ".NET", ferramenta: ".NET", versao: true });
  assert.equal(r("npm test", "go: go.mod requires go >= 1.99 (running go 1.22)"), null, "a frase dentro de um teste de outra linguagem");
  assert.equal(r("go test ./...", "--- FAIL: TestX"), null);
  assert.equal(naoServeAqui({ ok: true, comando: "go test", saida: "requires go >= 1.99 (running go 1)" }), null);
});
test("falha que a base já tinha também é reconhecida em pytest, go, cargo, vitest e jest; o que nem carregou, não", () => {
  const f = (saida) => ({ ok: false, saida });
  for (const [velha, nova, quebrou] of [
    ["FAILED tests/test_a.py::test_soma[1-2] - assert 1 == 2", "FAILED tests/test_a.py::test_outra", "ERROR tests/test_b.py - ImportError: x"],
    ["--- FAIL: TestSoma (0.00s)", "--- FAIL: TestOutra (0.01s)", "FAIL\texemplo/b [build failed]"],
    ["test tests::soma ... FAILED", "test tests::outra ... FAILED", "error: could not compile `x` (lib test) due to 1 previous error"],
    [" FAIL  src/a.test.ts > soma > 1", " FAIL  src/a.test.ts > outra", " FAIL  src/b.test.ts [ src/b.test.ts ]"],
    ["  ● soma › dá dois", "  ● soma › outra", "  ● Test suite failed to run"],
  ]) {
    assert.equal(falhaSoDaBase(f(velha), f(`${velha}\n${nova}`)), true, velha);
    assert.equal(falhaSoDaBase(f(`${velha}\n${nova}`), f(velha)), false, nova);
    assert.equal(falhaSoDaBase(f(`${velha}\n${quebrou}`), f(`${velha}\n${quebrou}`)), false, quebrou);
  }
});
test("o que o dono e a PR leem", () => {
  assert.equal(fraseDoAviso({ lingua: "Go", ferramenta: "Go" }), "Não consegui rodar os testes de Go: Go não está instalado aqui.");
  assert.equal(fraseDoAviso({ lingua: null, ferramenta: "make" }), "Não consegui rodar os testes: make não está instalado aqui.");
  assert.deepEqual(linhasDosTestes({ comando: "npm test", avisos: [{ lingua: "Go", ferramenta: "Go" }] }), ["`npm test` passed", "", "The Go tests were not run: Go is not installed on this machine."]);
  assert.deepEqual(linhasDosTestes({ comando: "npm test", pulados: 7 }), ["`npm test` passed (7 skipped)"]);
  assert.deepEqual(linhasDosTestes({ nadaLigado: true, comando: null }), ["No test covers what changed; no check was run."]);
});
test("o ambiente leva os lugares das linguagens, nunca um segredo; e chega ao comando", async (t) => {
  const e = ambienteDasFerramentas({ JAVA_HOME: "/j", GH_TOKEN: "x", DATABASE_URL: "x", CARGO_REGISTRY_TOKEN: "x" });
  assert.equal(e.JAVA_HOME, "/j"); assert.equal(e.GOTOOLCHAIN, "local");
  for (const k of ["GH_TOKEN", "DATABASE_URL", "CARGO_REGISTRY_TOKEN"]) assert.ok(!(k in e), k);
  const cwd = mkdtempSync(join(tmpdir(), "ferr-")); t.after(() => rmSync(cwd, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  process.env.SEGREDO_FALSO_TOKEN = "vazou"; t.after(() => { delete process.env.SEGREDO_FALSO_TOKEN; });
  const r = await rodarChecagem({ cwd, checagem: 'node -e "console.log(process.env.UV_PYTHON_DOWNLOADS, process.env.SEGREDO_FALSO_TOKEN)"' });
  assert.match(r.saida, /never undefined/);
});
test("atalho de node_modules ou .venv numa subpasta sai; o alvo fica", (t) => {
  const base = mkdtempSync(join(tmpdir(), "ferr-")); t.after(() => rmSync(base, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  const alvo = join(base, "motor"), web = join(base, "card", "apps", "web");
  mkdirSync(alvo); writeFileSync(join(alvo, "x"), ""); mkdirSync(web, { recursive: true });
  for (const n of ["node_modules", ".venv"]) symlinkSync(alvo, join(web, n), "junction");
  assert.equal(tirarAtalhosDeInstalacao(join(base, "card")), true);
  assert.ok(!existsSync(join(web, "node_modules")) && !existsSync(join(web, ".venv")) && existsSync(join(alvo, "x")));
});
