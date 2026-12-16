import test from "node:test";
import assert from "node:assert/strict";
import { bancoDeTeste, semBanco } from "../testes/banco-teste.mjs";
import { lerNicho, salvarNicho } from "./nichos.mjs";
import { avisoDaProposta, criarPendencia, decidirPendencia, listarPendencias, notaDasDecisoes, substituirAbertas } from "./pendencias.mjs";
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

// ---- pendência de envio (ensaio) ----
import { enfileirar, marcarEnvio } from "./envios.mjs";
import { mudarControle } from "./controle.mjs";
import { inserirLead } from "./leads.mjs";

async function envioEmEnsaio(b) {
  const lead = await inserirLead(b, { agente: "vendas", canal: "whatsapp", nicho: "pet", nome: "Loja Exemplo" });
  const envio = await enfileirar(b, { agente: "vendas", canal: "whatsapp", lead, tipo: "abertura", modelo: "abertura" });
  const pendencia = await criarPendencia(b, { agente: "vendas", tipo: "envio", dados: { envio, tipo: "abertura", texto: "Oi, tudo bem?", lead } });
  await marcarEnvio(b, envio, { estado: "ensaio", pendencia });
  return { envio, pendencia };
}
const estadoDo = async (b, envio) => (await b.consultar("select estado, aprovado, motivo from prospeccao_envios where id = $1", [envio])).rows[0];

test("aprovar envio com a liberação falsa ou o interruptor desligado: 409 'Envio desligado.' e nada muda", { skip: semBanco }, async (t) => {
  const b = await bancoDeTeste(t, { migrado: true });
  const { envio, pendencia } = await envioEmEnsaio(b);
  await mudarControle(b, "vendas", (c) => ({ ...c, envioLigado: true }));
  // interruptor ligado, mas a constante do código diz não (o caso de hoje)
  await assert.rejects(decidirPendencia(b, { id: pendencia, decisao: "aprovar", por: "dono" }), { status: 409, message: "Envio desligado." });
  // liberação verdadeira, mas o interruptor desligado
  await mudarControle(b, "vendas", (c) => ({ ...c, envioLigado: false }));
  await assert.rejects(decidirPendencia(b, { id: pendencia, decisao: "aprovar", por: "dono", liberado: true }), { status: 409, message: "Envio desligado." });
  assert.equal((await estadoDo(b, envio)).estado, "ensaio");
  assert.equal((await estadoDo(b, envio)).aprovado, false);
  assert.equal((await listarPendencias(b, {})).length, 1, "a pendência segue aberta");
});

test("aprovar envio com tudo ligado volta à fila aprovado; recusar vira recusado e uma pendência não decide duas vezes", { skip: semBanco }, async (t) => {
  const b = await bancoDeTeste(t, { migrado: true });
  const a = await envioEmEnsaio(b);
  await mudarControle(b, "vendas", (c) => ({ ...c, envioLigado: true }));
  assert.deepEqual(await decidirPendencia(b, { id: a.pendencia, decisao: "aprovar", por: "dono", liberado: true }), { estado: "aprovada" });
  const dep = await estadoDo(b, a.envio);
  assert.equal(dep.estado, "na-fila");
  assert.equal(dep.aprovado, true);
  await assert.rejects(decidirPendencia(b, { id: a.pendencia, decisao: "aprovar", por: "dono", liberado: true }), { status: 409 });
  const c = await envioEmEnsaio(b);
  // recusar não depende do interruptor
  await mudarControle(b, "vendas", (x) => ({ ...x, envioLigado: false }));
  assert.deepEqual(await decidirPendencia(b, { id: c.pendencia, decisao: "recusar", por: "dono" }), { estado: "recusada" });
  assert.deepEqual(await estadoDo(b, c.envio), { estado: "recusado", motivo: "recusado pelo dono", aprovado: false });
});

