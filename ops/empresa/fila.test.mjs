import test from "node:test";
import assert from "node:assert/strict";
import { bancoDeTeste, semBanco } from "../testes/banco-teste.mjs";
import { criarFila, filaEmMemoria } from "./fila.mjs";

const proposta = (id, criadaEm) => ({ id, pessoa: "gustavo", caminho: "MEMORY.md", linha: "- x", existentes: [], criadaEm, estado: "pendente" });

async function conferir(fila) {
  await fila.inserir(proposta("b", "2026-10-19T10:00:01Z"));
  await fila.inserir(proposta("a", "2026-10-19T10:00:00Z"));
  assert.deepEqual((await fila.pendentes()).map((p) => p.id), ["a", "b"]);
  assert.equal((await fila.carregar("b")).linha, "- x");
  // `fazer` que lança desfaz tudo: continua pendente.
  await assert.rejects(fila.resolver("a", () => { throw new Error("o arquivo mudou desde a proposta"); }), /mudou/);
  assert.equal((await fila.carregar("a")).estado, "pendente");
  const r = await fila.resolver("a", () => ({ estado: "recusada", motivo: "repetido", resolvidaPor: "gustavo", resolvidaEm: "2026-10-19T11:00:00Z" }));
  assert.equal(r.motivo, "repetido");
  await assert.rejects(fila.resolver("a", () => ({ estado: "aprovada" })), /não está pendente/);
  await assert.rejects(fila.carregar("a"), /não está pendente/);
  assert.deepEqual((await fila.pendentes()).map((p) => p.id), ["b"]);
  assert.deepEqual((await fila.resolvidas()).map((p) => [p.id, p.estado, p.motivo]), [["a", "recusada", "repetido"]]);
  // daConversa: só skills, em qualquer estado, por chave da conversa ou por sessão.
  const skill = (id, criadaEm, extra) => ({ ...proposta(id, criadaEm), tipo: "skill", nome: id, ...extra });
  await fila.inserir(skill("s2", "2026-10-19T10:00:05Z", { conversa: "k", sessao: "s" }));
  await fila.inserir(skill("s1", "2026-10-19T10:00:04Z", { conversa: "k", sessao: null }));
  await fila.inserir(skill("s3", "2026-10-19T10:00:06Z", { conversa: "outra", sessao: "s" }));
  await fila.inserir(skill("s4", "2026-10-19T10:00:07Z", { conversa: "outra", sessao: "z" }));
  await fila.inserir({ ...proposta("l1", "2026-10-19T10:00:08Z"), conversa: "k", sessao: "s" });
  await fila.resolver("s1", () => ({ estado: "aprovada", resolvidaEm: "2026-10-19T12:00:00Z" }));
  assert.deepEqual((await fila.daConversa({ conversa: "k" })).map((p) => [p.id, p.estado]), [["s1", "aprovada"], ["s2", "pendente"]]);
  assert.deepEqual((await fila.daConversa({ sessao: "s" })).map((p) => p.id), ["s2", "s3"]);
  assert.deepEqual((await fila.daConversa({ conversa: "k", sessao: "s" })).map((p) => p.id), ["s1", "s2", "s3"]);
  // "substituida" é um estado válido na fila (no Postgres, a constraint precisa aceitar).
  const subst = await fila.descartar("s3", { estado: "substituida", motivo: "ajustada na conversa", resolvidaPor: "gustavo" });
  assert.equal(subst.estado, "substituida");
  assert.deepEqual((await fila.daConversa({ conversa: "outra" })).map((p) => [p.id, p.estado]), [["s3", "substituida"], ["s4", "pendente"]]);
  assert.equal((await fila.daConversa({ conversa: "outra" }))[0].motivo, "ajustada na conversa");
  assert.deepEqual(await fila.daConversa({}), []);
  assert.deepEqual(await fila.daConversa({ conversa: "nenhuma" }), []);
}

test("fila em memória: ordem, resolver que falha e histórico", () => conferir(filaEmMemoria()));

test("fila no Postgres: mesmas regras e dois \"sim\" ao mesmo tempo aplicam uma vez", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const fila = criarFila(async () => banco);
  await conferir(fila);
  let aplicou = 0;
  const sim = () => fila.resolver("b", async () => { aplicou++; await new Promise((ok) => setTimeout(ok, 50)); return { estado: "aprovada", resolvidaEm: "2026-10-19T12:00:00Z" }; });
  const resultados = await Promise.allSettled([sim(), sim()]);
  assert.equal(aplicou, 1);
  assert.deepEqual(resultados.map((r) => r.status).sort(), ["fulfilled", "rejected"]);
});

// Aviso e expiração: marcar avisada não duplica a proposta; descartar a tira da fila.
async function conferirAvisoEExpiracao(fila) {
  await fila.inserir(proposta("sem", "2026-10-19T10:00:00Z"));
  await fila.inserir(proposta("velha", "2026-10-19T10:00:01Z"));
  const avisada = await fila.marcarAvisada("sem", "2026-10-19T12:00:00.000Z");
  assert.equal(avisada.avisadaEm, "2026-10-19T12:00:00.000Z");
  await fila.marcarAvisada("sem", "2026-10-19T13:00:00.000Z");
  const lista = await fila.pendentes();
  assert.equal(lista.filter((p) => p.id === "sem").length, 1);
  assert.equal(lista.find((p) => p.id === "sem").avisadaEm, "2026-10-19T13:00:00.000Z");

  const expirada = await fila.descartar("velha", { motivo: "sem resposta", resolvidaEm: "2026-10-19T14:00:00.000Z" });
  assert.equal(expirada.estado, "expirada");
  assert.equal(expirada.motivo, "sem resposta");
  assert.deepEqual((await fila.pendentes()).map((p) => p.id), ["sem"]);
  await assert.rejects(fila.carregar("velha"), /não está pendente/);
  assert.equal((await fila.resolvidas()).find((p) => p.id === "velha").estado, "expirada");
}

test("fila em memória: aviso e expiração", () => conferirAvisoEExpiracao(filaEmMemoria()));

test("fila no Postgres: aviso e expiração", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  await conferirAvisoEExpiracao(criarFila(async () => banco));
});

test("descartar passa resolvida como timestamptz (o $4 também vai para to_jsonb(text))", async () => {
  const consultas = [];
  const fila = criarFila(async () => ({
    consultar: async (sql, params) => {
      consultas.push({ sql, params });
      return { rows: [{ dados: { id: "velha", estado: "expirada" }, estado: "expirada" }] };
    },
  }));
  await fila.descartar("velha", { motivo: "sem resposta", resolvidaEm: "2026-10-19T14:00:00.000Z" });
  assert.match(consultas[0].sql, /resolvida = \$4::timestamptz/);
});
