import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pastaDist, remendar } from "./openclaw-remendo.mjs";

const trecho = 'shouldPatchModel: (model) => model.provider === "opencode-go" && model.id === "deepseek-v4-flash",';
// O trecho do OpenClaw 2026.9.6 (dist/classify-core-*.mjs), com as tabulações do arquivo.
const trecho410 = [
  "\tif (status === 408) return toReasonClassification(\"timeout\");",
  "\tif (status === 410) {",
  "\t\tif (messageReason === \"session_expired\" || messageReason === \"billing\" || messageReason === \"auth_permanent\" || messageReason === \"auth\") return messageClassification;",
  "\t\treturn toReasonClassification(\"timeout\");",
  "\t}",
  "\tif (status === 404) {",
].join("\n");
const nada = { aplicado: 0, jaEstava: 0 };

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
  assert.deepEqual(remendar(dist)["deepseek-v4.1-flash"], { aplicado: 1, jaEstava: 0 });
  const texto = readFileSync(join(dist, "stream-abc.mjs"), "utf8");
  assert.match(texto, /model\.id === "deepseek-v4\.1-flash"/);
  assert.deepEqual(remendar(dist)["deepseek-v4.1-flash"], { aplicado: 0, jaEstava: 1 });
  assert.equal(readFileSync(join(dist, "stream-abc.mjs"), "utf8"), texto);
});

test("remendo: versão sem o trecho não muda nada", () => {
  const { dist } = instalacao();
  writeFileSync(join(dist, "stream-abc.mjs"), "mudou tudo\n");
  assert.deepEqual(remendar(dist), { "deepseek-v4.1-flash": nada, "410 definitivo": nada });
});

test("remendo: acha o dist pelo runtime do perfil", () => {
  const raiz = mkdtempSync(join(tmpdir(), "remendo-"));
  mkdirSync(join(raiz, "node_modules/openclaw/dist"), { recursive: true });
  mkdirSync(join(raiz, "node_modules/.bin"), { recursive: true });
  assert.equal(pastaDist(join(raiz, "node_modules/.bin")), join(raiz, "node_modules/.bin/../openclaw/dist"));
  assert.equal(pastaDist(join(raiz, "vazio")), null);
});

test("remendo: o 410 do provedor vira modelo fora do ar (não repete), uma vez só, e o 408 segue como estava", () => {
  const { dist } = instalacao();
  writeFileSync(join(dist, "classify-core-abc.mjs"), `${trecho410}\n`);
  assert.deepEqual(remendar(dist)["410 definitivo"], { aplicado: 1, jaEstava: 0 });
  const texto = readFileSync(join(dist, "classify-core-abc.mjs"), "utf8");
  assert.match(texto, /status === 410\) \{\n[^\n]*\n\t\treturn toReasonClassification\("model_not_found"\);/);
  assert.match(texto, /status === 408\) return toReasonClassification\("timeout"\)/);
  assert.deepEqual(remendar(dist)["410 definitivo"], { aplicado: 0, jaEstava: 1 });
  assert.equal(readFileSync(join(dist, "classify-core-abc.mjs"), "utf8"), texto);
});

test("remendo: acha o dist do npm global (nvm), pelo alvo do link do binário", (t) => {
  const raiz = mkdtempSync(join(tmpdir(), "remendo-"));
  const pacote = join(raiz, "lib/node_modules/openclaw");
  mkdirSync(join(pacote, "dist"), { recursive: true });
  writeFileSync(join(pacote, "openclaw.mjs"), "");
  mkdirSync(join(raiz, "bin"));
  try { symlinkSync(join(pacote, "openclaw.mjs"), join(raiz, "bin/openclaw")); } catch (e) { return t.skip(`sem link simbólico aqui (${e.code})`); }
  assert.equal(pastaDist(join(raiz, "bin")), join(pacote, "dist"));
});
