// O INSTALAR.md é o roteiro que um agente de código segue no computador de outra pessoa: os comandos que ele cita têm de
// existir, os códigos de saída do instalador têm de estar todos explicados, e o texto não leva nome de dono.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { raizDoMotor } from "../comum/raizes.mjs";
import { SAIDA } from "./instalar.mjs";

const arquivo = join(raizDoMotor(), "INSTALAR.md");
const texto = existsSync(arquivo) ? readFileSync(arquivo, "utf8") : "";

test("o INSTALAR.md existe na raiz do motor", () => {
  assert.ok(existsSync(arquivo), arquivo);
});

test("todo node <arquivo> do INSTALAR.md existe no motor", () => {
  const citados = [...texto.matchAll(/node (ops\/[\w./-]+\.mjs)/g)].map(([, rel]) => rel);
  assert.ok(citados.length > 0, "nenhum comando node ops/...");
  for (const rel of citados) assert.ok(existsSync(join(raizDoMotor(), rel)), rel);
});

test("o INSTALAR.md cobre senha, chave, tag estável, atualizar, desinstalar e o perfil próprio", () => {
  for (const termo of ["instalar.mjs senha", "chave opencode-go", "chave anthropic", "checkout --detach estavel", "--atualizar", "--desinstalar", "--apagar-dados", "~/.openclaw-revy", "Telegram"]) {
    assert.ok(texto.includes(termo), termo);
  }
});

test("todo código de saída do instalador está explicado", () => {
  for (const [nome, codigo] of Object.entries(SAIDA)) if (codigo >= 10) assert.match(texto, new RegExp("`" + codigo + "`"), nome);
});

test("README.md e AGENTS.md apontam para o INSTALAR.md; nenhum nome de dono no texto", () => {
  for (const arq of ["README.md", "AGENTS.md"]) assert.match(readFileSync(join(raizDoMotor(), arq), "utf8"), /INSTALAR\.md/, arq);
  assert.ok(texto.length > 0);
  assert.doesNotMatch(texto, /gustavo|vanusa/i);
});
