import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { quandoForOPainel } from "./painel-unico.mjs";
import { semBanco } from "../testes/banco-teste.mjs";

const env = { BRAIN_DB_URL: "postgres://x" };
const calado = () => {};
// Um banco falso: a trava é do primeiro cliente que pede e solta no end().
function bancoFalso() {
  const b = { dono: null, fora: false, clientes: [] };
  b.cliente = () => {
    const c = Object.assign(new EventEmitter(), {
      connect: async () => { if (b.fora) throw new Error("ECONNREFUSED"); },
      query: async () => { if (!b.dono) b.dono = c; return { rows: [{ minha: b.dono === c }] }; },
      end: async () => { if (b.dono === c) b.dono = null; },
    });
    b.clientes.push(c);
    return c;
  };
  return b;
}
const ate = async (cond) => { for (let i = 0; i < 200 && !cond(); i++) await new Promise((ok) => setTimeout(ok, 5)); assert.ok(cond()); };

test("sem banco configurado o fundo começa na hora", () => {
  let n = 0;
  quandoForOPainel(() => n++, { env: {} });
  assert.equal(n, 1);
});

test("a segunda cópia do painel no mesmo banco não começa o fundo; quando a primeira sai, a outra assume", async () => {
  const b = bancoFalso(), comecou = [];
  const soltarA = quandoForOPainel(() => comecou.push("a"), { env, cliente: b.cliente, intervalo: 5, avisar: calado });
  await ate(() => comecou.length === 1);
  const avisos = [];
  const soltarB = quandoForOPainel(() => comecou.push("b"), { env, cliente: b.cliente, intervalo: 5, avisar: (m) => avisos.push(m) });
  await new Promise((ok) => setTimeout(ok, 40));
  assert.deepEqual(comecou, ["a"]);
  assert.equal(avisos.length, 1, "avisa uma vez só");
  soltarA();
  await ate(() => comecou.length === 2);
  assert.deepEqual(comecou, ["a", "b"]);
  soltarB();
});

test("banco fora na subida: espera e começa quando ele volta", async () => {
  const b = bancoFalso(); b.fora = true;
  let n = 0;
  const soltar = quandoForOPainel(() => n++, { env, cliente: b.cliente, intervalo: 5, avisar: calado });
  await new Promise((ok) => setTimeout(ok, 30));
  assert.equal(n, 0);
  b.fora = false;
  await ate(() => n === 1);
  soltar();
});

test("conexão que cai depois: pega a trava de novo e não começa o fundo duas vezes", async () => {
  const b = bancoFalso();
  let n = 0;
  const soltar = quandoForOPainel(() => n++, { env, cliente: b.cliente, intervalo: 5, avisar: calado });
  await ate(() => n === 1);
  b.clientes[0].emit("error", new Error("terminating connection"));
  await ate(() => b.dono && b.dono !== b.clientes[0]);
  assert.equal(n, 1);
  soltar();
});

test("no Postgres de verdade: a trava é uma só por banco e volta quando o dono solta", { skip: semBanco }, async () => {
  const real = { BRAIN_DB_URL: process.env.BRAIN_DB_URL_TESTE, BRAIN_DB_ESQUEMA: `t_painel_${process.pid}` }, comecou = [];
  const soltarA = quandoForOPainel(() => comecou.push("a"), { env: real, intervalo: 30, avisar: calado });
  await ate(() => comecou.length === 1);
  const soltarB = quandoForOPainel(() => comecou.push("b"), { env: real, intervalo: 30, avisar: calado });
  await new Promise((ok) => setTimeout(ok, 150));
  assert.deepEqual(comecou, ["a"]);
  soltarA();
  await ate(() => comecou.length === 2);
  soltarB();
});
