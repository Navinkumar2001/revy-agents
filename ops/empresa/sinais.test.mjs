import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bancoDeTeste, semBanco } from "../testes/banco-teste.mjs";
import { propor, recusar, usarFila } from "./brain.mjs";
import { filaEmMemoria } from "./fila.mjs";
import { JANELA_REFORMULADA_MS, detectorDeReformulacao, semelhanca, sinaisNoBanco, usarSinais } from "./sinais.mjs";

test("semelhança por trigramas ignora acento e caixa; perguntas diferentes ficam longe", () => {
  assert.equal(semelhanca("Quantas horas na obra?", "quantas horas na obra"), 1);
  assert.ok(semelhanca("quantas horas a Carla fez na obra Moinhos?", "quantas horas a carla fez na moinhos") >= 0.5);
  assert.ok(semelhanca("quantas horas na obra?", "manda o relatório de despesas") < 0.3);
});

test("pergunta reformulada: parecida com a anterior da mesma pessoa em até 5 min", () => {
  const ver = detectorDeReformulacao(), t = 1_000_000;
  assert.equal(ver("ana", "quantas horas a Carla fez na obra Moinhos?", t), null);
  assert.ok(ver("ana", "quantas horas a carla fez na moinhos", t + 60_000));
  assert.equal(ver("bia", "quantas horas a carla fez na moinhos", t + 60_000), null);
  assert.equal(ver("ana", "quantas horas a carla fez na moinhos", t + 60_000 + JANELA_REFORMULADA_MS + 1), null);
});

test("recusa na fila vira sinal com o motivo", async () => {
  const r = mkdtempSync(join(tmpdir(), "sinais-"));
  writeFileSync(join(r, "MEMORY.md"), "# MEMORY.md\n");
  usarFila(r, filaEmMemoria());
  const gravados = [];
  usarSinais(r, { registrar: async (s) => gravados.push(s) });
  const p = await propor(r, { pessoa: "ana", caminho: "MEMORY.md", texto: "a obra fecha às 18h" });
  await recusar(r, p.id, { por: "gustavo", motivo: "é às 17h" });
  assert.deepEqual(gravados, [{ pessoa: "ana", tipo: "recusa_fila", detalhe: { id: p.id, tipo: "linha", caminho: "MEMORY.md", motivo: "é às 17h", por: "gustavo" } }]);
});

test("no banco: grava só tipo conhecido e lê por período", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const s = sinaisNoBanco(async () => banco);
  await s.registrar({ pessoa: "gustavo", tipo: "cortado", conversa: "c1" });
  await s.registrar({ pessoa: "gustavo", tipo: "inventado" });
  const lidos = await s.desde(Date.now() - 60_000, Date.now() + 60_000);
  assert.deepEqual(lidos.map((x) => [x.tipo, x.conversa, x.detalhe]), [["cortado", "c1", {}]]);
  assert.deepEqual(await s.desde(Date.now() + 60_000, Date.now() + 120_000), []);
});
