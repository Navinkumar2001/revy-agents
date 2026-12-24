import { test } from "node:test";
import assert from "node:assert/strict";
import { repoUnico } from "./repo-unico.mjs";

const STORE = { nome: "store", repos: ["ana/shop-web"] };
const unico = (pedido, o = {}) => repoUnico({ pedido, recentes: ["ana/shop-web"], projetos: [STORE], ...o });

test("um repo só em todo lugar: começa nele, com ou sem o nome no pedido", () => {
  for (const pedido of ["Button to remove an item from the cart", "In the store project, add a remove button", "Botão de tirar item no projeto store.", "Arruma o carrinho do shop-web", "The store repo needs a remove button"]) assert.equal(unico(pedido), "ana/shop-web", pedido);
  assert.equal(repoUnico({ pedido: "Fix the cart", recentes: ["Ana/Shop-Web"], usados: ["ana/shop-web"], projetos: [] }), "ana/shop-web");
});

test("mais de um repo possível: pergunta", () => {
  assert.equal(unico("Fix the cart", { recentes: ["ana/shop-web", "ana/blog"] }), null);
  assert.equal(unico("Fix the cart", { usados: ["ana/blog"] }), null);
  assert.equal(unico("Fix the store", { projetos: [STORE, { nome: "blog", repos: ["ana/blog"] }] }), null);
  assert.equal(unico("Fix the cart", { projetos: [], recentes: [] }), null);
});

test("sem a lista do GitHub, só vale o que o pedido cita pelo nome", () => {
  assert.equal(unico("Fix the cart", { recentes: [] }), null);
  assert.equal(unico("Fix the cart in the store project", { recentes: [] }), "ana/shop-web");
});

test("o pedido fala de outro lugar ou de coisa nova: pergunta", () => {
  for (const pedido of ["Fix the login in bob/api", "Fix the login in the billing project", "Arruma o login no projeto cobranca", "Fix the blog header", "New project called bakery", "Um site novo para a padaria",
    "See https://github.com/bob/api and copy it", "Fix https://gitlab.com/ana/api", "Fix the billing repo"]) assert.equal(unico(pedido, { projetos: [STORE, { nome: "blog", repos: [] }], candidatos: /github\.com/.test(pedido) ? ["bob/api"] : [] }), null, pedido);
});

test("o pedido que o chat monta (título, marcas e a fala citada) também acha o repo único", async () => {
  const { MARCA_DA_FALA, MARCA_DO_TITULO } = await import("../../site/servidor/tarefas-do-chat.mjs");
  for (const detalhe of ["", "Each line of the cart gets a button."]) assert.equal(unico(`Add a remove button in the store project\n\n${MARCA_DO_TITULO(detalhe)}\n${detalhe}\n\n${MARCA_DA_FALA(false)}\n> In the store project, add a button to remove an item from the cart`), "ana/shop-web");
});
