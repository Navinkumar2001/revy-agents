import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pastaDist, remendar } from "./openclaw-remendo.mjs";

const trecho = 'shouldPatchModel: (model) => model.provider === "opencode-go" && model.id === "deepseek-v4-flash",';

function instalacao() {
  const bin = mkdtempSync(join(tmpdir(), "remendo-"));
  const dist = join(bin, "node_modules/openclaw/dist");
  mkdirSync(dist, { recursive: true });
  writeFileSync(join(dist, "stream-abc.mjs"), `const a = 1;\n${trecho}\n`);
  writeFileSync(join(dist, "outro.mjs"), "nada aqui\n");
  return { bin, dist };
}

test("remendo: inclui o deepseek-v4.1-flash e não repete", () => {
  const { bin, dist } = instalacao();
  assert.equal(pastaDist(bin), dist);
  assert.deepEqual(remendar(dist), { aplicado: 1, jaEstava: 0 });
  const texto = readFileSync(join(dist, "stream-abc.mjs"), "utf8");
  assert.match(texto, /model\.id === "deepseek-v4\.1-flash"/);
  assert.deepEqual(remendar(dist), { aplicado: 0, jaEstava: 1 });
  assert.equal(readFileSync(join(dist, "stream-abc.mjs"), "utf8"), texto);
});

test("remendo: versão sem o trecho não muda nada", () => {
  const { dist } = instalacao();
  writeFileSync(join(dist, "stream-abc.mjs"), "mudou tudo\n");
  assert.deepEqual(remendar(dist), { aplicado: 0, jaEstava: 0 });
});

test("remendo: acha o dist pelo runtime do perfil", () => {
  const raiz = mkdtempSync(join(tmpdir(), "remendo-"));
  mkdirSync(join(raiz, "node_modules/openclaw/dist"), { recursive: true });
  mkdirSync(join(raiz, "node_modules/.bin"), { recursive: true });
  assert.equal(pastaDist(join(raiz, "node_modules/.bin")), join(raiz, "node_modules/.bin/../openclaw/dist"));
  assert.equal(pastaDist(join(raiz, "vazio")), null);
});
