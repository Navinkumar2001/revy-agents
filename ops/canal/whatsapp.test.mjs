import { after, test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { anotarNumero, enviarWhatsapp, formasDoNumero, numeroParaEnvio, whatsappAtivo } from "./whatsapp.mjs";

const temporarias = [];
after(() => { for (const r of temporarias) rmSync(r, { recursive: true, force: true }); });

function raiz({ modulos, pessoas, pessoasTexto } = {}) {
  const r = mkdtempSync(join(tmpdir(), "whatsapp-"));
  temporarias.push(r);
  mkdirSync(join(r, "config"), { recursive: true });
  writeFileSync(join(r, "config", "cliente.json"), JSON.stringify({ modulos: modulos ?? {} }));
  if (pessoasTexto !== undefined) writeFileSync(join(r, "config", "pessoas.json"), pessoasTexto);
  else if (pessoas !== undefined) writeFileSync(join(r, "config", "pessoas.json"), JSON.stringify(pessoas));
  return r;
}

const lerLinhas = (arquivo) => readFileSync(arquivo, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));

const pessoas = { ana: { numero: "+5551900000001" }, bia: { numero: "+5551900000002" } };
const pasta = (t) => { const d = mkdtempSync(join(tmpdir(), "numero-")); t.after(() => rmSync(d, { recursive: true, force: true })); return d; };

test("sem anotação, o envio vai para o número do cadastro", (t) => {
  assert.equal(numeroParaEnvio(pasta(t), "+5551900000001"), "+5551900000001");
});

test("conta antiga chega sem o nono dígito: a forma que chegou passa a ser a do envio", (t) => {
  const estado = pasta(t);
  assert.equal(anotarNumero(estado, pessoas, "+555100000001"), true);
  assert.equal(numeroParaEnvio(estado, "+5551900000001"), "+555100000001");
  assert.equal(anotarNumero(estado, pessoas, "+555100000001"), false);
});

test("a forma do cadastro também vale e desfaz uma anotação antiga", (t) => {
  const estado = pasta(t);
  anotarNumero(estado, pessoas, "+555100000001");
  assert.equal(anotarNumero(estado, pessoas, "+5551900000001"), true);
  assert.equal(numeroParaEnvio(estado, "+5551900000001"), "+5551900000001");
});

test("remetente fora do cadastro, vazio ou de outro formato não anota nada", (t) => {
  const estado = pasta(t);
  for (const r of ["+555100000003", "", null, "555100000001@s.whatsapp.net"]) assert.equal(anotarNumero(estado, pessoas, r), false);
  assert.equal(numeroParaEnvio(estado, "+5551900000001"), "+5551900000001");
});

test("formasDoNumero: celular com 9 dá as duas formas; fixo e outro país, uma", () => {
  assert.deepEqual(formasDoNumero("+5551900000001"), ["+5551900000001", "+555100000001"]);
  assert.deepEqual(formasDoNumero("+555133330001"), ["+555133330001"]);
});

test("whatsappAtivo: desligado com número, ligado sem número, registro ilegível: falso", () => {
  assert.equal(whatsappAtivo(raiz({ modulos: {}, pessoas: { ana: { numero: "+5551900000002" } } })), false);
  assert.equal(whatsappAtivo(raiz({ modulos: { whatsapp: true }, pessoas: { ana: { dono: true, telegram: { id: 1 } } } })), false);
  assert.equal(whatsappAtivo(raiz({ modulos: { whatsapp: true }, pessoasTexto: "{nao" })), false);
});

test("whatsappAtivo: ligado e uma pessoa com número; lê a cada chamada", () => {
  const r = raiz({ modulos: { whatsapp: true }, pessoas: { ana: { numero: "+5551900000002" } } });
  assert.equal(whatsappAtivo(r), true);
  writeFileSync(join(r, "config", "cliente.json"), JSON.stringify({ modulos: {} }));
  assert.equal(whatsappAtivo(r), false);
});

test("enviarWhatsapp com saída falsa em estado/: grava a linha e não chama o gateway", async () => {
  const r = raiz({}), chamadas = [];
  await enviarWhatsapp({ chat: "+5551900000002" }, "oi", { raiz: r, env: { BRAIN_WHATSAPP_SAIDA: join(r, "estado", "zap.jsonl") }, executar: (...a) => chamadas.push(a) });
  assert.equal(chamadas.length, 0);
  assert.deepEqual(lerLinhas(join(r, "estado", "zap.jsonl")).map(({ chat, texto }) => ({ chat, texto })), [{ chat: "+5551900000002", texto: "oi" }]);
});

test("enviarWhatsapp com saída fora de estado/: lança e não chama o gateway", async () => {
  const r = raiz({}), chamadas = [];
  await assert.rejects(enviarWhatsapp({ chat: "+5551900000002" }, "oi", { raiz: r, env: { BRAIN_WHATSAPP_SAIDA: join(r, "zap.jsonl") }, executar: (...a) => chamadas.push(a) }), /fora de estado/);
  assert.equal(chamadas.length, 0);
});

test("enviarWhatsapp sem saída falsa: message send pelo gateway.sh, sem regerar a config", async () => {
  let args, opcoes;
  await enviarWhatsapp({ chat: "+5551900000002", conta: "default" }, "oi", { raiz: raiz({}), env: {}, executar: (_c, a, o, cb) => { args = a; opcoes = o; cb(null); } });
  assert.deepEqual(args.slice(1), ["message", "send", "--channel", "whatsapp", "--target", "+5551900000002", "--message", "oi", "--account", "default"]);
  assert.equal(opcoes.env.BRAIN_CONFIG_GERAR, "0");
});
