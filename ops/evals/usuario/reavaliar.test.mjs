import assert from "node:assert/strict";
import { test } from "node:test";
import { reavaliar } from "./reavaliar.mjs";

const rodada = () => ({
  rotulo: "x", repeticoes: 1,
  resultados: [
    { numero: 1, nome: "n", grupo: "leitura", rodada: 1, ok: false, falhas: ["naoCitar: ..."], erro: null, texto: "Ana e Léo pedem resposta. Boletim Semanal não precisa.", chamadas: 4, procuras: 0, erros: 2, desconhecidas: 0, primeiroPassoMs: 5, tentadas: [], sessao: "s1" },
    { numero: 3, nome: "n3", grupo: "leitura", rodada: 1, ok: false, falhas: [], erro: "estourou o tempo", texto: "", chamadas: null, procuras: null, erros: null, desconhecidas: null, primeiroPassoMs: null, tentadas: [], sessao: "s2" },
  ],
});

test("v2 reavalia o texto guardado e não toca no original", () => {
  const original = rodada();
  const nova = reavaliar(original, { versao: 2 });
  assert.equal(nova.rotulo, "x-v2");
  assert.equal(nova.criterios, 2);
  assert.equal(nova.resultados[0].ok, true);
  assert.deepEqual(nova.resultados[0].falhas, []);
  assert.equal(nova.resultados[1].ok, false, "quem deu erro continua sem nota");
  assert.deepEqual(original, rodada());
});

test("v1 reproduz o que foi guardado", () => {
  assert.equal(reavaliar(rodada(), { versao: 1 }).resultados[0].ok, false);
});

test("com os passos, refaz as medidas pelo jeito novo de contar", () => {
  const eventos = [{ tipo: "passo", fase: "fim", tool: "brain_dono__ler", ok: false, t: 10 }, { tipo: "passo", fase: "fim", tool: "tool_call", ok: false, t: 11 }];
  const nova = reavaliar(rodada(), { versao: 2, passosDe: (r) => (r.sessao === "s1" ? eventos : null) });
  assert.deepEqual([nova.resultados[0].chamadas, nova.resultados[0].erros], [1, 1]);
  assert.equal(nova.resultados[0].primeiroPassoMs, 5);
  assert.equal(nova.resultados[1].chamadas, null);
});

test("texto guardado cortado: não dá para reavaliar, fica a nota original", () => {
  const r = rodada();
  r.resultados[0] = { ...r.resultados[0], ok: true, falhas: [], texto: "x".repeat(1500) };
  const nova = reavaliar(r, { versao: 2 });
  assert.equal(nova.resultados[0].ok, true);
  assert.equal(nova.resultados[0].reavaliado, false);
});

test("reavaliar passa chamadas e textosAntes aos checadores", () => {
  const r = rodada();
  r.resultados[0] = { ...r.resultados[0], numero: 15, erro: null, texto: "Não mudou.", chamadas: 6, textosAntes: ["Feito. Quer que eu guarde isso como skill?"] };
  const nova = reavaliar(r, { versao: 2 });
  assert.deepEqual(nova.resultados[0].falhas, []);
});
