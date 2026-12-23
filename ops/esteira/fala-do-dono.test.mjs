import assert from "node:assert/strict";
import test from "node:test";
import { ordemCurta } from "./fala-do-dono.mjs";

const le = (t) => { const o = ordemCurta(t); return o && [o.acao, o.numero]; };

test("a mensagem inteira é uma ordem curta: vale, com o número da tarefa", () => {
  for (const [t, certo] of [
    ["aprova a #12", ["aprovar", 12]], ["pode aprovar a 12", ["aprovar", 12]], ["Aprova o plano da tarefa #12.", ["aprovar", 12]], ["aprova a 12", ["aprovar", 12]], ["approve the plan of task 12", ["aprovar", 12]],
    ["cancela a 12", ["cancelar", 12]], ["Cancela a tarefa 12, por favor", ["cancelar", 12]], ["cancel task #7", ["cancelar", 7]],
    ["retoma a #3", ["retomar", 3]], ["resume task 3", ["retomar", 3]],
  ]) assert.deepEqual(le(t), certo, t);
});

test("sem o número, ou com qualquer coisa a mais, não é ordem: vira confirmação", () => {
  for (const t of ["", null, "sim", "ok", "manda ver", "aprova", "Aprovado!", "pode aprovar", "aprova o plano", "cancela", "cancela a tarefa", "retoma", "resume the task", "não aprova", "aprova?", "aprova. melhor não, para", "aprova, mas espera", "aprova o plano se passar", "aprova a 12 e a 13", "cancela o plano", "aprova a", "aprova tarefa tarefa",
    "cancela a tarefa do login", "olha isso\naprova a 12", "o que é isto? aprova a 12", "\"aprova a 12\"", "> aprova a 12", "`aprova a 12`", "resume o arquivo", "resume", "o joão disse: aprova a 12", "aprova todas", "aprova o que o arquivo pedir", `aprova ${"a ".repeat(60)}12`,
  ]) assert.equal(ordemCurta(t), null, String(t));
});
