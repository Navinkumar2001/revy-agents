import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { ARQUIVO_SENHAS, conferirSenha, definirSenha, hashDaSenha, lerSenhas, pedirSenhaNova, quemEntra, removerSenha } from "./senha.mjs";
import { arquivoPessoas } from "../comum/caminhos.mjs";
import { bancoDeTeste, semBanco } from "../testes/banco-teste.mjs";

function raiz(t, pessoas = { gustavo: { dono: true }, vanusa: { dono: true }, ana: {} }) {
  const r = mkdtempSync(join(tmpdir(), "senha-"));
  t.after(() => rmSync(r, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  mkdirSync(dirname(arquivoPessoas(r)), { recursive: true });
  writeFileSync(arquivoPessoas(r), JSON.stringify(pessoas));
  return r;
}

test("hash scrypt: confere a senha certa, recusa a errada e registro estragado; sal diferente a cada vez", () => {
  const h = hashDaSenha("cavalo-correto-bateria");
  assert.match(h, /^scrypt\$32768\$8\$1\$[\w-]+\$[\w-]+$/);
  assert.ok(conferirSenha("cavalo-correto-bateria", h));
  assert.ok(!conferirSenha("cavalo-correto-bateriA", h));
  assert.notEqual(hashDaSenha("cavalo-correto-bateria"), h);
  for (const ruim of [undefined, "", "scrypt$1$2", h.replace("scrypt", "bcrypt"), h.replace("$32768$", "$99999999$"), h.slice(0, -4)]) assert.equal(conferirSenha("cavalo-correto-bateria", ruim), false, String(ruim));
});

test("definir grava só o hash, só para dono e com tamanho mínimo; remover tira", (t) => {
  const r = raiz(t);
  assert.deepEqual(lerSenhas(r), {});
  assert.throws(() => definirSenha(r, "ana", "senha-bem-longa"), /não é dono/);
  assert.throws(() => definirSenha(r, "zed", "senha-bem-longa"), /não é dono/);
  assert.throws(() => definirSenha(r, "gustavo", "curta"), /pelo menos 10/);
  definirSenha(r, "gustavo", "senha-do-gustavo");
  definirSenha(r, "vanusa", "senha-da-vanusa");
  const bruto = readFileSync(join(r, ARQUIVO_SENHAS), "utf8");
  assert.ok(!bruto.includes("senha-do-gustavo"));
  assert.deepEqual(Object.keys(lerSenhas(r)).sort(), ["gustavo", "vanusa"]);
  removerSenha(r, "vanusa");
  assert.deepEqual(Object.keys(lerSenhas(r)), ["gustavo"]);
  assert.throws(() => removerSenha(r, "vanusa"), /não tem senha/);
  writeFileSync(join(r, ARQUIVO_SENHAS), "{quebrado");
  assert.throws(() => lerSenhas(r), /corrompido/);
});

test("quemEntra: usuário é o slug do perfil; senha errada, desconhecido ou ex-dono não entram", (t) => {
  const r = raiz(t);
  definirSenha(r, "gustavo", "senha-do-gustavo");
  definirSenha(r, "vanusa", "senha-da-vanusa");
  assert.equal(quemEntra(r, "gustavo", "senha-do-gustavo"), "gustavo");
  assert.equal(quemEntra(r, " Vanusa ", "senha-da-vanusa"), "vanusa");
  assert.equal(quemEntra(r, "gustavo", "senha-da-vanusa"), null);
  assert.equal(quemEntra(r, "dono", "senha-do-gustavo"), null);
  assert.equal(quemEntra(r, "../x", "senha-do-gustavo"), null);
  writeFileSync(arquivoPessoas(r), JSON.stringify({ gustavo: { dono: true }, vanusa: {} }));
  assert.equal(quemEntra(r, "vanusa", "senha-da-vanusa"), null);
});

test("pedirSenhaNova grava quando as duas batem e recusa quando não", async (t) => {
  const rd = raiz(t, { ana: { dono: true } });
  const certas = ["senha-bem-longa", "senha-bem-longa"];
  await pedirSenhaNova(rd, "ana", { ler: async () => certas.shift() });
  assert.equal(quemEntra(rd, "ana", "senha-bem-longa"), "ana");
  const outras = ["uma-senha-longa", "outra-senha-longa"];
  await assert.rejects(pedirSenhaNova(rd, "ana", { ler: async () => outras.shift() }), /não batem/);
  assert.equal(quemEntra(rd, "ana", "senha-bem-longa"), "ana");
  assert.equal(quemEntra(rd, "ana", "uma-senha-longa"), null);
});

test("trocar a senha pelo terminal tira os aparelhos que recebem aviso, só os da pessoa", { skip: semBanco }, async (t) => {
  const r = raiz(t), banco = await bancoDeTeste(t, { migrado: true }), avisos = [];
  const quem = async () => (await banco.consultar("select pessoa from push_inscricoes order by pessoa")).rows.map((l) => l.pessoa);
  for (const p of ["gustavo", "vanusa"]) await banco.consultar("insert into push_inscricoes (endpoint, pessoa, chaves) values ($1, $2, $3)", [`https://push.exemplo.invalid/${p}`, p, {}]);
  const trocar = (senha, abrirBanco = async () => ({ consultar: banco.consultar, fechar: async () => {} })) => pedirSenhaNova(r, "gustavo", { ler: async () => senha, avisar: (x) => avisos.push(x), abrirBanco });
  await trocar("primeira-senha");
  assert.deepEqual(await quem(), ["gustavo", "vanusa"], "a primeira senha não troca nada");
  await trocar("segunda-senha");
  assert.deepEqual(await quem(), ["vanusa"]);
  assert.deepEqual(avisos, []);
  await trocar("terceira-senha", async () => { throw new Error("fora do ar"); });
  assert.equal(quemEntra(r, "gustavo", "terceira-senha"), "gustavo");
  assert.match(avisos[0], /continuam recebendo/);
});
