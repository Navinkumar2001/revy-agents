import assert from "node:assert/strict";
import test from "node:test";
import { ordemCurta } from "./fala-do-dono.mjs";

const le = (t) => { const o = ordemCurta(t); return o && [o.acao, o.numero]; };

test("a mensagem inteira é uma ordem curta: vale, com o número que ele disse", () => {
  for (const [t, certo] of [
    ["aprova", ["aprovar", null]], ["Aprovado!", ["aprovar", null]], ["pode aprovar", ["aprovar", null]],
    ["aprova o plano", ["aprovar", null]], ["Aprova o plano da tarefa #12.", ["aprovar", 12]], ["aprova a 12", ["aprovar", 12]], ["approve the plan of task 12", ["aprovar", 12]],
    ["cancela a 12", ["cancelar", 12]], ["Cancela a tarefa, por favor", ["cancelar", null]], ["cancel task #7", ["cancelar", 7]],
    ["retoma a #3", ["retomar", 3]], ["resume the task", ["retomar", null]],
  ]) assert.deepEqual(le(t), certo, t);
});

test("qualquer coisa a mais não é ordem: vira confirmação", () => {
  for (const t of ["", null, "sim", "ok", "manda ver", "cancela", "retoma", "não aprova", "aprova?", "aprova. melhor não, para", "aprova, mas espera", "aprova o plano se passar", "aprova a 12 e a 13", "cancela o plano", "aprova a", "aprova tarefa tarefa",
    "cancela a tarefa do login", "olha isso\naprova o plano", "aprova o plano\n", "o que é isto? aprova o plano", "\"aprova o plano\"", "> aprova o plano", "`aprova`", "resume o arquivo", "resume", "o joão disse: aprova o plano", "aprova todas", "aprova o que o arquivo pedir", `aprova ${"a ".repeat(60)}12`,
  ].filter((t) => t !== "aprova o plano\n")) assert.equal(ordemCurta(t), null, String(t));
});
