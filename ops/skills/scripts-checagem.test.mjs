import { test } from "node:test";
import assert from "node:assert/strict";
import { checarCodigo, montarPrompt, revisarCodigo, checarProposta, chamarDeepSeek, chamarOpenCodeGo } from "./scripts-checagem.mjs";

const bom = `const { entrada, responder } = await import(process.argv[2]);\nresponder({ soma: entrada.a + entrada.b });`;
const ruins = [
  `import http from "http";`, `import x from 'node:https';`, `import "net";`, `const m = await import("node:child_process");`,
  `const r = require("vm");`, `const r = require(nome);`, `import { createRequire } from "module"; createRequire(import.meta.url)("fs");`,
  `import dns from "dns/promises";`, `await fetch("http://x");`, `new WebSocket("ws://x")`, `new XMLHttpRequest()`, `new EventSource("u")`,
  `const k = process.env.KEY;`, `process["env"]`, `process.binding("fs")`, `eval("1")`, `new Function("return 1")`, `Function("return 1")()`,
  `await import(outro);`, `await import("fs");`,
  `globalThis["fe" + "tch"]("http://x")`, `process.getBuiltinModule("node:" + "net")`, `process.argv[2] = "node:net"`,
  `[].constructor.constructor("return 1")()`, `import * as m from "node:module";`,
];

test("código limpo passa nos níveis 1 e 2", () => {
  assert.deepEqual(checarCodigo(bom, { nivel: 1 }), { ok: true, problemas: [] });
  assert.equal(checarCodigo(bom + `\nawait ponte("t", {})`, { nivel: 2 }).ok, true);
});

test("cada construção proibida é recusada nos níveis 1 e 2", () => {
  for (const c of ruins) for (const nivel of [1, 2]) {
    const r = checarCodigo(c, { nivel });
    assert.equal(r.ok, false, c);
    assert.ok(r.problemas.length > 0);
  }
});

test("nível 1 recusa ponte, nível 2 aceita", () => {
  const c = `const { ponte } = await import(process.argv[2]); await ponte("a", {});`;
  assert.equal(checarCodigo(c, { nivel: 1 }).ok, false);
  assert.equal(checarCodigo(c, { nivel: 2 }).ok, true);
});

test("nível 3: só avisa sobre rede e processo, mas exige tratar ensaio()", () => {
  const r = checarCodigo(`import cp from "node:child_process"; if (await ensaio()) responder({}); fetch("x")`, { nivel: 3 });
  assert.equal(r.ok, true);
  assert.ok(r.avisos.length >= 2);
  const sem = checarCodigo(`fetch("x")`, { nivel: 3 });
  assert.equal(sem.ok, false);
  assert.match(sem.problemas[0], /ensaio/);
});

test("revisão: aprovar, não aprovar, cerca de código e texto solto", async () => {
  const rev = (resp) => revisarCodigo({ codigo: bom, skillMd: "soma", nivel: 1, chamarModelo: async () => resp });
  assert.deepEqual(await rev('{"recomendacao":"aprovar","parecer":"ok"}'), { recomendacao: "aprovar", parecer: "ok" });
  assert.equal((await rev('```json\n{"recomendacao":"nao aprovar","parecer":"lê arquivo"}\n```')).recomendacao, "não aprovar");
  assert.equal((await rev('Segue: {"recomendacao":"aprovar","parecer":"ok"} fim')).recomendacao, "aprovar");
});

test("revisão: resposta ilegível ou erro do modelo vira não aprovar", async () => {
  for (const chamarModelo of [async () => "talvez", async () => '{"recomendacao":"sim","parecer":"x"}', async () => { throw new Error("caiu"); }]) {
    const r = await revisarCodigo({ codigo: bom, skillMd: "", nivel: 1, chamarModelo });
    assert.equal(r.recomendacao, "não aprovar");
    assert.match(r.parecer, /falhou/);
  }
});

test("o prompt leva a lista, o SKILL.md e o código", async () => {
  let visto;
  await revisarCodigo({ codigo: "CODIGO_X", skillMd: "SKILL_Y", nivel: 2, chamarModelo: async (p) => (visto = p, "") });
  for (const t of ["rede", "arquivo fora da pasta", "processo", "segredo", "laço infinito", "SKILL_Y", "CODIGO_X"]) assert.ok(visto.includes(t), t);
});

