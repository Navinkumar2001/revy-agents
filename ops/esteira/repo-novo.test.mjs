import test from "node:test";
import assert from "node:assert/strict";
import { nomeLimpo, nomeSugerido, opcaoDeCriar, opcaoDoPedido, pedeProjetoNovo, pedeRepoNovo, tratarRepoNovo } from "./repo-novo.mjs";

test("o pedido de projeto novo é reconhecido; o de sempre não ganha a opção", () => {
  for (const p of ["Quero um projeto novo", "cria um repositório novo", "Novo projeto: loja", "start a new project"]) assert.ok(pedeRepoNovo(p), p);
  for (const p of ["um site novo para a padaria", "faz do zero", "new website"]) assert.ok(pedeProjetoNovo(p) && !pedeRepoNovo(p), p);
  for (const p of ["Arruma o rodapé", "novo botão no site", "o projeto está lento"]) assert.ok(!pedeProjetoNovo(p), p);
});
test("o nome sugerido vem do pedido e sempre serve para o GitHub", () => {
  assert.equal(nomeSugerido("Projeto novo chamado Loja_do_Zé"), "loja_do_ze");
  assert.equal(nomeSugerido("Quero um site novo para a padaria da esquina"), "padaria-esquina");
  assert.equal(nomeSugerido("projeto novo"), "projeto-novo");
  for (const n of ["../../etc", "a..b", "-x", "x.git", "--private", "a b;rm -rf /", "é"]) assert.match(nomeLimpo(n), /^[a-z0-9](?:[a-z0-9_-]|\.(?!\.|git$))*$/, n);
});

const ciclo = (o = {}) => { const pedidos = []; return { pedidos, contaDoGitHub: async () => "acme", criarRepo: async (x) => { pedidos.push(x); return { ok: true, slug: `${x.conta}/${x.nome}` }; }, ...o }; };
const pergunta = (...labels) => ({ perguntas: [{ options: labels.map((label) => ({ label })) }] });
const tratar = (escrito, aberta, c, o = {}) => tratarRepoNovo({ escrito, aberta, eventos: [], ciclo: c, ehSim: (t) => t === "sim", ...o });

test("só a opção que estava na tela cria; a mesma frase com outro nome vira pergunta", async () => {
  const c = ciclo();
  const r = await tratar(opcaoDeCriar("acme/outra"), pergunta(opcaoDeCriar("acme/loja")), c);
  assert.match(r.pergunta.question, /acme\/outra/); assert.equal(c.pedidos.length, 0);
  assert.deepEqual(await tratar(opcaoDeCriar("acme/loja"), pergunta(opcaoDeCriar("acme/loja")), c), { slug: "acme/loja" });
  assert.deepEqual(c.pedidos, [{ nome: "loja", conta: "acme" }]);
  // "criar vizinho/x": nasce na conta do dono, e ele vê o nome antes.
  assert.match((await tratar("criar vizinho/x", pergunta("acme/motor"), c)).pergunta.question, /acme\/x /);
  assert.equal(c.pedidos.length, 1);
});
test("resposta que caiu depois de criar: não cria de novo", async () => {
  const c = ciclo(), op = opcaoDeCriar("acme/loja");
  assert.deepEqual(await tratar(op, pergunta(op), c, { eventos: [{ tipo: "repo-criado", dados: { repo: "acme/loja" } }] }), { slug: "acme/loja" });
  assert.equal(c.pedidos.length, 0);
});
test("resposta de repo existente segue o caminho de sempre; sem conta, sem opção", async () => {
  const c = ciclo();
  for (const e of ["acme/motor", "motor", "https://github.com/acme/motor", "sim", ""]) assert.equal(await tratar(e, pergunta("acme/motor"), c), null, e);
  assert.deepEqual(await opcaoDoPedido("projeto novo chamado x", ciclo({ contaDoGitHub: async () => "" })), []);
  assert.deepEqual(await opcaoDoPedido("projeto novo chamado x", c), ["Criar o repo privado acme/x"]);
});
