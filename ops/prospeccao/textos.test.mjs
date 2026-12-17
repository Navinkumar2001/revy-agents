import test from "node:test";
import assert from "node:assert/strict";
import { bancoDeTeste, semBanco } from "../testes/banco-teste.mjs";
import { CHAVES_DE_TEXTO, lerTexto, listarTextos, novaVersao } from "./textos.mjs";

test("versões sobem de 1 em 1; lerTexto sem versão dá a última e com versão dá a pedida", { skip: semBanco }, async (t) => {
  const b = await bancoDeTeste(t, { migrado: true });
  assert.equal(await lerTexto(b, "vendas", "roteiro"), null);
  assert.equal(await novaVersao(b, { agente: "vendas", chave: "roteiro", texto: "um", autor: "painel" }), 1);
  assert.equal(await novaVersao(b, { agente: "vendas", chave: "roteiro", texto: "dois", autor: "painel" }), 2);
  assert.equal((await lerTexto(b, "vendas", "roteiro")).texto, "dois");
  assert.equal((await lerTexto(b, "vendas", "roteiro", 1)).texto, "um");
  assert.equal(await lerTexto(b, "vendas", "roteiro", 9), null);
  await novaVersao(b, { agente: "vendas", chave: "lembrete", texto: "x", autor: "painel" });
  const lista = await listarTextos(b, "vendas");
  assert.deepEqual(lista.map((l) => [l.chave, l.versao, l.autor]).sort(), [["lembrete", 1, "painel"], ["roteiro", 2, "painel"]]);
  assert.ok(lista[0].criado);
});

test("duas versões ao mesmo tempo não colidem", { skip: semBanco }, async (t) => {
  const b = await bancoDeTeste(t, { migrado: true });
  const v = await Promise.all([1, 2, 3, 4].map((i) => novaVersao(b, { agente: "vendas", chave: "rotina", texto: `t${i}`, autor: "painel" })));
  assert.deepEqual([...v].sort(), [1, 2, 3, 4]);
});

test("chave fora da lista, texto vazio ou maior que 20000 são recusados", async () => {
  assert.equal(CHAVES_DE_TEXTO.length, 11);
  const b = { consultar: async () => assert.fail("não deve tocar o banco") };
  for (const r of [{ chave: "outra", texto: "x" }, { chave: "roteiro", texto: "  " }, { chave: "roteiro", texto: "x".repeat(20001) }, { chave: "roteiro", texto: 5 }]) {
    await assert.rejects(novaVersao(b, { agente: "vendas", autor: "painel", ...r }), { status: 400 });
  }
});

test("proporTextos cria uma pendência por arquivo diferente da versão atual e devolve só as chaves", { skip: semBanco }, async (t) => {
  const { mkdtempSync, writeFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { proporTextos } = await import("./textos.mjs");
  const { listarPendencias } = await import("./pendencias.mjs");
  const b = await bancoDeTeste(t, { migrado: true });
  const pasta = mkdtempSync(join(tmpdir(), "textos-"));
  writeFileSync(join(pasta, "abertura.md"), "Oi {{nome}}");
  writeFileSync(join(pasta, "apresentacao.md"), "Sou {{persona}}");
  writeFileSync(join(pasta, "outra.md"), "não é chave");
  await novaVersao(b, { agente: "vendas", chave: "apresentacao", texto: "Sou {{persona}}", autor: "painel" });
  assert.deepEqual(await proporTextos(b, { agente: "vendas", pasta }), ["abertura"]);
  const abertas = await listarPendencias(b);
  assert.deepEqual(abertas.map((p) => [p.tipo, p.dados.chave]), [["texto", "abertura"]]);
});
