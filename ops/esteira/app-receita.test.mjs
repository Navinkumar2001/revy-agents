import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chaveDoRepo, detectarReceita, guardarPedido, guardarReceita, lerReceitaDoCard, pastaDoApp, pedidoDoRepo, pedirReceita, receitaDoRepo, validarReceita } from "./app-receita.mjs";

const pasta = (t) => { const p = mkdtempSync(join(tmpdir(), "receita-")); t.after(() => rmSync(p, { recursive: true, force: true })); return p; };
const BOA = { preparo: "./preparar.sh", comando: "./rodar.sh --porta {porta}", caminho: "/entrar?a=1", acesso: [{ usuario: "helena", senha: "exemplo-2026" }] };
const doCard = (raiz, numero, dados) => { const p = join(raiz, "estado/esteira", String(numero)); mkdirSync(p, { recursive: true }); writeFileSync(join(p, "app.json"), typeof dados === "string" ? dados : JSON.stringify(dados)); };

test("receita boa passa inteira; o que falta ganha o padrão", () => {
  assert.deepEqual(validarReceita(BOA), BOA);
  assert.deepEqual(validarReceita({ comando: " npm start " }), { preparo: "", comando: "npm start", caminho: "/", acesso: [] });
  assert.deepEqual(validarReceita({ abre: false }), { abre: false });
  assert.deepEqual(validarReceita({ comando: "x", acesso: [{ usuario: "ana" }] }).acesso, [{ usuario: "ana", senha: "" }]);
});

test("receita torta não vale", () => {
  const ruins = [
    null, [], "x", {}, { comando: "" }, { comando: "   " }, { comando: 3 }, { comando: "a\nb" }, { comando: "a\u0000b" }, { comando: "a\u202eb" }, { comando: "a\u200bb" }, { comando: "x".repeat(2001) },
    { ...BOA, preparo: "a\nb" }, { ...BOA, preparo: 1 }, { ...BOA, caminho: "entrar" }, { ...BOA, caminho: "//site.com" }, { ...BOA, caminho: "/\\site.com" }, { ...BOA, caminho: "https://site.com/" }, { ...BOA, caminho: "/a b" }, { ...BOA, caminho: "/a\nb" },
    { ...BOA, acesso: {} }, { ...BOA, acesso: [{}] }, { ...BOA, acesso: [{ usuario: "", senha: "x" }] }, { ...BOA, acesso: [{ usuario: "a\nb", senha: "x" }] }, { ...BOA, acesso: [{ usuario: "a", senha: 1 }] }, { ...BOA, acesso: [{ usuario: "a", senha: "x", papel: "y" }] },
    { ...BOA, acesso: Array(6).fill({ usuario: "a", senha: "b" }) }, { ...BOA, outro: 1 }, { abre: false, comando: "x" }, { abre: "não" },
  ];
  for (const r of ruins) assert.equal(validarReceita(r), null, JSON.stringify(r));
});

test("o app.json do card: arquivo que falta, torto ou grande demais não derruba nada", (t) => {
  const raiz = pasta(t);
  assert.equal(lerReceitaDoCard(raiz, 1), null);
  doCard(raiz, 1, "{ torto"); assert.equal(lerReceitaDoCard(raiz, 1), null);
  doCard(raiz, 1, JSON.stringify(BOA) + " ".repeat(20_000)); assert.equal(lerReceitaDoCard(raiz, 1), null);
  doCard(raiz, 1, `\uFEFF${JSON.stringify(BOA)}`); assert.deepEqual(lerReceitaDoCard(raiz, 1), BOA);
  mkdirSync(join(raiz, "estado/esteira/2/app.json"), { recursive: true }); assert.equal(lerReceitaDoCard(raiz, 2), null);
});

test("os casos simples: package.json com dev ou start, e o index.html solto", (t) => {
  const p = pasta(t), pkg = (x) => writeFileSync(join(p, "package.json"), JSON.stringify(x));
  assert.equal(detectarReceita(p), null);
  writeFileSync(join(p, "index.html"), "oi"); assert.deepEqual([detectarReceita(p).estatico, detectarReceita(p).comando], [true, ""]);
  pkg({ name: "x" }); assert.equal(detectarReceita(p), null, "o index.html de um projeto com build não é a página");
  pkg({ scripts: { start: "node server.js", test: "x" } }); assert.deepEqual([detectarReceita(p).preparo, detectarReceita(p).comando], ["", "npm run start"]);
  pkg({ scripts: { dev: "vite", start: "x" }, devDependencies: { vite: "1" } });
  assert.deepEqual([detectarReceita(p).preparo, detectarReceita(p).comando], ["npm install --no-package-lock", "npm run dev -- --port {porta} --strictPort --host 127.0.0.1"]);
  writeFileSync(join(p, "pnpm-lock.yaml"), ""); assert.deepEqual([detectarReceita(p).preparo, detectarReceita(p).comando], ["pnpm install --frozen-lockfile", "pnpm run dev --port {porta} --strictPort --host 127.0.0.1"]);
  pkg({ scripts: { dev: "cross-env A=1 next dev" } }); assert.match(detectarReceita(p).comando, /dev -p \{porta\} -H 127\.0\.0\.1$/);
  pkg({ scripts: { dev: "concurrently \"vite\" \"node api\"" } }); assert.equal(detectarReceita(p).comando, "pnpm run dev");
});

