import { test } from "node:test";
import assert from "node:assert/strict";
import { cookiesDoLogin, entrarComBilhete } from "./sessao.mjs";

test("os cookies do login do painel viram cookies da sessão da janela, com o prazo e o HttpOnly de cada um", () => {
  const agora = 1_000_000_000_000;
  const c = cookiesDoLogin(["painel_sessao=abc; HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000", "painel_vista=xyz; SameSite=Lax; Path=/; Max-Age=2592000"], "http://127.0.0.1:8787", { agora });
  assert.deepEqual(c, [
    { url: "http://127.0.0.1:8787", name: "painel_sessao", value: "abc", path: "/", httpOnly: true, sameSite: "lax", expirationDate: agora / 1000 + 2592000 },
    { url: "http://127.0.0.1:8787", name: "painel_vista", value: "xyz", path: "/", httpOnly: false, sameSite: "lax", expirationDate: agora / 1000 + 2592000 },
  ]);
  assert.deepEqual(cookiesDoLogin([], "http://127.0.0.1:1"), []);
});

test("entrar com bilhete: insiste até o painel conhecer o bilhete, com Origin e a sessão que sai, e desiste com o motivo", async () => {
  const pedidos = [], responder = (vezesDeErro) => async (url, o) => { pedidos.push({ url, ...o }); return pedidos.length <= vezesDeErro ? new Response("", { status: 401 }) : new Response(null, { status: 303, headers: { "set-cookie": "painel_sessao=nova; Path=/; HttpOnly" } }); };
  const c = await entrarComBilhete("http://127.0.0.1:1", "b1", { cookie: "painel_sessao=velha", buscar: responder(2), pausaMs: 1 });
  assert.equal(c[0].value, "nova"); assert.equal(pedidos.length, 3);
  assert.equal(pedidos[0].url, "http://127.0.0.1:1/entrar/bilhete"); assert.equal(pedidos[0].body, "bilhete=b1"); assert.equal(pedidos[0].redirect, "manual");
  assert.equal(pedidos[0].headers.origin, "http://127.0.0.1:1"); assert.equal(pedidos[0].headers.cookie, "painel_sessao=velha");
  pedidos.length = 0; await assert.rejects(entrarComBilhete("http://127.0.0.1:1", "b1", { buscar: responder(9), vezes: 3, pausaMs: 1 }), /respondeu 401/); assert.equal(pedidos.length, 3);
});
