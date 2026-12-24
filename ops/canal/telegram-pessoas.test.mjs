import { after, test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { alvoDaConversa, alvoDaPessoa, contaDaEntrada, enviarAPessoaNoTelegram, enviarPeloBotDoAgente, telegramMultipessoaLigado } from "./telegram-pessoas.mjs";

const temporarias = [];
after(() => { for (const r of temporarias) rmSync(r, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }); });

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

// ---- Agentes nos canais: o bot do agente ----

const TOKEN_BOT = "123456789:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
function raizComBot({ modulos = { telegramAgentes: true }, env = `TELEGRAM_BOT_TOKEN_FINANCAS=${TOKEN_BOT}\n`, pessoas = { ...P, lu: { ...P.lu, agentes: ["financas"] } } } = {}) {
  const r = raiz({ modulos, pessoas });
  writeFileSync(join(r, "config", "agentes.json"), JSON.stringify({ agentes: {
    financas: { nome: "Finanças", personagem: "revy", faz: "x", instrucoes: "", modelo: "openclaw", contas: "todas", telegram: { usuario: "financas_bot", id: 7000000001 } },
    vendas: { nome: "Vendas", personagem: "revy", faz: "x", instrucoes: "", modelo: "openclaw", contas: "todas" },
  } }));
  if (env !== null) writeFileSync(join(r, ".env"), env);
  return r;
}

test("contaDaEntrada: a conta do bot só para entrada de agente com bot e o módulo ligado", () => {
  const r = raizComBot();
  assert.equal(contaDaEntrada(r, "lu--financas"), "agente-financas");
  assert.equal(contaDaEntrada(r, "dona--financas"), "agente-financas");
  assert.equal(contaDaEntrada(r, "dona"), null);
  assert.equal(contaDaEntrada(r, "dona--vendas"), null);
  assert.equal(contaDaEntrada(r, "dona--nenhum"), null);
  assert.equal(contaDaEntrada(r, undefined), null);
  assert.equal(contaDaEntrada(raizComBot({ modulos: {} }), "lu--financas"), null);
  assert.equal(contaDaEntrada(join(r, "nao-existe"), "lu--financas"), null);
});

test("contaDaEntrada segue a config (agentesComBot): sem token, bot repetido, sem acesso ou sem dono com Telegram, null", () => {
  // token fora do .env: a config não tem a conta
  assert.equal(contaDaEntrada(raizComBot({ env: null }), "dona--financas"), null);
  assert.equal(contaDaEntrada(raizComBot({ env: `TELEGRAM_BOT_TOKEN_FINANCAS=\n` }), "dona--financas"), null);
  // lu sem acesso ao agente: sem binding para ela
  assert.equal(contaDaEntrada(raizComBot({ pessoas: P }), "lu--financas"), null);
  // dono sem Telegram: a config não monta conta de agente
  assert.equal(contaDaEntrada(raizComBot({ pessoas: { dona: { dono: true }, lu: { telegram: { id: 990000000002 }, agentes: ["financas"] } } }), "lu--financas"), null);
  // dois agentes com o mesmo bot: só o primeiro em ordem de id entra
  const r = raizComBot({ env: `TELEGRAM_BOT_TOKEN_FINANCAS=${TOKEN_BOT}\nTELEGRAM_BOT_TOKEN_VENDAS=${TOKEN_BOT}\n` });
  writeFileSync(join(r, "config", "agentes.json"), JSON.stringify({ agentes: {
    financas: { nome: "Finanças", personagem: "revy", faz: "x", instrucoes: "", modelo: "openclaw", contas: "todas", telegram: { usuario: "financas_bot", id: 7000000001 } },
    vendas: { nome: "Vendas", personagem: "revy", faz: "x", instrucoes: "", modelo: "openclaw", contas: "todas", telegram: { usuario: "financas_bot", id: 7000000001 } },
  } }));
  assert.equal(contaDaEntrada(r, "dona--financas"), "agente-financas");
  assert.equal(contaDaEntrada(r, "dona--vendas"), null);
});