test("proposta: para na primeira etapa que falha", async () => {
  const chamado = [];
  const rodarTestes = async () => (chamado.push("t"), { ok: true });
  const chamarModelo = async () => (chamado.push("m"), '{"recomendacao":"aprovar","parecer":"ok"}');
  const base = { codigo: bom, casos: [], skillMd: "", nivel: 1, rodarTestes, chamarModelo };

  const a = await checarProposta({ ...base, codigo: "eval('1')" });
  assert.equal(a.ok, false); assert.equal(a.etapa, "código"); assert.deepEqual(chamado, []);

  const b = await checarProposta({ ...base, rodarTestes: async () => (chamado.push("t"), { ok: false, saida: "quebrou" }) });
  assert.equal(b.etapa, "testes"); assert.match(b.problemas[0], /quebrou/); assert.deepEqual(chamado, ["t"]);

  chamado.length = 0;
  const c = await checarProposta({ ...base, chamarModelo: async () => '{"recomendacao":"não aprovar","parecer":"rede"}' });
  assert.equal(c.ok, false); assert.equal(c.etapa, "revisão"); assert.equal(c.parecer, "rede");

  const d = await checarProposta(base);
  assert.equal(d.ok, true); assert.equal(d.recomendacao, "aprovar"); assert.deepEqual(d.problemas, []);
});

test("chamarDeepSeek: monta a chamada, lê o texto e falha em status ruim", async () => {
  let visto;
  const buscar = async (url, op) => (visto = { url, op }, { status: 200, json: async () => ({ choices: [{ message: { content: "oi" } }] }) });
  assert.equal(await chamarDeepSeek("p", { chave: "k", buscar }), "oi");
  assert.equal(visto.url, "https://api.deepseek.com/chat/completions");
  assert.equal(visto.op.headers.Authorization, "Bearer k");
  await assert.rejects(chamarDeepSeek("p", { chave: "k", buscar: async () => ({ status: 402 }) }), /402/);
  await assert.rejects(chamarDeepSeek("p", { chave: "" }), /DEEPSEEK_API_KEY/);
});

test("chamarOpenCodeGo: manda a sessão, lê o texto e falha sem chave", async () => {
  let pedido;
  const buscar = async (url, op) => { pedido = { url, op }; return { status: 200, json: async () => ({ choices: [{ message: { content: "oi" } }] }) }; };
  assert.equal(await chamarOpenCodeGo("p", { chave: "k", buscar }), "oi");
  assert.equal(pedido.url, "https://opencode.ai/zen/go/v1/chat/completions");
  assert.match(pedido.op.headers["x-opencode-session"], /^revisao-/);
  await assert.rejects(chamarOpenCodeGo("p", { chave: "k", buscar: async () => ({ status: 429 }) }), /429/);
  await assert.rejects(chamarOpenCodeGo("p", { chave: "" }), /OPENCODE_API_KEY/);
});

test("revisão: lê resumo e riscos quando vêm, e segue sem eles quando não vêm", async () => {
  const com = JSON.stringify({ recomendacao: "aprovar", parecer: "ok", resumo: "Soma as horas do mês.", riscos: ["Grava na planilha errada.", "", 7, "Usa a chave do Drive."] });
  const r = await revisarCodigo({ codigo: "x", skillMd: "y", nivel: 3, chamarModelo: async () => com });
  assert.equal(r.resumo, "Soma as horas do mês.");
  assert.deepEqual(r.riscos, ["Grava na planilha errada.", "Usa a chave do Drive."]);
  const sem = await revisarCodigo({ codigo: "x", skillMd: "y", nivel: 3, chamarModelo: async () => '{"recomendacao":"aprovar","parecer":"ok"}' });
  assert.equal(sem.recomendacao, "aprovar");
  assert.ok(!("resumo" in sem) && !("riscos" in sem));
  const muitos = await revisarCodigo({ codigo: "x", skillMd: "y", nivel: 3, chamarModelo: async () => JSON.stringify({ recomendacao: "aprovar", parecer: "ok", riscos: ["a", "b", "c", "d", "e", "f", "g"] }) });
  assert.equal(muitos.riscos.length, 5);
});

test("o parecer sai no idioma de quem aprova; a recomendação continua a palavra que o código lê", async () => {
  const pedido = { codigo: bom, skillMd: "x", nivel: 1 };
  assert.match(montarPrompt(pedido), /"texto curto em português, citando/);
  const en = montarPrompt(pedido, "en");
  assert.match(en, /"texto curto em inglês, citando/); assert.match(en, /"recomendacao":"aprovar"\|"não aprovar"/); assert.match(en, /"resumo" e "riscos" também em inglês/);
  let visto = "";
  const r = await revisarCodigo({ ...pedido, idioma: "en", chamarModelo: async (p) => { visto = p; throw new Error("offline"); } });
  assert.equal(visto, en);
  assert.deepEqual(r, { recomendacao: "não aprovar", parecer: "The automatic review failed (offline). Without an opinion, the proposal doesn't go on." });
});
