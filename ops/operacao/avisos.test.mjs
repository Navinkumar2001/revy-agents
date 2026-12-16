import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lerAvisos, marcarLidos, registrarAviso } from "./avisos.mjs";

const raiz = () => mkdtempSync(join(tmpdir(), "avisos-"));

test("registra, lista do mais novo ao mais antigo e conta os não lidos", () => {
  const r = raiz();
  registrarAviso(r, { tipo: "rotina", titulo: "Resumo", texto: "ok", agora: 1000 });
  registrarAviso(r, { tipo: "alerta", titulo: "Timer parado", agora: 2000 });
  assert.deepEqual(lerAvisos(r).avisos.map((a) => a.tipo), ["alerta", "rotina"]);
  assert.equal(lerAvisos(r).novos, 2);
  marcarLidos(r, 2000);
  assert.equal(lerAvisos(r).novos, 0);
  registrarAviso(r, { tipo: "lembrete", titulo: "Dentista", agora: 3000 });
  assert.equal(lerAvisos(r).novos, 1);
});

test("guarda só os 50 últimos, corta texto e recusa tipo desconhecido", () => {
  const r = raiz();
  for (let i = 0; i < 60; i++) registrarAviso(r, { tipo: "rotina", titulo: `r${i}`, agora: i + 1 });
  assert.equal(lerAvisos(r).avisos.length, 50);
  assert.equal(lerAvisos(r).avisos[0].titulo, "r59");
  assert.equal(registrarAviso(r, { tipo: "qualquer", titulo: "x" }), null);
  assert.equal(registrarAviso(r, { tipo: "rotina", titulo: "x", texto: "a".repeat(5000) }).texto.length, 600);
});

test("arquivo corrompido vale como vazio e registrar nunca lança", () => {
  const r = raiz();
  mkdirSync(join(r, "estado"));
  writeFileSync(join(r, "estado", "avisos.json"), "{truncado");
  assert.deepEqual(lerAvisos(r), { avisos: [], novos: 0 });
  assert.ok(registrarAviso(r, { tipo: "rotina", titulo: "depois" }));
  assert.equal(registrarAviso("/caminho/que/nao/existe\0", { tipo: "rotina", titulo: "x" }), null);
});

test("link do aviso: só caminho deste painel fica", () => {
  const r = raiz();
  registrarAviso(r, { tipo: "rotina", titulo: "A", agora: 1, link: "/conversa?abrir=abc" });
  for (const link of ["https://fora.test/x", "//fora.test", "/a b", "javascript:alert(1)", 7]) registrarAviso(r, { tipo: "rotina", titulo: "B", agora: 2, link });
  const { avisos } = lerAvisos(r);
  assert.deepEqual(avisos.map((a) => a.link ?? null), [null, null, null, null, null, "/conversa?abrir=abc"]);
});
