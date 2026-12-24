// `revy entrar`: quem pode pedir, o que sai no terminal e o que fica no disco.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { entrar, hashDaProva, normalizarCodigo } from "./entrar.mjs";

function cena(t) {
  const pasta = mkdtempSync(join(tmpdir(), "entrar-")), linhas = []; t.after(() => rmSync(pasta, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  const pedir = (args = [], o = {}) => { linhas.length = 0; return entrar(args, { env: {}, uid: 0, tty: true, pasta, idioma: "pt", podeCriar: async () => true, log: (l) => linhas.push(l), ...o }).then(() => linhas.join("\n")); };
  return { pasta, pedir, linhas };
}

test("só o root pede: o agente, que roda como revy, não, nem com um terminal de mentira", async (t) => {
  const { pasta, pedir, linhas } = cena(t);
  for (const args of [[], ["--codigo"]]) await assert.rejects(pedir(args, { uid: 1000, env: { REVY_DOMINIO: "x.com" } }), /docker compose exec -u root revy revy entrar/);
  assert.deepEqual([linhas, readdirSync(pasta)], [[], []]);
});

test("o bilhete exige um terminal e o painel de pé; no disco fica só o hash", async (t) => {
  const { pasta, pedir } = cena(t);
  await assert.rejects(pedir([], { tty: false }), /seu próprio terminal/); await assert.rejects(pedir([], { podeCriar: async () => null }), /ainda não está respondendo/);
  assert.deepEqual(readdirSync(pasta), []);
  const texto = await pedir([], { env: { REVY_PORTA: "9000" } }), [, bilhete] = /http:\/\/localhost:9000\/entrar\/bilhete#([\w-]{43})/.exec(texto);
  assert.match(texto, /60 segundos/); assert.deepEqual(readdirSync(pasta), ["bilhete"]);
  assert.equal(readFileSync(join(pasta, "bilhete"), "utf8"), `${hashDaProva(bilhete)}\n`);
  assert.notEqual(await pedir(), texto);
});

test("com endereço na internet: o bilhete só o oferece depois da conta criada", async (t) => {
  const { pedir } = cena(t), env = { REVY_DOMINIO: " https://Painel.Exemplo.com/ " };
  assert.doesNotMatch(await pedir([], { env }), /https:/);
  assert.match(await pedir([], { env, podeCriar: async () => false }), /https:\/\/painel\.exemplo\.com\/entrar\/bilhete#/);
});

test("o código: sem terminal também, porque o instalador o mostra; só com endereço na internet e sem conta", async (t) => {
  const { pasta, pedir } = cena(t), env = { REVY_DOMINIO: "painel.exemplo.com" };
  const texto = await pedir(["--codigo"], { env, tty: false }), [, codigo] = /https:\/\/painel\.exemplo\.com\/entrar\/criar#([0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4})$/m.exec(texto);
  assert.equal(readFileSync(join(pasta, "codigo"), "utf8"), `${hashDaProva(normalizarCodigo(codigo))}\n`); assert.ok(texto.endsWith(codigo));
  await assert.rejects(pedir(["--codigo"], { env, podeCriar: async () => false }), /já tem conta/); await assert.rejects(pedir(["--codigo"]), /REVY_DOMINIO/);
});

test("em inglês nada sai em português", async (t) => {
  const { pedir } = cena(t), idioma = "en", env = { REVY_DOMINIO: "x.com" };
  const falhas = await Promise.all([[[], { uid: 1 }], [[], { tty: false }], [[], { podeCriar: async () => null }], [["--codigo"], {}], [["--codigo"], { env, podeCriar: async () => false }]].map(([a, o]) => pedir(a, { idioma, ...o }).catch((e) => e.message)));
  for (const texto of [...falhas, await pedir([], { idioma }), await pedir(["--codigo"], { idioma, env })]) assert.doesNotMatch(texto, /[ãçéíóú]|\b(Abra|Rode|Para|vale|conta)\b/, texto);
});
