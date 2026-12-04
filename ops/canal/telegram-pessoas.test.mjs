import { after, test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { alvoDaConversa, alvoDaPessoa, enviarAPessoaNoTelegram, telegramMultipessoaLigado } from "./telegram-pessoas.mjs";

const temporarias = [];
after(() => { for (const r of temporarias) rmSync(r, { recursive: true, force: true }); });

function raiz({ modulos, pessoas, clienteTexto, pessoasTexto } = {}) {
  const r = mkdtempSync(join(tmpdir(), "telegram-pessoas-"));
  temporarias.push(r);
  mkdirSync(join(r, "config"), { recursive: true });
  mkdirSync(join(r, "estado"), { recursive: true });
  writeFileSync(join(r, "config", "cliente.json"), clienteTexto ?? JSON.stringify({ modulos: modulos ?? {} }));
  if (pessoasTexto !== undefined) writeFileSync(join(r, "config", "pessoas.json"), pessoasTexto);
  else if (pessoas !== undefined) writeFileSync(join(r, "config", "pessoas.json"), JSON.stringify(pessoas));
  return r;
}

const lerLinhas = (arquivo) => readFileSync(arquivo, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));

const P = {
  dona: { dono: true, telegram: { id: 990000000001, grupo: -1009900000001, topicos: { rotinas: 2, alertas: 3 } } },
  jo: { dono: true, telegram: { id: 990000000003 } },
  lu: { telegram: { id: 990000000002 } },
  rita: {},
};
const LIGADO = { telegramMultipessoa: true };

test("telegramMultipessoaLigado: ausente, false ou cliente.json torto dão falso; lê a cada chamada", () => {
  assert.equal(telegramMultipessoaLigado(raiz({ modulos: {} })), false);
  assert.equal(telegramMultipessoaLigado(raiz({ modulos: { telegramMultipessoa: false } })), false);
  assert.equal(telegramMultipessoaLigado(raiz({ clienteTexto: "{nao" })), false);
  const r = raiz({ modulos: LIGADO });
  assert.equal(telegramMultipessoaLigado(r), true);
  writeFileSync(join(r, "config", "cliente.json"), JSON.stringify({ modulos: {} }));
  assert.equal(telegramMultipessoaLigado(r), false);
});

test("alvoDaPessoa desligado: a regra de hoje (dono com Telegram vai ao dono; o resto, nada)", () => {
  const r = raiz({ modulos: {}, pessoas: P });
  assert.deepEqual(["dona", "jo", "lu", "rita", "zé"].map((p) => alvoDaPessoa(r, p)), [{ para: "dono" }, { para: "dono" }, null, null, null]);
});

test("alvoDaPessoa ligado: cada um no próprio chat; o dono do bot pelo caminho de hoje", () => {
  const r = raiz({ modulos: LIGADO, pessoas: P });
  assert.deepEqual(["dona", "jo", "lu", "rita"].map((p) => alvoDaPessoa(r, p)),
    [{ para: "dono" }, { pessoa: "jo", chat: 990000000003 }, { pessoa: "lu", chat: 990000000002 }, null]);
});

test("alvoDaConversa: desligado sempre ao dono; ligado só com o chat do cadastro", () => {
  assert.deepEqual(alvoDaConversa(raiz({ modulos: {}, pessoas: P }), "lu", "990000000002"), { para: "dono" });
  const r = raiz({ modulos: LIGADO, pessoas: P });
  for (const chat of ["990000000001", "telegram:990000000001", 990000000001]) assert.deepEqual(alvoDaConversa(r, "dona", chat), { para: "dono" }, String(chat));
  assert.deepEqual(alvoDaConversa(r, "lu", "990000000002"), { pessoa: "lu", chat: 990000000002 });
  assert.deepEqual(alvoDaConversa(r, "lu", "telegram:990000000002"), { pessoa: "lu", chat: 990000000002 });
  assert.equal(alvoDaConversa(r, "lu", "telegram:"), null);
  assert.equal(alvoDaConversa(r, "lu", "990000000003"), null);
  assert.equal(alvoDaConversa(r, "rita", "990000000004"), null);
  assert.equal(alvoDaConversa(raiz({ modulos: LIGADO, pessoasTexto: "{nao" }), "lu", "990000000002"), null);
});

test("enviarAPessoaNoTelegram com saída falsa em estado/: grava a linha e não chama a API", async () => {
  const r = raiz({ modulos: LIGADO, pessoas: P }), chamadas = [];
  await enviarAPessoaNoTelegram(r, { pessoa: "lu", chat: 990000000002 }, "oi", { ambiente: { BRAIN_TELEGRAM_SAIDA: join(r, "estado", "tg.jsonl") }, buscar: async () => chamadas.push(1) });
  assert.equal(chamadas.length, 0);
  assert.deepEqual(lerLinhas(join(r, "estado", "tg.jsonl")).map(({ pessoa, chat, texto }) => ({ pessoa, chat, texto })), [{ pessoa: "lu", chat: 990000000002, texto: "oi" }]);
});

test("enviarAPessoaNoTelegram recusa sem chamar a API: fora de estado/, chat de outro, dono do bot, módulo desligado", async () => {
  const chamadas = [], buscar = async () => chamadas.push(1);
  const r = raiz({ modulos: LIGADO, pessoas: P });
  await assert.rejects(enviarAPessoaNoTelegram(r, { pessoa: "lu", chat: 990000000002 }, "x", { ambiente: { BRAIN_TELEGRAM_SAIDA: join(r, "tg.jsonl") }, buscar }), /fora de estado/);
  await assert.rejects(enviarAPessoaNoTelegram(r, { pessoa: "lu", chat: 990000000003 }, "x", { ambiente: { TELEGRAM_BOT_TOKEN: "t" }, buscar }), /fora do cadastro/);
  await assert.rejects(enviarAPessoaNoTelegram(r, { pessoa: "dona", chat: 990000000001 }, "x", { ambiente: { TELEGRAM_BOT_TOKEN: "t" }, buscar }), /fora do cadastro/);
  await assert.rejects(enviarAPessoaNoTelegram(raiz({ modulos: {}, pessoas: P }), { pessoa: "lu", chat: 990000000002 }, "x", { ambiente: { TELEGRAM_BOT_TOKEN: "t" }, buscar }), /fora do cadastro/);
  assert.equal(chamadas.length, 0);
});

test("enviarAPessoaNoTelegram de verdade: sem token lança; com token manda ao chat da pessoa", async () => {
  const r = raiz({ modulos: LIGADO, pessoas: P }), corpos = [];
  await assert.rejects(enviarAPessoaNoTelegram(r, { pessoa: "lu", chat: 990000000002 }, "x", { ambiente: {} }), /Telegram não configurado/);
  await enviarAPessoaNoTelegram(r, { pessoa: "lu", chat: 990000000002 }, "oi", { ambiente: { TELEGRAM_BOT_TOKEN: "t" }, buscar: async (_u, i) => { corpos.push(JSON.parse(i.body)); return { ok: true, json: async () => ({ result: { message_id: 1 } }) }; } });
  assert.deepEqual(corpos, [{ chat_id: 990000000002, text: "oi" }]);
});