test("a receita fica por repo, fora da pasta do card", (t) => {
  const raiz = pasta(t), card = (numero, repo = "Acme/Loja") => ({ numero, repo });
  assert.equal(chaveDoRepo("Acme/Loja"), "acme__loja"); assert.equal(chaveDoRepo("../x"), null); assert.equal(pastaDoApp(raiz, "a/../b"), null);
  assert.equal(guardarReceita({ raiz, card: card(1) }), null);
  doCard(raiz, 2, { abre: false }); assert.equal(guardarReceita({ raiz, card: card(2) }).abre, false);
  assert.deepEqual(receitaDoRepo(raiz, "acme/loja"), { abre: false, numero: 2 });
  doCard(raiz, 3, BOA); guardarReceita({ raiz, card: card(3) });
  rmSync(join(raiz, "estado/esteira"), { recursive: true });
  assert.deepEqual(receitaDoRepo(raiz, "acme/loja"), { ...BOA, numero: 3 });
  // Um card que não abre no navegador, ou que não deixou receita, não apaga a que já serve.
  doCard(raiz, 4, { abre: false }); assert.equal(guardarReceita({ raiz, card: card(4) }).numero, 3);
  assert.equal(guardarReceita({ raiz, card: card(5) }).numero, 3);
  doCard(raiz, 6, { comando: "make up" }); assert.equal(guardarReceita({ raiz, card: card(6) }).comando, "make up");
  writeFileSync(join(pastaDoApp(raiz, "acme/loja"), "receita.json"), "{"); assert.equal(receitaDoRepo(raiz, "acme/loja"), null);
});

test("sem receita do QA, vale a detectada, e a do QA toma o lugar dela", (t) => {
  const raiz = pasta(t), codigo = pasta(t), card = (numero) => ({ numero, repo: "acme/site" });
  writeFileSync(join(codigo, "index.html"), "oi");
  assert.equal(guardarReceita({ raiz, card: card(1), codigo }).estatico, true); assert.equal(receitaDoRepo(raiz, "acme/site").estatico, true);
  writeFileSync(join(codigo, "package.json"), JSON.stringify({ scripts: { start: "node ." } }));
  assert.equal(guardarReceita({ raiz, card: card(2), codigo }).comando, "npm run start");
  assert.deepEqual([receitaDoRepo(raiz, "acme/site").detectada, receitaDoRepo(raiz, "acme/site").numero], [true, 2]);
  doCard(raiz, 3, BOA); assert.equal(guardarReceita({ raiz, card: card(3), codigo }).detectada, undefined);
  assert.equal(guardarReceita({ raiz, card: card(4), codigo }).numero, 3);
});

test("o que o QA lê traz o caminho do arquivo e um exemplo que passa na validação", () => {
  const texto = pedirReceita("/estado/esteira/7"), exemplo = JSON.parse(texto.split("\n")[1]);
  assert.ok(texto.includes("app.json")); assert.ok(validarReceita(exemplo));
  assert.match(texto, /escutando só em 127\.0\.0\.1/); assert.match(texto, /0\.0\.0\.0 o painel fecha/); assert.match(texto, /nunca com localhost:\{porta\}/);
});

test("o pedido ao Desenvolvedor fica por repo até ele abrir de novo", (t) => {
  const raiz = mkdtempSync(join(tmpdir(), "receita-")); t.after(() => rmSync(raiz, { recursive: true, force: true }));
  assert.equal(pedidoDoRepo(raiz, "acme/loja"), null); guardarPedido(raiz, "acme/loja", { tipo: "arrumar", numero: 7 });
  assert.deepEqual(pedidoDoRepo(raiz, "Acme/Loja"), { tipo: "arrumar", numero: 7 }); assert.equal(pedidoDoRepo(raiz, "acme/blog"), null); assert.equal(pedidoDoRepo(raiz, null), null);
  guardarPedido(raiz, "acme/loja", null); assert.equal(pedidoDoRepo(raiz, "acme/loja"), null); guardarPedido(raiz, "acme/loja", null); guardarPedido(raiz, "../x", { tipo: "arrumar", numero: 1 });
});
