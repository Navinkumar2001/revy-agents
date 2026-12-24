import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { pastaPerfis } from "../comum/caminhos.mjs";
import { INSTRUCOES_VOZ, instrucoesDaVoz } from "./config.mjs";
import { idiomaDaPessoa, regraDeIdioma } from "./idioma.mjs";

function raizCom(t, { instalacao, perfil } = {}) {
  const raiz = mkdtempSync(join(tmpdir(), "idioma-"));
  t.after(() => rmSync(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  mkdirSync(join(raiz, "config"), { recursive: true });
  mkdirSync(pastaPerfis(raiz), { recursive: true });
  writeFileSync(join(raiz, "config", "cliente.json"), JSON.stringify({ nome: "Teste", ...(instalacao && { idioma: instalacao }) }));
  if (perfil) writeFileSync(join(pastaPerfis(raiz), "ana.json"), JSON.stringify({ idioma: perfil }));
  return raiz;
}

test("sem escolha, em português e sem regra nova no prompt", (t) => {
  assert.equal(regraDeIdioma(raizCom(t), "ana"), "");
});

test("o idioma da instalação vale para quem não escolheu, e a escolha da pessoa vence", (t) => {
  assert.match(regraDeIdioma(raizCom(t, { instalacao: "en" }), "ana"), /I use English/);
  assert.equal(regraDeIdioma(raizCom(t, { instalacao: "en", perfil: "pt" }), "ana"), "");
  assert.equal(idiomaDaPessoa(raizCom(t, { perfil: "en" }), "ana"), "en");
});

test("perfil com idioma desconhecido ou nome que foge da pasta: vale o da instalação", (t) => {
  assert.equal(idiomaDaPessoa(raizCom(t, { instalacao: "en", perfil: "xx" }), "ana"), "en");
  assert.equal(idiomaDaPessoa(raizCom(t, { perfil: "en" }), "../perfis/ana"), "pt");
});

test("a voz troca só o idioma da fala; as regras de segurança ficam", () => {
  assert.equal(instrucoesDaVoz("pt"), INSTRUCOES_VOZ);
  const en = instrucoesDaVoz("en");
  assert.match(en, /Speak English/);
  assert.doesNotMatch(en, /Fale sempre em português/);
  assert.ok(en.includes("Aprovação só pelo botão na tela: nunca aprove por voz."));
});
