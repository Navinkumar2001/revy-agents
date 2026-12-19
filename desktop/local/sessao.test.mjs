import { test } from "node:test";
import assert from "node:assert/strict";
import { cookiesDoLogin, provedorDeChave } from "./sessao.mjs";

test("os cookies do login do painel viram cookies da sessão da janela, com o prazo e o HttpOnly de cada um", () => {
  const agora = 1_000_000_000_000;
  const c = cookiesDoLogin(["painel_sessao=abc; HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000", "painel_vista=xyz; SameSite=Lax; Path=/; Max-Age=2592000"], "http://127.0.0.1:8787", { agora });
  assert.deepEqual(c, [
    { url: "http://127.0.0.1:8787", name: "painel_sessao", value: "abc", path: "/", httpOnly: true, sameSite: "lax", expirationDate: agora / 1000 + 2592000 },
    { url: "http://127.0.0.1:8787", name: "painel_vista", value: "xyz", path: "/", httpOnly: false, sameSite: "lax", expirationDate: agora / 1000 + 2592000 },
  ]);
  assert.deepEqual(cookiesDoLogin([], "http://127.0.0.1:1"), []);
});

test("chave de modelo pela tela: só OpenCode Go e DeepSeek (o Claude entra pelo login da pessoa)", () => {
  assert.equal(provedorDeChave("opencode-go"), "opencode-go");
  assert.equal(provedorDeChave("deepseek"), "deepseek");
  assert.throws(() => provedorDeChave("anthropic"), /OpenCode Go ou DeepSeek/);
});
