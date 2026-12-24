import test, { after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { filaMultipessoa } from "./fila-multipessoa.mjs";

const temporarias = [];
after(() => { for (const r of temporarias) rmSync(r, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }); });

function raiz({ cliente, clienteTexto, pessoas, pessoasTexto } = {}) {
  const r = mkdtempSync(join(tmpdir(), "fila-multipessoa-"));
  temporarias.push(r);
  mkdirSync(join(r, "config"), { recursive: true });
  if (clienteTexto !== undefined) writeFileSync(join(r, "config", "cliente.json"), clienteTexto);
  else if (cliente !== undefined) writeFileSync(join(r, "config", "cliente.json"), JSON.stringify(cliente));
  if (pessoasTexto !== undefined) writeFileSync(join(r, "config", "pessoas.json"), pessoasTexto);
  else if (pessoas !== undefined) writeFileSync(join(r, "config", "pessoas.json"), JSON.stringify(pessoas));
  return r;
}

test("desligado: falso mesmo com várias pessoas", () => {
  const r = raiz({ cliente: { modulos: { pessoas: true } }, pessoas: { gustavo: { dono: true }, ana: {} } });
  assert.equal(filaMultipessoa(r), false);
});

test("ligado com uma pessoa só: falso", () => {
  assert.equal(filaMultipessoa(raiz({ cliente: { modulos: { fila: true } }, pessoas: { gustavo: { dono: true } } })), false);
});

test("ligado com duas pessoas, qualquer papel: verdadeiro", () => {
  assert.equal(filaMultipessoa(raiz({ cliente: { modulos: { fila: true } }, pessoas: { gustavo: { dono: true }, ana: {} } })), true);
});

test("registro ilegível ou ausente, ou cliente.json inválido: falso, sem lançar", () => {
  assert.equal(filaMultipessoa(raiz({ cliente: { modulos: { fila: true } }, pessoasTexto: "{nao" })), false);
  assert.equal(filaMultipessoa(raiz({ cliente: { modulos: { fila: true } } })), false);
  assert.equal(filaMultipessoa(raiz({ clienteTexto: "{nao", pessoas: { a: {}, b: {} } })), false);
});

test("lê a cada chamada: mudar o cliente.json muda a resposta sem recarregar o módulo", () => {
  const r = raiz({ cliente: { modulos: { fila: true } }, pessoas: { gustavo: { dono: true }, ana: {} } });
  assert.equal(filaMultipessoa(r), true);
  writeFileSync(join(r, "config", "cliente.json"), JSON.stringify({ modulos: {} }));
  assert.equal(filaMultipessoa(r), false);
});
