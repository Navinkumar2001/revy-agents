import test from "node:test";
import assert from "node:assert/strict";
import { bancoDeTeste, semBanco } from "../testes/banco-teste.mjs";
import { MAX_ITENS, dispensadosEmMemoria, dispensadosNoBanco, lerChaves, lerItens } from "./sino-dispensados.mjs";

test("lerItens: aceita chave e versão do sino, recusa o resto", () => {
  assert.deepEqual(lerItens([{ chave: "prosp-1", versao: "2026-12-01T10:00:00.000Z" }, { chave: "aprov-ab12", versao: "1765" }, { chave: "prosp-1", versao: "outra" }]),
    [{ chave: "prosp-1", versao: "outra" }, { chave: "aprov-ab12", versao: "1765" }]);
  for (const ruim of [undefined, {}, [], [{ chave: "x" }], [{ chave: "", versao: "1" }], [{ chave: "a b", versao: "1" }], [{ chave: "../x", versao: "1" }],
    [{ chave: "x".repeat(121), versao: "1" }], [{ chave: "a", versao: "" }], [{ chave: "a", versao: "linha\nquebrada" }], [{ chave: "a", versao: "v".repeat(201) }],
    [{ chave: 1, versao: "1" }], Array.from({ length: MAX_ITENS + 1 }, (_, i) => ({ chave: `a${i}`, versao: "1" }))]) {
    assert.equal(lerItens(ruim), null, JSON.stringify(ruim)?.slice(0, 80));
  }
});

test("lerChaves: só chaves válidas, sem repetir", () => {
  assert.deepEqual(lerChaves(["a-1", "a-1", "colheita"]), ["a-1", "colheita"]);
  assert.equal(lerChaves([]), null);
  assert.equal(lerChaves(["ok", "não ok"]), null);
  assert.equal(lerChaves("a-1"), null);
});

test("em memória: dispensar troca a versão, desfazer apaga, cada pessoa no seu", async () => {
  const s = dispensadosEmMemoria();
  await s.dispensar("gustavo", [{ chave: "prosp-1", versao: "v1" }]);
  await s.dispensar("gustavo", [{ chave: "prosp-1", versao: "v2" }, { chave: "aviso-a", versao: "1" }]);
  assert.deepEqual(await s.listar("gustavo"), [{ chave: "prosp-1", versao: "v2" }, { chave: "aviso-a", versao: "1" }]);
  assert.deepEqual(await s.listar("ana"), []);
  await s.desfazer("gustavo", ["prosp-1"]);
  assert.deepEqual(await s.listar("gustavo"), [{ chave: "aviso-a", versao: "1" }]);
});

test("no banco: grava por pessoa, troca a versão no conflito e desfaz só as chaves pedidas", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const s = dispensadosNoBanco(async () => banco);
  await s.dispensar("gustavo", [{ chave: "prosp-1", versao: "v1" }, { chave: "prosp-2", versao: "v1" }]);
  await s.dispensar("gustavo", [{ chave: "prosp-1", versao: "v2" }]);
  await s.dispensar("ana", [{ chave: "prosp-1", versao: "x" }]);
  const lista = async (p) => (await s.listar(p)).sort((a, b) => a.chave.localeCompare(b.chave));
  assert.deepEqual(await lista("gustavo"), [{ chave: "prosp-1", versao: "v2" }, { chave: "prosp-2", versao: "v1" }]);
  await s.desfazer("gustavo", ["prosp-2", "nao-existe"]);
  assert.deepEqual(await lista("gustavo"), [{ chave: "prosp-1", versao: "v2" }]);
  assert.deepEqual(await lista("ana"), [{ chave: "prosp-1", versao: "x" }]);
  // Marca de mais de 180 dias sai na próxima escrita.
  await banco.consultar("update sino_dispensados set dispensado = now() - interval '200 days' where pessoa = 'gustavo' and chave = 'prosp-1'");
  await s.dispensar("gustavo", [{ chave: "aviso-a", versao: "1" }]);
  assert.deepEqual(await lista("gustavo"), [{ chave: "aviso-a", versao: "1" }]);
});
