// Token por execução do MCP da prospecção: vale só enquanto a execução está `rodando`, e só o hash fica no banco.
import test from "node:test";
import assert from "node:assert/strict";
import { bancoDeTeste, semBanco } from "../testes/banco-teste.mjs";
import { configMcp, conferirToken, novoToken } from "./mcp.mjs";
import { abrirExecucao, fecharExecucao, recuperarExecucoes } from "./rodadas.mjs";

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
  await assert.rejects(abrirExecucao(banco, { agente: "vendas" }), (e) => e.status === 409 && e.message === "Este agente está ocupado com outra conversa. Espere ele terminar e mande de novo.");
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

test("execução órfã: recuperarExecucoes fecha o que ficou rodando, apaga o hash e libera o próximo pedido", comBanco, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const velha = await abrirExecucao(banco, { agente: "vendas", pessoa: "ana" });
  await assert.rejects(abrirExecucao(banco, { agente: "vendas" }), (e) => e.status === 409);
  assert.equal(await recuperarExecucoes(banco), 1);
  const { rows: [r] } = await banco.consultar("select estado, token_hash, fim from prospeccao_rodadas where id = $1", [velha.id]);
  assert.deepEqual([r.estado, r.token_hash, r.fim !== null], ["interrompida", null, true]);
  assert.equal(await conferirToken(banco, velha.id, velha.token), null, "o token antigo é recusado");
  const nova = await abrirExecucao(banco, { agente: "vendas" });
  assert.equal((await conferirToken(banco, nova.id, nova.token)).agente, "vendas");
});

test("o token não vale além do tempo máximo do chat, mesmo com a execução ainda rodando", comBanco, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const { id, token } = await abrirExecucao(banco, { agente: "vendas" });
  await banco.consultar("update prospeccao_rodadas set inicio = now() - interval '40 minutes' where id = $1", [id]);
  assert.ok(await conferirToken(banco, id, token), "turno do chat de 40 min: o token ainda vale (teto de 2 h)");
  await banco.consultar("update prospeccao_rodadas set inicio = now() - interval '3 hours' where id = $1", [id]);
  assert.equal(await conferirToken(banco, id, token), null);
});

test("o token da rodada de respostas segue valendo só 31 min (o executor corta aos 25)", comBanco, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const { id, token } = await abrirExecucao(banco, { agente: "vendas", tipo: "respostas" });
  await banco.consultar("update prospeccao_rodadas set inicio = now() - interval '40 minutes' where id = $1", [id]);
  assert.equal(await conferirToken(banco, id, token), null);
});

test("fecharExecucao com estado inválido fecha como interrompida em vez de lançar", comBanco, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const { id, token } = await abrirExecucao(banco, { agente: "vendas" });
  assert.equal(await fecharExecucao(banco, id, "quebrou"), true);
  const { rows: [r] } = await banco.consultar("select estado from prospeccao_rodadas where id = $1", [id]);
  assert.equal(r.estado, "interrompida");
  assert.equal(await conferirToken(banco, id, token), null);
});

test("abrirExecucao fecha a rodando velha do mesmo agente (fechamento que falhou) e não dá 409 para sempre", comBanco, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const velha = await abrirExecucao(banco, { agente: "vendas" });
  await banco.consultar("update prospeccao_rodadas set inicio = now() - interval '3 hours' where id = $1", [velha.id]);
  const nova = await abrirExecucao(banco, { agente: "vendas" });
  const { rows: [r] } = await banco.consultar("select estado, token_hash from prospeccao_rodadas where id = $1", [velha.id]);
  assert.deepEqual([r.estado, r.token_hash], ["interrompida", null]);
  assert.ok(nova.id !== velha.id);
  await assert.rejects(abrirExecucao(banco, { agente: "vendas" }), (e) => e.status === 409, "a recente continua valendo");
});
