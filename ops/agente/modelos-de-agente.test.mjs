import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, copyFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lerModelos, modeloPorId } from "./modelos-de-agente.mjs";
import { validarAgente } from "./agentes.mjs";

test("lerModelos devolve Secretária e Lembretes, e cada um passa em validarAgente", () => {
  const m = lerModelos();
  assert.deepEqual(m.map((x) => x.id).sort(), ["lembretes", "secretaria"]);
  for (const x of m) assert.doesNotThrow(() => validarAgente({ nome: x.nome, personagem: x.personagem, faz: x.faz, instrucoes: x.instrucoes, contas: x.contas }));
  const s = modeloPorId("secretaria");
  assert.deepEqual(s.contas, ["gmail", "googlecalendar"]);
  assert.deepEqual(s.rotina, { quando: "seg-sex 08:00", pedido: "Resumo da manhã" });
  assert.equal(modeloPorId("lembretes").rotina, undefined);
  assert.deepEqual(modeloPorId("lembretes").contas, []);
});

test("o texto dos modelos não cita o dono", () => {
  assert.doesNotMatch(JSON.stringify(lerModelos()), /gustavo|Acme|@/i);
});

test("JSON inválido ou modelo que não passa em validarAgente é ignorado com aviso", (t) => {
  const pasta = mkdtempSync(join(tmpdir(), "modelos-"));
  const origem = new URL("./modelos-de-agente/", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
  copyFileSync(join(origem, "lembretes.json"), join(pasta, "lembretes.json"));
  writeFileSync(join(pasta, "quebrado.json"), "{");
  writeFileSync(join(pasta, "ruim.json"), JSON.stringify({ id: "ruim", nome: "", personagem: "ideias", faz: "", instrucoes: "", contas: [] }));
  const avisos = []; t.mock.method(console, "warn", (a) => avisos.push(a));
  assert.deepEqual(lerModelos(pasta).map((x) => x.id), ["lembretes"]);
  assert.equal(avisos.length, 2);
  assert.ok(readdirSync(pasta).length === 3);
});