test("listar traz a conversa da rodada que criou a pendência (null sem rodada)", { skip: semBanco }, async (t) => {
  const b = await bancoDeTeste(t, { migrado: true });
  const conversa = "0b7f3c1a-9e2d-4f5a-8b6c-abcdefabcdef";
  const { rows: [r] } = await b.consultar("insert into prospeccao_rodadas (agente, tipo, estado, conversa) values ('vendas', 'pedido', 'pronta', $1) returning id", [conversa]);
  await criarPendencia(b, { agente: "vendas", tipo: "texto", dados: { chave: "abertura", texto: "a" }, rodada: Number(r.id) });
  await criarPendencia(b, { agente: "vendas", tipo: "texto", dados: { chave: "lembrete", texto: "b" } });
  assert.deepEqual((await listarPendencias(b)).map((p) => [p.rodada, p.conversa]), [[Number(r.id), conversa], [null, null]]);
});

test("substituirAbertas recusa só as abertas do mesmo alvo, tipo e agente", { skip: semBanco }, async (t) => {
  const b = await bancoDeTeste(t, { migrado: true });
  const a = await criarPendencia(b, { agente: "vendas", tipo: "texto", dados: { chave: "abertura", texto: "a" } });
  await criarPendencia(b, { agente: "vendas", tipo: "texto", dados: { chave: "lembrete", texto: "b" } });
  await criarPendencia(b, { agente: "outro", tipo: "texto", dados: { chave: "abertura", texto: "c" } });
  assert.deepEqual(await substituirAbertas(b, { agente: "vendas", tipo: "nicho", alvos: ["abertura"] }), []);
  const feitas = await substituirAbertas(b, { agente: "vendas", tipo: "texto", alvos: ["abertura"] });
  assert.deepEqual(feitas.map((d) => d.texto), ["a"]);
  assert.deepEqual((await listarPendencias(b)).map((p) => [p.agente, p.dados.chave]), [["vendas", "lembrete"], ["outro", "abertura"]]);
  assert.equal((await listarPendencias(b, { estado: "recusada" }))[0].id, a);
  await assert.rejects(substituirAbertas(b, { agente: "vendas", tipo: "envio", alvos: ["x"] }), { status: 400 });
});

test("avisoDaProposta: a mesma frase do sino e do Telegram, com o nome cortado", () => {
  assert.equal(avisoDaProposta("texto", { nomeDoAgente: "Vendas", chave: "abertura" }), "Vendas propôs um texto: abertura");
  assert.equal(avisoDaProposta("nicho", { nomeDoAgente: "Vendas", nome: "x".repeat(200) }).length, "Vendas propôs um nicho: ".length + 80);
  assert.throws(() => avisoDaProposta("envio", { nomeDoAgente: "Vendas" }), { status: 400 });
});

test("notaDasDecisoes: o que o dono decidiu no cartão desde a última rodada da conversa; troca do sistema e rodada antiga não contam", { skip: semBanco }, async (t) => {
  const b = await bancoDeTeste(t, { migrado: true });
  const conversa = "5d0e8a3c-2b1f-4c6d-9e7a-0f1b2c3d4e5f";
  assert.equal(await notaDasDecisoes(b, { agente: "vendas", conversa }), null, "sem rodada, nada");
  await salvarNicho(b, { agente: "vendas", nicho, estado: "rascunho" });
  const antiga = await criarPendencia(b, { agente: "vendas", tipo: "texto", dados: { chave: "abertura", texto: "Oi" } });
  await decidirPendencia(b, { id: antiga, decisao: "recusar", por: "dono" });
  await b.consultar("update prospeccao_pendencias set decidida = now() - interval '1 hour' where id = $1", [antiga]);
  const { rows: [r] } = await b.consultar("insert into prospeccao_rodadas (agente, pessoa, tipo, estado, conversa, criada) values ('vendas', 'ana', 'pedido', 'pronta', $1, now() - interval '10 minutes') returning id", [conversa]);
  const id = await criarPendencia(b, { agente: "vendas", tipo: "nicho", dados: { slug: "pet", nome: "Pet shop" }, rodada: Number(r.id) });
  const trocada = await criarPendencia(b, { agente: "vendas", tipo: "texto", dados: { chave: "lembrete", texto: "x" } });
  await substituirAbertas(b, { agente: "vendas", tipo: "texto", alvos: ["lembrete"] });
  assert.ok(trocada);
  assert.equal(await notaDasDecisoes(b, { agente: "vendas", conversa }), null, "aberta e troca do sistema não contam");
  await decidirPendencia(b, { id, decisao: "aprovar", por: "ana" });
  assert.equal(await notaDasDecisoes(b, { agente: "vendas", conversa }), '[Painel: desde a sua última resposta, o dono decidiu no cartão: aprovou o nicho "Pet shop".]');
  assert.equal(await notaDasDecisoes(b, { agente: "outras", conversa }), null);
});

