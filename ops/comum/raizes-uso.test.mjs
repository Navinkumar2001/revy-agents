// Guarda estática da regra das duas raízes (ops/comum/raizes.mjs): lê ou grava dado → raizDoWorkspace();
// acha código (ops/, site/) → raizDoMotor(). Cada achado sai como arquivo:linha, para a falha já dizer onde mexer.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { raizDoMotor } from "./raizes.mjs";

const MOTOR = raizDoMotor();
const IGNORAR = new Set(["node_modules", ".git"]);

function arquivos(pasta) {
  const lista = [];
  for (const e of readdirSync(pasta, { withFileTypes: true })) {
    if (IGNORAR.has(e.name)) continue;
    const caminho = join(pasta, e.name);
    if (e.isDirectory()) lista.push(...arquivos(caminho));
    else if (/\.(mjs|js)$/.test(e.name) && !/\.test\.mjs$/.test(e.name) && e.name !== "raizes.mjs") lista.push(caminho);
  }
  return lista;
}

// Tira comentários (/* */ e // no começo da linha ou depois de espaço; "https://" e "Skills/*/x" ficam) mantendo as
// linhas, para o número da linha continuar certo.
function semComentarios(texto) {
  return texto
    .replace(/(^|\s)\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ""))
    .split("\n")
    .map((linha) => linha.replace(/(^|\s)\/\/.*$/, "$1"))
    .join("\n");
}

const TODOS = ["ops", "site"].flatMap((p) => arquivos(join(MOTOR, p)));

export function achadosForaDe(fora, regex) {
  const achados = [];
  for (const arquivo of TODOS) {
    const rel = relative(MOTOR, arquivo).split(sep).join("/");
    if (fora.includes(rel)) continue;
    semComentarios(readFileSync(arquivo, "utf8")).split("\n").forEach((linha, i) => {
      if (regex.test(linha)) achados.push(`${rel}:${i + 1}`);
    });
  }
  return achados;
}
const achados = (regex) => achadosForaDe([], regex);

test("ninguém sobe pastas para achar a raiz", () => {
  assert.deepEqual(achados(/["']\.\.["']\s*,\s*["']\.\.["']|["']\.\.\/\.\.["']|process\.argv\[1\][^\n]{0,40}\.\./), []);
});

test("nenhum caminho de código montado a partir da raiz de dados", () => {
  assert.deepEqual(achados(/\b(raiz|RAIZ)\b[^;\n]{0,40}["'`](ops|site)[\/"'`]/), []);
});

test("nenhum dado gravado dentro de ops/", () => {
  // A triagem da fase 2 só cita o caminho dos resultados; não grava nada.
  assert.deepEqual(achadosForaDe(["ops/operacao/triagem.mjs"], /["'`]ops\/evals\/(casos-aprendizado|resultados)/), []);
});

test("nenhum spawn com script relativo ao cwd", () => {
  assert.deepEqual(achadosForaDe(["ops/operacao/deploy.mjs"], /(spawn|spawnSync|execFile|fork)\([^)]*["'`](ops|site)\//), []);
});
