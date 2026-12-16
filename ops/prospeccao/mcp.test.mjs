// Token por execução do MCP da prospecção: vale só enquanto a execução está `rodando`, e só o hash fica no banco.
import test from "node:test";
import assert from "node:assert/strict";
import { URL_TESTE, bancoDeTeste, semBanco } from "../testes/banco-teste.mjs";
import { configMcp, conferirToken, novoToken } from "./mcp.mjs";
import { abrirExecucao, fecharExecucao } from "./rodadas.mjs";

const comBanco = { skip: semBanco };

test("o token vale só enquanto a execução roda, e o banco guarda só o hash", comBanco, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const { id, token } = await abrirExecucao(banco, { agente: "vendas", pessoa: "ana" });
  assert.equal((await conferirToken(banco, id, token)).agente, "vendas");
  const { rows: [r] } = await banco.consultar("select estado, token_hash from prospeccao_rodadas where id = $1", [id]);
  assert.equal(r.estado, "rodando");
  assert.ok(r.token_hash && !r.token_hash.includes(token));

  assert.equal(await conferirToken(banco, id, novoToken()), null, "token de outra execução");
  assert.equal(await conferirToken(banco, id, ""), null);
  assert.equal(await conferirToken(banco, "1 or 1=1", token), null);

  await fecharExecucao(banco, id, "pronta");
  assert.equal(await conferirToken(banco, id, token), null, "depois do fim o token morre");
  const outra = await abrirExecucao(banco, { agente: "vendas" });
  await fecharExecucao(banco, outra.id, "interrompida");
  assert.equal(await conferirToken(banco, outra.id, outra.token), null);
});

test("um pedido por vez por agente: o segundo dá 409; outro agente e o fim do primeiro liberam", comBanco, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const a = await abrirExecucao(banco, { agente: "vendas" });
  await assert.rejects(abrirExecucao(banco, { agente: "vendas" }), (e) => e.status === 409 && e.message === "Espere a resposta anterior.");
  await abrirExecucao(banco, { agente: "outras" });
  await fecharExecucao(banco, a.id);
  await abrirExecucao(banco, { agente: "vendas" });
});

test("configMcp: o token vai só dentro do arquivo de config, nunca no argv", () => {
  const cfg = configMcp({ execucao: 7, token: "SEGREDO-123", porta: 4321, perfil: "dono", raiz: "/w", motor: "/m", node: "node" });
  assert.deepEqual(Object.keys(cfg), ["prospeccao_agente"]);
  const s = cfg.prospeccao_agente;
  assert.ok(!JSON.stringify(s.args).includes("SEGREDO-123"));
  assert.equal(s.env.PROSPECCAO_TOKEN, "SEGREDO-123");
  assert.equal(s.env.PROSPECCAO_EXECUCAO, "7");
  assert.equal(s.env.PROSPECCAO_PORTA, "4321");
  assert.deepEqual(Object.keys(configMcp({ execucao: 1, token: "x", porta: 1, perfil: "construtor", motor: "/m" })), ["rodada"]);
});