test("enviarPeloBotDoAgente com saída falsa: grava a linha com a entrada e não chama a API", async () => {
  const r = raizComBot(), chamadas = [];
  await enviarPeloBotDoAgente(r, { entrada: "lu--financas", chat: "990000000002" }, "oi", { ambiente: { BRAIN_TELEGRAM_SAIDA: join(r, "estado", "tg.jsonl") }, buscar: async () => chamadas.push(1) });
  assert.equal(chamadas.length, 0);
  assert.deepEqual(lerLinhas(join(r, "estado", "tg.jsonl")).map(({ pessoa, entrada, chat, texto }) => ({ pessoa, entrada, chat, texto })), [{ pessoa: "lu", entrada: "lu--financas", chat: 990000000002, texto: "oi" }]);
});

test("enviarPeloBotDoAgente de verdade: usa o token do bot do agente, nunca o da Revy, e o erro não leva o token", async () => {
  const r = raizComBot(), urls = [], corpos = [];
  const ok = async (u, i) => { urls.push(u); corpos.push(JSON.parse(i.body)); return { ok: true, json: async () => ({ result: { message_id: 1 } }) }; };
  await enviarPeloBotDoAgente(r, { entrada: "dona--financas", chat: 990000000001 }, "oi", { ambiente: { TELEGRAM_BOT_TOKEN: "999:REVY" }, buscar: ok });
  assert.equal(urls.length, 1);
  assert.ok(urls[0].includes(`/bot${TOKEN_BOT}/`));
  assert.ok(!urls[0].includes("REVY"));
  assert.deepEqual(corpos, [{ chat_id: 990000000001, text: "oi" }]);
  const erro = await enviarPeloBotDoAgente(r, { entrada: "lu--financas", chat: 990000000002 }, "x", { ambiente: {}, buscar: async () => { throw new Error("rede caiu"); } }).catch((e) => e);
  assert.ok(erro instanceof Error);
  assert.ok(!String(erro.message).includes(TOKEN_BOT));
});

test("enviarPeloBotDoAgente recusa sem chamar a API: chat de outro, Revy, agente sem bot, módulo desligado, sem token, saída fora de estado/", async () => {
  const chamadas = [], buscar = async () => { chamadas.push(1); return { ok: true, json: async () => ({ result: { message_id: 1 } }) }; };
  const r = raizComBot();
  await assert.rejects(enviarPeloBotDoAgente(r, { entrada: "lu--financas", chat: 990000000001 }, "x", { ambiente: {}, buscar }), /fora do cadastro/);
  await assert.rejects(enviarPeloBotDoAgente(r, { entrada: "lu--financas", chat: "telegram:990000000002" }, "x", { ambiente: {}, buscar }), /fora do cadastro/);
  await assert.rejects(enviarPeloBotDoAgente(r, { entrada: "rita--financas", chat: 990000000004 }, "x", { ambiente: {}, buscar }), /bot do agente desligado/);
  await assert.rejects(enviarPeloBotDoAgente(r, { entrada: "lu", chat: 990000000002 }, "x", { ambiente: {}, buscar }), /bot do agente/);
  await assert.rejects(enviarPeloBotDoAgente(r, { entrada: "lu--vendas", chat: 990000000002 }, "x", { ambiente: {}, buscar }), /bot do agente/);
  await assert.rejects(enviarPeloBotDoAgente(raizComBot({ modulos: {} }), { entrada: "lu--financas", chat: 990000000002 }, "x", { ambiente: {}, buscar }), /bot do agente/);
  await assert.rejects(enviarPeloBotDoAgente(raizComBot({ env: null }), { entrada: "lu--financas", chat: 990000000002 }, "x", { ambiente: { TELEGRAM_BOT_TOKEN: "999:REVY" }, buscar }), /bot do agente desligado/);
  await assert.rejects(enviarPeloBotDoAgente(r, { entrada: "lu--financas", chat: 990000000002 }, "x", { ambiente: { BRAIN_TELEGRAM_SAIDA: join(r, "tg.jsonl") }, buscar }), /fora de estado/);
  assert.equal(chamadas.length, 0);
});
