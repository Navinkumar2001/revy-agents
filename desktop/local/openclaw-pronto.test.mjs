import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { extrairComTar, pacoteDaVersao, tarDoSistema } from "./openclaw-pronto.mjs";

test("pacoteDaVersao: acha o tgz da versão pedida pela ficha; outra versão, ficha estragada ou sem pasta dá null", () => {
  const pasta = mkdtempSync(join(tmpdir(), "oc-pronto-"));
  writeFileSync(join(pasta, "openclaw-2026.9.6.tgz"), "x");
  writeFileSync(join(pasta, "openclaw-2026.9.6.json"), JSON.stringify({ versao: "2026.9.6", entradas: 31000 }));
  assert.deepEqual(pacoteDaVersao(pasta, "2026.9.6"), { arquivo: join(pasta, "openclaw-2026.9.6.tgz"), entradas: 31000 });
  assert.equal(pacoteDaVersao(pasta, "2026.10.1"), null);
  assert.equal(pacoteDaVersao(undefined, "2026.9.6"), null);
  writeFileSync(join(pasta, "openclaw-2026.9.6.json"), "{ cortado");
  assert.equal(pacoteDaVersao(pasta, "2026.9.6"), null);
});

const SEM_TAR = !["win32", "darwin"].includes(process.platform) || !existsSync(tarDoSistema()) ? "só no Windows e no Mac, com o tar do sistema" : false;

test("extrairComTar: extrai com o tar do Windows e a fração chega a 1; arquivo estragado sai com erro", { skip: SEM_TAR }, async () => {
  const base = mkdtempSync(join(tmpdir(), "oc-tar-"));
  const origem = join(base, "origem");
  mkdirSync(join(origem, "node_modules", "openclaw"), { recursive: true });
  writeFileSync(join(origem, "node_modules", "openclaw", "package.json"), JSON.stringify({ version: "2026.9.6" }));
  const arquivo = join(base, "p.tgz");
  execFileSync(tarDoSistema(), ["-czf", arquivo, "-C", origem, "."]);
  const entradas = execFileSync(tarDoSistema(), ["-tzf", arquivo], { encoding: "utf8" }).split(/\r?\n/).filter(Boolean).length;
  const fracoes = [];
  const destino = join(base, "destino");
  mkdirSync(destino);
  const r = await extrairComTar({ entradas, aoAndar: (f) => fracoes.push(f) })(arquivo, destino);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(JSON.parse(readFileSync(join(destino, "node_modules", "openclaw", "package.json"), "utf8")).version, "2026.9.6");
  assert.equal(fracoes.length, entradas);
  assert.equal(fracoes.at(-1), 1);

  const estragado = join(base, "estragado.tgz");
  writeFileSync(estragado, readFileSync(arquivo).subarray(0, 40));
  const outro = join(base, "outro");
  mkdirSync(outro);
  const ruim = await extrairComTar({ entradas })(estragado, outro);
  assert.notEqual(ruim.status, 0);
  assert.ok(ruim.stderr.trim());
});

test("extrairComTar: tar que não existe vira status 1, sem lançar", async () => {
  const r = await extrairComTar({ tar: join(tmpdir(), "nao-existe", "tar.exe") })("a.tgz", tmpdir());
  assert.equal(r.status, 1);
  assert.match(r.stderr, /ENOENT/);
});
