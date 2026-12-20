// A proposta de card do Dev na conversa solta pelo Telegram: o bloco na fala, a pergunta fixa, o "sim" e a validade.
import { test } from "node:test";
import assert from "node:assert/strict";
import { REGRA_DA_PROPOSTA, VALIDADE_PROPOSTA_MS, ehConfirmacao, lerPropostaDeCard, pedidoValido, propostaViva, textoComProposta } from "./proposta-de-card.mjs";

const bloco = (json) => "```card\n" + json + "\n```";

test("lerPropostaDeCard: o bloco sai do texto e o pedido vem dele; sem bloco, o texto fica como veio", () => {
  assert.deepEqual(lerPropostaDeCard(`Dá para fazer, sim.\n\n${bloco('{"pedido": "Arrumar o login do acme/app"}')}`), { texto: "Dá para fazer, sim.", pedido: "Arrumar o login do acme/app" });
  assert.deepEqual(lerPropostaDeCard("Bom dia! Tudo certo por aqui."), { texto: "Bom dia! Tudo certo por aqui.", pedido: null });
  assert.deepEqual(lerPropostaDeCard(`Opa.\n${bloco("{quebrado")}`), { texto: "Opa.", pedido: null }, "malformado some e não vale");
  assert.deepEqual(lerPropostaDeCard(bloco('{"pedido": "  "}')), { texto: "", pedido: null });
  assert.deepEqual(lerPropostaDeCard(bloco(JSON.stringify({ pedido: "x".repeat(5000) }))).pedido, null, "pedido grande demais");
  assert.equal(lerPropostaDeCard(`a\n${bloco('{"pedido": "um"}')}\nb\n${bloco('{"pedido": "dois"}')}`).pedido, "dois", "vale o último");
  assert.deepEqual(lerPropostaDeCard(null), { texto: "", pedido: null });
});

test("textoComProposta: a fala e a pergunta fixa com o pedido, cortado em 300", () => {
  assert.equal(textoComProposta("Dá para fazer.", "Arrumar o login"), 'Dá para fazer.\n\nPosso abrir um card com este pedido:\n"Arrumar o login"\n\nResponda "sim" para abrir.');
  assert.equal(textoComProposta("", "x"), 'Posso abrir um card com este pedido:\n"x"\n\nResponda "sim" para abrir.');
  assert.match(textoComProposta("", "y".repeat(400)), /"y{299}…"/);
});

test("ehConfirmacao: só a resposta inteira que confirma; o resto não", () => {
  for (const sim of ["sim", "Sim!", "pode", "Pode abrir.", "abre", "abre o card", "ok", "s", "Sim, pode"]) assert.equal(ehConfirmacao(sim), true, sim);
  for (const nao of ["não", "sim mas espera", "simples", "pode esperar", "abre depois", "", null]) assert.equal(ehConfirmacao(nao), false, String(nao));
});

test("propostaViva: vale por 30 min e só com pedido", () => {
  const agora = 10_000_000;
  assert.equal(propostaViva({ pedido: "a", em: agora - VALIDADE_PROPOSTA_MS + 1 }, agora), true);
  assert.equal(propostaViva({ pedido: "a", em: agora - VALIDADE_PROPOSTA_MS }, agora), false, "expirou");
  assert.equal(propostaViva({ pedido: "", em: agora }, agora), false);
  assert.equal(propostaViva(undefined, agora), false);
  assert.equal(pedidoValido({ pedido: " a " }), "a");
});

test("a regra do prompt pede o bloco e proíbe perguntar ou mexer no repo por conta própria", () => {
  assert.match(REGRA_DA_PROPOSTA, /```card\n\{"pedido": "\.\.\."\}\n```/);
  assert.match(REGRA_DA_PROPOSTA, /só se o dono disser sim/);
  assert.match(REGRA_DA_PROPOSTA, /não mexe no repo/);
});