test("molde: aprovar chama instalarMolde dentro da transação (lança = nada muda); sem ela, 409; recusar só muda o estado; entra na nota e no aviso", { skip: semBanco }, async (t) => {
  const b = await bancoDeTeste(t, { migrado: true });
  const conversa = "00000000-0000-4000-8000-0000000000aa";
  await b.consultar("insert into prospeccao_rodadas (agente, pessoa, tipo, estado, conversa, criada) values ('vendas', 'ana', 'pedido', 'pronta', $1, now() - interval '10 minutes')", [conversa]);
  await assert.rejects(criarPendencia(b, { agente: "vendas", tipo: "molde", dados: { nome: "estetica" } }), { status: 400 });
  const id = await criarPendencia(b, { agente: "vendas", tipo: "molde", dados: { nome: "estetica", pasta: "estetica.0011aabb" } });
  await assert.rejects(decidirPendencia(b, { id, decisao: "aprovar", por: "dono" }), { status: 409 });
  await assert.rejects(decidirPendencia(b, { id, decisao: "aprovar", por: "dono", instalarMolde: async () => { throw Object.assign(new Error("já existe"), { status: 409 }); } }), /já existe/);
  assert.equal((await listarPendencias(b, {})).length, 1, "falhou ao instalar: continua aberta");
  let pedido;
  const r = await decidirPendencia(b, { id, decisao: "aprovar", por: "dono", instalarMolde: async (x) => { pedido = x; return { caminho: "config/prospeccao/moldes/estetica/", atualizou: false }; } });
  assert.deepEqual(r, { estado: "aprovada", molde: { caminho: "config/prospeccao/moldes/estetica/", atualizou: false } });
  assert.deepEqual(pedido, { agente: "vendas", dados: { nome: "estetica", pasta: "estetica.0011aabb" } });
  const outro = await criarPendencia(b, { agente: "vendas", tipo: "molde", dados: { nome: "spa", pasta: "spa.0011aabb" } });
  assert.deepEqual(await decidirPendencia(b, { id: outro, decisao: "recusar", por: "dono", instalarMolde: async () => assert.fail("recusar não instala") }), { estado: "recusada" });
  assert.equal(avisoDaProposta("molde", { nomeDoAgente: "Vendas", nome: "estetica" }), "Vendas propôs um molde de prévia: estetica");
  const a = await criarPendencia(b, { agente: "vendas", tipo: "molde", dados: { nome: "spa", pasta: "spa.00000001" } });
  await criarPendencia(b, { agente: "outro", tipo: "molde", dados: { nome: "spa", pasta: "spa.00000002" } });
  const trocadas = await substituirAbertas(b, { agente: "vendas", tipo: "molde", alvos: ["spa"] });
  assert.deepEqual(trocadas.map((d) => d.pasta), ["spa.00000001"]);
  assert.equal((await listarPendencias(b, { estado: "recusada" })).find((p) => p.id === a).decididaPor, "sistema");
  assert.equal(await notaDasDecisoes(b, { agente: "vendas", conversa }), "[Painel: desde a sua última resposta, o dono decidiu no cartão: aprovou o molde estetica; recusou o molde spa.]");
});
