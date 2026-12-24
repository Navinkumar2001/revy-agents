// O validador que fica aberto, contra um pacote openclaw falso: só os três pedaços que ele usa (config/config.js, o
// dotenv do CLI e o finishConfigValidationForCli), com os nomes de arquivo com hash como no dist de verdade.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { carregar, pacoteDoOpenclaw } from "./validador-config.mjs";

const pastaTemp = (t, prefixo) => { const d = mkdtempSync(join(tmpdir(), prefixo)); t.after(() => rmSync(d, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 })); return d; };

// O config.js falso lê o OPENCLAW_CONFIG_PATH a cada chamada: JSON com "invalido" ou quebrado é recusado.
function pacoteFalso(raiz) {
  const pacote = join(raiz, "node_modules", "openclaw"), dist = join(pacote, "dist");
  mkdirSync(join(dist, "config"), { recursive: true });
  writeFileSync(join(pacote, "package.json"), JSON.stringify({ name: "openclaw", version: "1.0.0" }));
  writeFileSync(join(dist, "config", "config.js"), `import { existsSync, readFileSync } from "node:fs";
export async function readConfigFileSnapshotWithPluginMetadata(opcoes) {
  if (opcoes.observe !== false || opcoes.prepareValidation !== "strict") throw new Error("opções diferentes das do CLI");
  const path = process.env.OPENCLAW_CONFIG_PATH;
  if (!existsSync(path)) return { snapshot: { path, exists: false, valid: false, issues: [] }, strictIssues: [] };
  const raw = readFileSync(path, "utf8");
  let issues = [];
  try { if (JSON.parse(raw).invalido) issues = [{ path: "invalido", message: "Unrecognized key" }]; } catch (e) { issues = [{ path: "", message: "JSON5 parse failed" }]; }
  return { snapshot: { path, exists: true, valid: issues.length === 0, raw, issues }, strictIssues: [] };
}
`);
  // O pedaço com nome minificado vem antes na ordem e não tem a função pelo nome: o validador passa por ele.
  writeFileSync(join(dist, "dotenv-Aaaa.mjs"), "function t() {}\nexport { t };\n");
  writeFileSync(join(dist, "dotenv-Bbbb.mjs"), "export function loadCliDotEnv() { globalThis.dotenvDoCli = (globalThis.dotenvDoCli ?? 0) + 1; }\n");
  writeFileSync(join(dist, "config-cli-validation-Cccc.mjs"), "export async function finishConfigValidationForCli(read) { return read.snapshot; }\n");
  const bin = join(raiz, "node_modules", ".bin");
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, "openclaw"), "#!/bin/sh\n");
  return { pacote, bin: join(bin, "openclaw") };
}

function montar(t) {
  const raiz = pastaTemp(t, "validador-");
  const { pacote, bin } = pacoteFalso(raiz);
  const config = join(raiz, "openclaw.json"), arquivoEnv = join(raiz, ".env");
  writeFileSync(config, '{"ok":true}');
  writeFileSync(arquivoEnv, "A=1\n");
  const antes = process.env.OPENCLAW_CONFIG_PATH;
  process.env.OPENCLAW_CONFIG_PATH = config;
  t.after(() => { if (antes === undefined) delete process.env.OPENCLAW_CONFIG_PATH; else process.env.OPENCLAW_CONFIG_PATH = antes; });
  return { raiz, pacote, bin, config, arquivoEnv };
}

test("pacoteDoOpenclaw: acha o pacote pelo .bin do node_modules e pelo npm global do Windows; sem pacote, erro", (t) => {
  const raiz = pastaTemp(t, "pacote-");
  const { pacote, bin } = pacoteFalso(raiz);
  assert.equal(pacoteDoOpenclaw(bin), pacote);
  // npm global no Windows: o script fica ao lado de node_modules/.
  assert.equal(pacoteDoOpenclaw(join(raiz, "openclaw")), pacote);
  assert.throws(() => pacoteDoOpenclaw(join(pastaTemp(t, "vazio-"), "openclaw")), /não achei o pacote do openclaw/);
});

test("valida a config em uso a cada pedido, com o .env do CLI carregado uma vez; recusa a inválida com o motivo", async (t) => {
  const { bin, config, arquivoEnv } = montar(t);
  const antes = globalThis.dotenvDoCli ?? 0;
  const validar = await carregar({ binario: bin, arquivoEnv });
  assert.equal(globalThis.dotenvDoCli, antes + 1);
  const ok = await validar();
  assert.equal(ok.ok, true);
  assert.equal(ok.caminho, config);
  assert.equal(ok.arquivoEnv, arquivoEnv);
  assert.match(ok.config, /^[0-9a-f]{64}$/);
  writeFileSync(config, '{"invalido":true}');
  const recusa = await validar();
  assert.equal(recusa.ok, false);
  assert.match(recusa.erro, /OpenClaw config is invalid/);
  assert.match(recusa.erro, /invalido: Unrecognized key/);
  writeFileSync(config, "{");
  assert.match((await validar()).erro, /JSON5 parse failed/);
  writeFileSync(config, '{"ok":true}');
  const devolta = await validar();
  assert.equal(devolta.ok, true);
  assert.equal(devolta.config, ok.config);
  assert.equal(globalThis.dotenvDoCli, antes + 1);
});

test("config que não existe: recusa", async (t) => {
  const { bin, config, arquivoEnv } = montar(t);
  rmSync(config);
  const r = await (await carregar({ binario: bin, arquivoEnv }))();
  assert.equal(r.ok, false);
  assert.match(r.erro, /Config file not found/);
});

test("o .env ou o OpenClaw mudaram desde a subida: responde velho, sem validar", async (t) => {
  const { bin, arquivoEnv } = montar(t);
  const validar = await carregar({ binario: bin, arquivoEnv });
  writeFileSync(arquivoEnv, "A=2\n");
  assert.deepEqual(await validar(), { velho: true });
  const outro = montar(t);
  const validarOutro = await carregar({ binario: outro.bin, arquivoEnv: outro.arquivoEnv });
  writeFileSync(join(outro.pacote, "package.json"), JSON.stringify({ name: "openclaw", version: "1.0.1" }));
  assert.deepEqual(await validarOutro(), { velho: true });
});

test("OpenClaw sem o pedaço de validação do CLI: carregar falha (quem pede cai no CLI)", async (t) => {
  const { bin, pacote, arquivoEnv } = montar(t);
  rmSync(join(pacote, "dist", "config-cli-validation-Cccc.mjs"));
  await assert.rejects(carregar({ binario: bin, arquivoEnv }), /não achei finishConfigValidationForCli/);
});
