import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { binarioExiste, comandosDoCard, detectarComandos } from "./comandos.mjs";

const pasta = (arquivos) => {
  const p = mkdtempSync(join(tmpdir(), "cmd-"));
  for (const [n, c] of Object.entries(arquivos)) writeFileSync(join(p, n), c);
  return p;
};
const PKG = JSON.stringify({ scripts: { test: "node --test" } });
const sim = () => true;

test("npm com lockfile: npm test e npm ci", () => {
  const r = detectarComandos(pasta({ "package.json": PKG, "package-lock.json": "{}" }), { tem: sim });
  assert.deepEqual(r, { checagem: "npm test", preparo: "npm ci", origem: "package.json" });
});

test("pnpm: usa o lockfile; sem o binário volta erro", () => {
  const p = pasta({ "package.json": PKG, "pnpm-lock.yaml": "" });
  assert.deepEqual(detectarComandos(p, { tem: sim }), { checagem: "pnpm test", preparo: "pnpm install --frozen-lockfile", origem: "package.json" });
  assert.deepEqual(detectarComandos(p, { tem: (b) => b !== "pnpm" }), { erro: "O repo usa pnpm, que a VPS não tem." });
});

test("yarn sem o binário volta erro; com ele, install frozen", () => {
  const p = pasta({ "package.json": PKG, "yarn.lock": "" });
  assert.equal(detectarComandos(p, { tem: sim }).preparo, "yarn install --frozen-lockfile");
  assert.match(detectarComandos(p, { tem: () => false }).erro, /yarn/);
});

test("sem lockfile: npm install só com dependências", () => {
  const com = JSON.stringify({ scripts: { test: "x" }, devDependencies: { a: "1" } });
  assert.equal(detectarComandos(pasta({ "package.json": com }), { tem: sim }).preparo, "npm install");
  assert.equal(detectarComandos(pasta({ "package.json": PKG }), { tem: sim }).preparo, "");
});

test("teste padrão do npm init e pasta vazia dão semTestes", () => {
  const padrao = JSON.stringify({ scripts: { test: 'echo "Error: no test specified" && exit 1' } });
  assert.deepEqual(detectarComandos(pasta({ "package.json": padrao }), { tem: sim }), { semTestes: true });
  assert.deepEqual(detectarComandos(pasta({}), { tem: sim }), { semTestes: true });
});

test("Makefile com alvo test; package.json quebrado cai nele", () => {
  const mk = "test:\n\tgo test ./...\n";
  assert.deepEqual(detectarComandos(pasta({ Makefile: mk }), { tem: sim }), { checagem: "make test", preparo: "", origem: "Makefile" });
  assert.equal(detectarComandos(pasta({ "package.json": "{quebrado", Makefile: mk }), { tem: sim }).checagem, "make test");
});

test("comandosDoCard: projeto vence; brain dá null; sem worktree dá null", () => {
  const raiz = mkdtempSync(join(tmpdir(), "raiz-"));
  mkdirSync(join(raiz, "Projects", "loja"), { recursive: true });
  writeFileSync(join(raiz, "Projects", "loja", "INSTRUCOES.md"), "Checagem: `make check`\nPreparo: `make deps`\n");
  const detectar = () => ({ checagem: "npm test", preparo: "", origem: "package.json" });
  const base = { raiz, worktree: "/x", detectar, brain: "o/brain" };
  assert.deepEqual(comandosDoCard({ ...base, card: { repo: "o/loja", projeto: "loja" } }), { checagem: "make check", preparo: "make deps", origem: "projeto" });
  assert.equal(comandosDoCard({ ...base, card: { repo: "o/brain", projeto: "loja" } }), null);
  assert.equal(comandosDoCard({ ...base, card: { repo: "o/x", projeto: null }, worktree: undefined }), null);
  assert.equal(comandosDoCard({ ...base, card: { repo: "o/x", projeto: null } }).checagem, "npm test");
});

test("binarioExiste pergunta uma vez por binário e guarda a resposta enquanto o processo vive", () => {
  const chamadas = [];
  const rodar = (nome) => { chamadas.push(nome); return { status: nome === "cmd-cache-tem" ? 0 : 1 }; };
  assert.equal(binarioExiste("cmd-cache-tem", { rodar }), true);
  assert.equal(binarioExiste("cmd-cache-tem", { rodar }), true);
  assert.equal(binarioExiste("cmd-cache-falta", { rodar }), false);
  assert.equal(binarioExiste("cmd-cache-falta", { rodar }), false);
  assert.deepEqual(chamadas, ["cmd-cache-tem", "cmd-cache-falta"]);
});
