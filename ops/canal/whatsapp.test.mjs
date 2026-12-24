import { after, test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { anotarNumero, CONTA_PADRAO, contaDoZap, contaDoZapDaEntrada, contasDeAgente, enviarWhatsapp, formasDoNumero, numeroParaEnvio, whatsappAtivo, whatsappDoAgente, whatsappLigado, zapNaFicha } from "./whatsapp.mjs";

const temporarias = [];
after(() => { for (const r of temporarias) rmSync(r, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }); });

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
const pasta = (t) => { const d = mkdtempSync(join(tmpdir(), "numero-")); t.after(() => rmSync(d, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 })); return d; };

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
  assert.deepEqual(formasDoNumero("+555130000001"), ["+555130000001"]);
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

// ---- Um número por agente: a conta agente-<id>, com um agente de id inventado ----
const AG = "zq-teste";
const ficha = (extra = {}) => ({ nome: "Zq Teste", personagem: "ideias", faz: "", instrucoes: "", contas: [], whatsapp: true, ...extra });
function raizComAgentes({ modulos = {}, pessoas, agentes }) {
  const r = raiz({ modulos, pessoas });
  writeFileSync(join(r, "config", "agentes.json"), JSON.stringify({ agentes }));
  return r;
}

test("contaDoZap: a Revy fica na conta padrão de sempre; outro agente ganha agente-<id>", () => {
  assert.equal(contaDoZap("revy"), CONTA_PADRAO);
  assert.equal(CONTA_PADRAO, "default");
  assert.equal(contaDoZap(AG), `agente-${AG}`);
});

test("zapNaFicha: só whatsapp === true, e nunca em agente de esteira ou de prospecção", () => {
  assert.equal(zapNaFicha(ficha()), true);
  for (const f of [ficha({ whatsapp: false }), ficha({ whatsapp: "sim" }), ficha({ whatsapp: undefined }), ficha({ esteira: {} }), ficha({ prospeccao: {} }), null]) assert.equal(zapNaFicha(f), false, JSON.stringify(f));
});

test("contasDeAgente: o dono primeiro e quem usa o agente com número; sem dono ou sem número, nada", () => {
  const pessoas = { ana: { numero: "+5511900000002", agentes: [AG] }, beto: { numero: "+5521900000003" }, dono: { dono: true, numero: "+5551900000001" } };
  assert.deepEqual(contasDeAgente(pessoas, { revy: {}, [AG]: ficha(), outro: ficha({ whatsapp: false }), __donas: {} }), [{ agente: AG, conta: `agente-${AG}`, usam: ["dono", "ana"] }]);
  assert.deepEqual(contasDeAgente({ ana: { numero: "+5511900000002", agentes: "todos" } }, { [AG]: ficha() }), []);
  assert.deepEqual(contasDeAgente({ dono: { dono: true } }, { [AG]: ficha() }), []);
  // a ficha da Revy com whatsapp escrito à mão não vira conta de agente
  assert.deepEqual(contasDeAgente(pessoas, { revy: ficha() }), []);
});

test("whatsappDoAgente e whatsappLigado: a Revy pelo módulo, o agente pela ficha; um não liga o outro", () => {
  const pessoas = { dono: { dono: true, numero: "+5551900000001" } };
  const soAgente = raizComAgentes({ pessoas, agentes: { [AG]: ficha() } });
  assert.equal(whatsappDoAgente(soAgente, AG), true);
  assert.equal(whatsappDoAgente(soAgente, "revy"), false);
  assert.equal(whatsappAtivo(soAgente), false);
  assert.equal(whatsappLigado(soAgente), true);
  const soRevy = raizComAgentes({ modulos: { whatsapp: true }, pessoas, agentes: { [AG]: ficha({ whatsapp: undefined }) } });
  assert.equal(whatsappDoAgente(soRevy, "revy"), true);
  assert.equal(whatsappDoAgente(soRevy, AG), false);
  assert.equal(whatsappLigado(soRevy), true);
  const nada = raizComAgentes({ pessoas, agentes: { [AG]: ficha({ esteira: {} }) } });
  assert.equal(whatsappLigado(nada), false);
  assert.equal(whatsappDoAgente(nada, AG), false);
});

test("contaDoZapDaEntrada: só pessoa--agente com a conta no gateway e que a pessoa usa; a Revy e o resto, null", () => {
  const pessoas = { dono: { dono: true, numero: "+5551900000001" }, ana: { numero: "+5511900000002" } };
  const r = raizComAgentes({ modulos: { whatsapp: true }, pessoas, agentes: { [AG]: ficha() } });
  assert.equal(contaDoZapDaEntrada(r, `dono--${AG}`), `agente-${AG}`);
  for (const e of ["dono", `ana--${AG}`, "dono--sumido", "", undefined, `dono--revy`]) assert.equal(contaDoZapDaEntrada(r, e), null, String(e));
  writeFileSync(join(r, "config", "agentes.json"), "{quebrado");
  assert.equal(contaDoZapDaEntrada(r, `dono--${AG}`), null);
});

test("enviarWhatsapp com a conta do agente: --account vai junto", async () => {
  let args;
  await enviarWhatsapp({ chat: "+5551900000002", conta: `agente-${AG}` }, "oi", { raiz: raiz({}), env: {}, executar: (_c, a, _o, cb) => { args = a; cb(null); } });
  assert.deepEqual(args.slice(-2), ["--account", `agente-${AG}`]);
});
