// Toda frase que a pessoa lê no app tem inglês: as telas, os menus, os avisos e os erros. E o português fica igual.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import "./paginas/textos.js";
import { conferirPrimeiraAbertura } from "./local/logica-local.mjs";

const aqui = dirname(fileURLToPath(import.meta.url)), { EN, idiomaDe, usar, traduzir } = globalThis.RevyTextos;
const ler = (...p) => readFileSync(join(aqui, ...p), "utf8");
const IGUAIS = new Set(["English", "Português", "Revy Agents", "Revy", "github.com/signup", "…", "0", "%", "."]);

test("o idioma do computador, para quem já usava o app: português no pt, inglês no resto", () => {
  assert.deepEqual(["pt-BR", "pt-PT", "pt", "en-US", "es-ES", "", undefined].map(idiomaDe), ["pt", "pt", "pt", "en", "en", "en", "en"]);
});

test("cada texto das telas tem inglês, e a tela carrega o dicionário antes do próprio script", () => {
  for (const nome of readdirSync(join(aqui, "paginas")).filter((f) => f.endsWith(".html"))) {
    const html = ler("paginas", nome), corpo = html.slice(html.indexOf("<body"));
    const textos = [...corpo.replace(/<script[\s\S]*?<\/script>/g, "").matchAll(/>([^<]+)</g), ...corpo.matchAll(/(?:aria-label|placeholder)="([^"]+)"/g)].map((m) => m[1].trim()).filter((x) => x && !IGUAIS.has(x));
    for (const x of textos) assert.ok(Object.hasOwn(EN, x), `${nome}: ${x}`);
    assert.match(corpo, /<script src="textos\.js"><\/script>\r?\n<script/, nome);
  }
});

test("menus, avisos e andamento têm inglês; em português a frase não muda", () => {
  const main = ler("main.mjs"), rotulos = [...main.matchAll(/(?:label|title|content|erro): (?:tx\()?"([^"]+)"/g)].map((m) => m[1]);
  const andamento = ["local/modo-local.mjs", "local/tarefa.mjs"].flatMap((f) => [...ler(f).matchAll(/texto(?:: | = (?:\w+ \? )?)"([^"]+)"/g)].map((m) => m[1]).filter(Boolean));
  assert.ok(rotulos.length > 20 && andamento.length > 5);
  for (const x of [...rotulos, ...andamento]) if (!IGUAIS.has(x)) assert.ok(Object.hasOwn(EN, x), x);
  usar("pt"); assert.equal(traduzir("Sair"), "Sair");
  usar("en"); assert.equal(traduzir("Sair"), "Quit");
});

test("frases com valor: o valor volta igual, e a causa também é traduzida", () => {
  usar("en");
  assert.equal(traduzir("Reiniciar para atualizar (1.2.3)"), "Restart to update (1.2.3)");
  assert.equal(traduzir("Não deu para entrar: o login do GitHub não terminou"), "Couldn't sign in: the GitHub sign-in didn't finish");
  assert.equal(traduzir("Não deu para entrar: ECONNRESET"), "Couldn't sign in: ECONNRESET");
  for (const frase of Object.values(conferirPrimeiraAbertura().erros)) assert.notEqual(traduzir(frase), frase, frase);
  usar("pt");
});
