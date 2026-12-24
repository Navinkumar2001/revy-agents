import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afetados, mapaDosTestes } from "./afetados.mjs";
import { quantosJuntos } from "./rodar.mjs";

function montar(t, arquivos) {
  const raiz = mkdtempSync(join(tmpdir(), "afetados-"));
  t.after(() => rmSync(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  for (const [rel, texto] of Object.entries(arquivos)) { mkdirSync(dirname(join(raiz, rel)), { recursive: true }); writeFileSync(join(raiz, rel), texto); }
  return raiz;
}
const REPO = {
  "ops/a/fundo.mjs": "export const f = 1;\n",
  "ops/a/meio.mjs": 'import { f } from "./fundo.mjs";\nexport const m = f;\n',
  "ops/a/cli.mjs": 'import "./fundo.mjs";\n',
  "ops/a/solto.mjs": "export const s = 1;\n",
  "ops/a/meio.test.mjs": 'import { m } from "./meio.mjs";\n',
  "ops/a/cli.test.mjs": 'spawn("node", [join(RAIZ, "ops", "a", "cli.mjs")]);\n',
  "ops/a/varre.test.mjs": 'readdirSync("ops");\n',
  "site/publico/ajustes.html": '<script type="module" src="ajustes.js"></script><link rel="stylesheet" href="ajustes.css">',
  "site/publico/ajustes.js": 'import "./voz.js";\n', "site/publico/voz.js": "", "site/publico/ajustes.css": "",
  "site/servidor/ajustes-layout.test.mjs": 'await p.goto(base + "/ajustes?aba=voz");\n',
};
const quais = (raiz, ...m) => afetados(raiz, m, mapaDosTestes(raiz)).testes.sort();

test("módulo de baixo atinge quem importa, quem liga o programa por nome e quem varre a pasta", (t) => {
  assert.deepEqual(quais(montar(t, REPO), "ops/a/fundo.mjs"), ["ops/a/cli.test.mjs", "ops/a/meio.test.mjs", "ops/a/varre.test.mjs"]);
});
test("módulo que ninguém usa só atinge quem varre", (t) => {
  assert.deepEqual(quais(montar(t, REPO), "ops/a/solto.mjs"), ["ops/a/varre.test.mjs"]);
});
test("arquivo da tela atinge o teste que abre a página, mesmo por import de import", (t) => {
  const raiz = montar(t, REPO);
  for (const f of ["voz.js", "ajustes.css"]) assert.ok(quais(raiz, `site/publico/${f}`).includes("site/servidor/ajustes-layout.test.mjs"), f);
});
test("teste mudado roda ele mesmo", (t) => {
  assert.ok(quais(montar(t, REPO), "ops/a/meio.test.mjs").includes("ops/a/meio.test.mjs"));
});
test("dependência, migração e ajudante de teste rodam tudo", (t) => {
  const raiz = montar(t, REPO);
  for (const f of ["package-lock.json", "ops/comum/banco/migracoes/099.sql", "ops/testes/banco-teste.mjs"]) {
    const r = afetados(raiz, [f]); assert.equal(r.tudo, true, f); assert.equal(r.testes.length, 4, f);
  }
});
test("quantos juntos: respeita os núcleos e a memória livre, e nunca é zero", () => {
  const gb = 1024 ** 3;
  assert.equal(quantosJuntos(12, 20 * gb), 9); assert.equal(quantosJuntos(12, 3 * gb), 3); assert.equal(quantosJuntos(1, gb / 2), 1);
});
