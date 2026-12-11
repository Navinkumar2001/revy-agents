import test from "node:test";
import assert from "node:assert/strict";
import { bancoDeTeste, semBanco } from "../testes/banco-teste.mjs";
import { lerNicho, salvarNicho } from "./nichos.mjs";
import { criarPendencia, decidirPendencia, listarPendencias } from "./pendencias.mjs";
import { lerTexto, novaVersao } from "./textos.mjs";

const nicho = { slug: "pet", nome: "Pet shop", canal: "whatsapp", buscas: ["pet shop"], cidades: [], entra: ["pet"], corta: [], link: null };

test("aprovar o nicho muda o rascunho para ativo; a pendência sai da lista de abertas", { skip: semBanco }, async (t) => {
  const b = await bancoDeTeste(t, { migrado: true });
  await salvarNicho(b, { agente: "vendas", nicho, estado: "rascunho" });
  const id = await criarPendencia(b, { agente: "vendas", tipo: "nicho", dados: { slug: "pet" }, rodada: 7 });
  assert.equal((await listarPendencias(b, {})).length, 1);
  assert.deepEqual(await decidirPendencia(b, { id, decisao: "aprovar", por: "dono" }), { estado: "aprovada" });
  assert.equal((await lerNicho(b, "vendas", "pet")).estado, "ativo");
  assert.deepEqual(await listarPendencias(b, {}), []);
  const feitas = await listarPendencias(b, { estado: "aprovada" });
  assert.equal(feitas[0].decididaPor, "dono");
  assert.ok(feitas[0].decidida);
});

test("recusar a pendência apaga o rascunho; decidir duas vezes dá 409", { skip: semBanco }, async (t) => {
  const b = await bancoDeTeste(t, { migrado: true });
  await salvarNicho(b, { agente: "vendas", nicho, estado: "rascunho" });
  const id = await criarPendencia(b, { agente: "vendas", tipo: "nicho", dados: { slug: "pet" } });
  assert.deepEqual(await decidirPendencia(b, { id, decisao: "recusar", por: "dono" }), { estado: "recusada" });
  assert.equal(await lerNicho(b, "vendas", "pet"), null);
  await assert.rejects(decidirPendencia(b, { id, decisao: "aprovar", por: "dono" }), { status: 409 });
  await assert.rejects(decidirPendencia(b, { id: 9999, decisao: "aprovar", por: "dono" }), { status: 404 });
});

test("aprovar um nicho que sumiu desfaz a decisão e dá 409", { skip: semBanco }, async (t) => {
  const b = await bancoDeTeste(t, { migrado: true });
  const id = await criarPendencia(b, { agente: "vendas", tipo: "nicho", dados: { slug: "pet" } });
  await assert.rejects(decidirPendencia(b, { id, decisao: "aprovar", por: "dono" }), { status: 409 });
  assert.equal((await listarPendencias(b, {})).length, 1);
});

test("aprovar texto cria a versão 2 com autor pendencia:<id>; a 1 continua legível", { skip: semBanco }, async (t) => {
  const b = await bancoDeTeste(t, { migrado: true });
  await novaVersao(b, { agente: "vendas", chave: "roteiro", texto: "velho", autor: "painel" });
  const id = await criarPendencia(b, { agente: "vendas", tipo: "texto", dados: { chave: "roteiro", texto: "novo" } });
  await decidirPendencia(b, { id, decisao: "aprovar", por: "dono" });
  const v2 = await lerTexto(b, "vendas", "roteiro");
  assert.deepEqual([v2.versao, v2.texto, v2.autor], [2, "novo", `pendencia:${id}`]);
  assert.equal((await lerTexto(b, "vendas", "roteiro", 1)).texto, "velho");
});

test("recusar texto não grava versão; envio, pix e call só mudam de estado", { skip: semBanco }, async (t) => {
  const b = await bancoDeTeste(t, { migrado: true });
  const a = await criarPendencia(b, { agente: "vendas", tipo: "texto", dados: { chave: "roteiro", texto: "novo" } });
  await decidirPendencia(b, { id: a, decisao: "recusar", por: "dono" });
  assert.equal(await lerTexto(b, "vendas", "roteiro"), null);
  const p = await criarPendencia(b, { agente: "vendas", tipo: "pix", dados: { lead: 1 } });
  assert.deepEqual(await decidirPendencia(b, { id: p, decisao: "aprovar", por: "dono" }), { estado: "aprovada" });
});

test("pendência com tipo, dados ou decisão inválidos é recusada", { skip: semBanco }, async (t) => {
  const b = await bancoDeTeste(t, { migrado: true });
  await assert.rejects(criarPendencia(b, { agente: "vendas", tipo: "outro", dados: {} }), { status: 400 });
  await assert.rejects(criarPendencia(b, { agente: "vendas", tipo: "nicho", dados: {} }), { status: 400 });
  await assert.rejects(criarPendencia(b, { agente: "vendas", tipo: "texto", dados: { chave: "x", texto: "y" } }), { status: 400 });
  const id = await criarPendencia(b, { agente: "vendas", tipo: "call", dados: {} });
  await assert.rejects(decidirPendencia(b, { id, decisao: "talvez", por: "dono" }), { status: 400 });
  await assert.rejects(decidirPendencia(b, { id, decisao: "aprovar", por: "" }), { status: 400 });
});

test("re-salvar o rascunho depois da pendência faz a aprovação dar 409 e deixa o nicho como está", { skip: semBanco }, async (t) => {
  const b = await bancoDeTeste(t, { migrado: true });
  await salvarNicho(b, { agente: "vendas", nicho, estado: "rascunho" });
  const id = await criarPendencia(b, { agente: "vendas", tipo: "nicho", dados: { slug: "pet" } });
  await salvarNicho(b, { agente: "vendas", nicho: { ...nicho, entra: ["outra"] }, estado: "rascunho" });
  await assert.rejects(decidirPendencia(b, { id, decisao: "aprovar", por: "dono" }), { status: 409 });
  const n = await lerNicho(b, "vendas", "pet");
  assert.deepEqual([n.estado, n.versao, n.entra], ["rascunho", 2, ["outra"]]);
  assert.equal((await listarPendencias(b, {})).length, 1);
});

test("aprovar com a versão igual ativa o rascunho; o texto que mudou depois do pedido dá 409", { skip: semBanco }, async (t) => {
  const b = await bancoDeTeste(t, { migrado: true });
  await salvarNicho(b, { agente: "vendas", nicho, estado: "rascunho" });
  await salvarNicho(b, { agente: "vendas", nicho, estado: "rascunho" });
  const id = await criarPendencia(b, { agente: "vendas", tipo: "nicho", dados: { slug: "pet" } });
  assert.equal((await listarPendencias(b, {}))[0].dados.versao, 2);
  await decidirPendencia(b, { id, decisao: "aprovar", por: "dono" });
  const n = await lerNicho(b, "vendas", "pet");
  assert.deepEqual([n.estado, n.versao], ["ativo", 2]);
  const x = await criarPendencia(b, { agente: "vendas", tipo: "texto", dados: { chave: "roteiro", texto: "novo" } });
  await novaVersao(b, { agente: "vendas", chave: "roteiro", texto: "outro", autor: "painel" });
  await assert.rejects(decidirPendencia(b, { id: x, decisao: "aprovar", por: "dono" }), { status: 409 });
  assert.equal((await lerTexto(b, "vendas", "roteiro")).texto, "outro");
});
