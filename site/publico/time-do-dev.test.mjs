import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { PAPEIS } from "../../ops/esteira/conversa-do-chat.mjs";
import { PERSONAGENS } from "./personagens.mjs";
import { COLUNAS_DO_TIME, TIME, classeDoPapel, rostoDoPapel } from "./time-do-dev.mjs";

const css = readFileSync(new URL("./time-do-dev.css", import.meta.url), "utf8");

test("todo papel do servidor tem o mesmo nome, um personagem do projeto e uma cor nos dois temas", () => {
  assert.deepEqual(Object.fromEntries(Object.entries(TIME).map(([id, p]) => [id, p.nome])), { ...PAPEIS });
  for (const [id, p] of Object.entries(TIME)) {
    assert.ok(PERSONAGENS.includes(p.personagem), p.personagem);
    assert.ok(existsSync(new URL(`./personagens/${p.personagem}-rosto.png`, import.meta.url)));
    assert.ok(COLUNAS_DO_TIME.includes(p.coluna));
    assert.equal(css.match(new RegExp(`--td-${p.coluna}:`, "g"))?.length, 2, `${id}: escuro e claro`);
    assert.match(css, new RegExp(`\\.${classeDoPapel(id)}\\b[^{]*\\{[^}]*--td:\\s*var\\(--td-${p.coluna}\\)`));
  }
});

test("papel desconhecido não quebra a tela", () => {
  for (const id of ["toString", "novo", null, undefined]) assert.equal(classeDoPapel(id) + rostoDoPapel(id), "");
});
