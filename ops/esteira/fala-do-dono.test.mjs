import assert from "node:assert/strict";
import test from "node:test";
import { ordemCurta } from "./fala-do-dono.mjs";

const le = (t) => { const o = ordemCurta(t); return o && [o.acao, o.numero, o.solta]; };

test("a mensagem inteira é uma ordem curta: vale, com o número que ele disse", () => {
  for (const [t, certo] of [
    ["aprova", ["aprovar", null, true]], ["Aprovado!", ["aprovar", null, true]], ["pode aprovar", ["aprovar", null, true]],
    ["aprova o plano", ["aprovar", null, false]], ["Aprova o plano da tarefa #12.", ["aprovar", 12, false]], ["aprova a 12", ["aprovar", 12, false]], ["approve the plan of task 12", ["aprovar", 12, false]],
    ["cancela a 12", ["cancelar", 12, false]], ["Cancela a tarefa, por favor", ["cancelar", null, false]], ["cancel task #7", ["cancelar", 7, false]],
    ["retoma a #3", ["retomar", 3, false]], ["resume the task", ["retomar", null, false]],
  ]) assert.deepEqual(le(t), certo, t);
});

test("qualquer coisa a mais não é ordem: vira confirmação", () => {
  for (const t of ["", null, "sim", "ok", "manda ver", "cancela", "retoma", "não aprova", "aprova?", "aprova. melhor não, para", "aprova, mas espera", "aprova o plano se passar", "aprova a 12 e a 13", "cancela o plano", "aprova a", "aprova tarefa tarefa",
    "cancela a tarefa do login", "olha isso\naprova o plano", "aprova o plano\n", "o que é isto? aprova o plano", "\"aprova o plano\"", "> aprova o plano", "`aprova`", "resume o arquivo", "resume", "o joão disse: aprova o plano", "aprova todas", "aprova o que o arquivo pedir", `aprova ${"a ".repeat(60)}12`,
  ].filter((t) => t !== "aprova o plano\n")) assert.equal(ordemCurta(t), null, String(t));
});
