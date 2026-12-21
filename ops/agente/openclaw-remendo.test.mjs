import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { REMENDOS, pastaDist, pastasDosPacotes, remendar } from "./openclaw-remendo.mjs";

const trecho = 'shouldPatchModel: (model) => model.provider === "opencode-go" && model.id === "deepseek-v4-flash",';
// Os trechos como estão no OpenClaw 2026.9.6 (builtin-openclaw-*.mjs, transports.mjs e o stream do completions).
const STREAMFN = "\t\t\tconst opts = {\n\t\t\t\tonFirstEventTimeout: optionsWithFirstEvent?.onFirstEventTimeout ?? callbacks.onIdleTimeout\n\t\t\t};\n";
const TRANSPORTE = "\t\t\t\tconst o = {\n\t\t\t\t\tsignal,\n\t\t\t\t\tsawStreamDONE: doneDetector.sawDone\n\t\t\t\t};\n";
const STREAM = "const routedDeltas = hasReasoningThinking ? reasoningTagTextPartitioner.push(contentDelta.text) : [contentDelta.text];\n";
// O trecho do OpenClaw 2026.9.6 (dist/classify-core-*.mjs), com as tabulações do arquivo.
const trecho410 = [
  "\tif (status === 408) return toReasonClassification(\"timeout\");",
  "\tif (status === 410) {",
  "\t\tif (messageReason === \"session_expired\" || messageReason === \"billing\" || messageReason === \"auth_permanent\" || messageReason === \"auth\") return messageClassification;",
  "\t\treturn toReasonClassification(\"timeout\");",
  "\t}",
  "\tif (status === 404) {",
].join("\n");
const zerado = () => Object.fromEntries(REMENDOS.map((r) => [r.nome, { aplicado: 0, jaEstava: 0 }]));

// `ai`: "dentro" (npm -g: openclaw/node_modules/@openclaw/ai) ou "ao lado" (runtime do perfil: node_modules/@openclaw/ai).
function instalacao({ ai = "dentro" } = {}) {
  const bin = mkdtempSync(join(tmpdir(), "remendo-"));
  const dist = join(bin, "node_modules/openclaw/dist");
  mkdirSync(dist, { recursive: true });
  writeFileSync(join(dist, "stream-abc.mjs"), `const a = 1;\n${trecho}\n`);
  writeFileSync(join(dist, "builtin-openclaw-x.mjs"), STREAMFN);
  writeFileSync(join(dist, "classify-core-abc.mjs"), `${trecho410}\n`);
  writeFileSync(join(dist, "outro.mjs"), "nada aqui\n");
  const distAi = ai === "dentro" ? join(bin, "node_modules/openclaw/node_modules/@openclaw/ai/dist") : join(bin, "node_modules/@openclaw/ai/dist");
  mkdirSync(distAi, { recursive: true });
  writeFileSync(join(distAi, "transports.mjs"), TRANSPORTE);
  writeFileSync(join(distAi, "completions-y.mjs"), STREAM);
  return { bin, dist, distAi };
}

test("remendo: aplica todos uma vez e não repete", () => {
  const { bin, dist, distAi } = instalacao();
  assert.equal(pastaDist(bin), dist);
  const um = { aplicado: 1, jaEstava: 0 }, feito = { aplicado: 0, jaEstava: 1 };
  assert.deepEqual(remendar(dist), Object.fromEntries(REMENDOS.map((r) => [r.nome, um])));
  const texto = readFileSync(join(dist, "stream-abc.mjs"), "utf8");
  assert.match(texto, /model\.id === "deepseek-v4\.1-flash"/);
  assert.match(readFileSync(join(dist, "builtin-openclaw-x.mjs"), "utf8"), /callbacks\.onIdleTimeout,\n\t+brainRunId: attempt\.runId\n/);
  assert.match(readFileSync(join(distAi, "transports.mjs"), "utf8"), /sawStreamDONE: doneDetector\.sawDone,\n\t+brainRunId: options\?\.brainRunId\n/);
  assert.deepEqual(remendar(dist), Object.fromEntries(REMENDOS.map((r) => [r.nome, feito])));
  assert.equal(readFileSync(join(dist, "stream-abc.mjs"), "utf8"), texto);
});

test("remendo: acha o @openclaw/ai dentro do openclaw (npm -g) e ao lado dele (runtime do perfil)", () => {
  for (const ai of ["dentro", "ao lado"]) {
    const { dist, distAi } = instalacao({ ai });
    assert.deepEqual(pastasDosPacotes(dist), { openclaw: dist, "@openclaw/ai": distAi }, ai);
  }
  const raiz = mkdtempSync(join(tmpdir(), "remendo-"));
  mkdirSync(join(raiz, "openclaw/dist"), { recursive: true });
  assert.deepEqual(pastasDosPacotes(join(raiz, "openclaw/dist")), { openclaw: join(raiz, "openclaw/dist"), "@openclaw/ai": null }, "sem o pacote: os remendos dele ficam de fora");
});

test("remendo: o stream remendado entrega cada pedaço cru com o runId e segue igual; sem runId ou sem ouvinte não muda nada", () => {
  const { dist, distAi } = instalacao();
  remendar(dist);
  const codigo = readFileSync(join(distAi, "completions-y.mjs"), "utf8");
  const rodar = (options, hasReasoningThinking) =>
    new Function("options", "hasReasoningThinking", "reasoningTagTextPartitioner", "contentDelta", `${codigo}return routedDeltas;`)(
      options, hasReasoningThinking, { push: (t) => [`segurado:${t}`] }, { text: "olá" });
  const chave = Symbol.for("brain.texto-cru"), antes = globalThis[chave];
  const recebidos = [];
  globalThis[chave] = new Set([(run, t) => recebidos.push([run, t]), () => { throw new Error("ouvinte quebrado"); }]);
  try {
    assert.deepEqual(rodar({ brainRunId: "r1" }, true), ["segurado:olá"]);
    assert.deepEqual(rodar({ brainRunId: "r1" }, false), ["olá"]);
    assert.deepEqual(rodar({}, true), ["segurado:olá"]);
    assert.deepEqual(recebidos, [["r1", "olá"], ["r1", "olá"]]);
    delete globalThis[chave];
    assert.deepEqual(rodar({ brainRunId: "r1" }, true), ["segurado:olá"]);
  } finally { if (antes) globalThis[chave] = antes; else delete globalThis[chave]; }
});

test("remendo: versão sem os trechos não muda nada", () => {
  const { dist, distAi } = instalacao();
  writeFileSync(join(dist, "stream-abc.mjs"), "mudou tudo\n");
  writeFileSync(join(dist, "builtin-openclaw-x.mjs"), "mudou\n");
  writeFileSync(join(dist, "classify-core-abc.mjs"), "mudou\n");
  writeFileSync(join(distAi, "transports.mjs"), "mudou\n");
  writeFileSync(join(distAi, "completions-y.mjs"), "mudou\n");
  assert.deepEqual(remendar(dist), zerado());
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
