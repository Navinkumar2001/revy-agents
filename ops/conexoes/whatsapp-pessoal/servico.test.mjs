import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { conferir, decidir, registroNoBanco } from "../../aprovacao/aprovacao.mjs";
import { lerErros } from "../../comum/erros.mjs";
import { bancoDeTeste, semBanco } from "../../testes/banco-teste.mjs";
import { chamarServico, lerServico, lerSituacoes } from "./comum.mjs";
import { guardaDe } from "./guarda.mjs";
import { criarServico } from "./servico.mjs";

const ANA = "5511988881234@s.whatsapp.net";
const queda = (statusCode) => ({ connection: "close", lastDisconnect: { error: { output: { statusCode } } } });
const esperar = (ms = 20) => new Promise((r) => setTimeout(r, ms));

function workspace() {
  const raiz = mkdtempSync(join(tmpdir(), "wpp-servico-"));
  mkdirSync(join(raiz, "config"));
  writeFileSync(join(raiz, "config", "pessoas.json"), JSON.stringify({ caio: { nome: "Caio", dono: true }, dora: { nome: "Dora" } }));
  writeFileSync(join(raiz, "config", "cliente.json"), JSON.stringify({ modulos: { whatsappPessoal: true } }));
  writeFileSync(join(raiz, "config", "agentes.json"), JSON.stringify({ agentes: { recados: { nome: "Recados", personagem: "agenda", faz: "", instrucoes: "", contas: ["whatsapp"] } } }));
  return raiz;
}

async function montar(t, opcoes = {}) {
  const banco = await bancoDeTeste(t, { migrado: true }), raiz = workspace(), pasta = join(raiz, "fora-do-workspace");
  const sockets = [];
  const abrirSocket = async (dir) => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "creds.json"), "{}");
    const s = { ev: new EventEmitter(), user: { id: "5511900000001:3@s.whatsapp.net" }, mandou: [], end() {}, async logout() {}, async sendMessage(...a) { s.mandou.push(a); return { key: { id: "E1" } }; } };
    sockets.push(s);
    return s;
  };
  let encerrou = 0;
  const servico = criarServico({ raiz, pasta, abrirBanco: async () => banco, abrirSocket, ociosoMs: 50, aoEncerrar: () => encerrou++, ...opcoes });
  await servico.iniciar();
  t.after(() => servico.encerrar());
  const pedir = (rota, dados) => chamarServico(pasta, rota, dados, { prazoMs: 5000 });
  const ligar = async () => {
    await pedir("/conectar", { pessoa: "caio" });
    sockets.at(-1).ev.emit("connection.update", { qr: "QR-1" });
    await esperar();
    assert.equal((await pedir("/estado", { pessoa: "caio" })).qr, "QR-1");
    sockets.at(-1).ev.emit("connection.update", { connection: "open" });
    await esperar();
  };
  return { banco, raiz, pasta, sockets, servico, pedir, ligar, encerrou: () => encerrou };
}

test("só com o token, só o dono, e o QR não sai para quem não é a pessoa", { skip: semBanco }, async (t) => {
  const { pasta, pedir } = await montar(t);
  const s = lerServico(pasta);
  const semToken = await fetch(`http://127.0.0.1:${s.porta}/estado`, { method: "POST", body: "{}" });
  assert.equal(semToken.status, 401);
  const errado = await fetch(`http://127.0.0.1:${s.porta}/estado`, { method: "POST", headers: { authorization: `Bearer ${"0".repeat(64)}` }, body: "{}" });
  assert.equal(errado.status, 401);
  await assert.rejects(pedir("/conectar", { pessoa: "dora" }), { status: 403 });
  await assert.rejects(pedir("/estado", { pessoa: "../caio" }), { status: 403 });
  if (process.platform !== "win32") assert.equal(statSync(join(pasta, "servico.json")).mode & 0o777, 0o600);
});

test("conectar: QR, ligada com o final do número, e a situação fica no workspace sem o número inteiro", { skip: semBanco }, async (t) => {
  const { raiz, pedir, ligar } = await montar(t);
  await ligar();
  assert.deepEqual(await pedir("/estado", { pessoa: "caio" }), { estado: "ligada", qr: null, final: "0001" });
  assert.equal(lerSituacoes(raiz).caio.final, "0001");
  assert.equal(readFileSync(join(raiz, "estado", "whatsapp-pessoal.json"), "utf8").includes("5511900000001"), false);
});

test("enviar só com o sim, pela sessão da pessoa, e o mesmo sim não manda de novo", { skip: semBanco }, async (t) => {
  const { banco, pedir, ligar, sockets } = await montar(t);
  await ligar();
  const g = guardaDe(banco, "caio");
  await g.guardarMensagens("5511900000001", [{ conversa: { id: ANA, lid: null }, grupo: false, id: "M", deMim: false, autor: { id: ANA, lid: null }, apelido: "Ana", quando: Date.now() - 1000, tipo: "texto", texto: "oi" }]);
  await assert.rejects(pedir("/enviar", { pessoa: "caio", conversa: ANA, texto: "chego já" }), { status: 403 });
  const registro = registroNoBanco(async () => banco);
  const chamada = { agente: "caio--recados", chave: "k", toolName: "whatsapp_caio__acao_enviar_mensagem", params: { conversa: ANA, texto: "chego já" } };
  const { aprovacao } = await conferir(registro, chamada);
  await decidir(registro, { id: aprovacao.id, pessoa: "caio", decisao: "aceitar" });
  assert.equal((await conferir(registro, chamada)).passa, true);
  assert.deepEqual(await pedir("/enviar", { pessoa: "caio", conversa: ANA, texto: "chego já" }), { enviada: true });
  assert.deepEqual(sockets.at(-1).mandou, [[ANA, { text: "chego já", linkPreview: null }, {}]]);
  await assert.rejects(pedir("/enviar", { pessoa: "caio", conversa: ANA, texto: "chego já" }), { status: 403 });
  assert.equal((await banco.consultar("select enviada from whatsapp_pessoal_envios")).rows[0].enviada, true);
});

test("deslogado no celular: para, apaga a sessão, avisa no painel e a conta fica deslogada", { skip: semBanco }, async (t) => {
  const { raiz, pasta, pedir, ligar, sockets } = await montar(t);
  await ligar();
  sockets.at(-1).ev.emit("connection.update", queda(401));
  await esperar();
  assert.equal((await pedir("/estado", { pessoa: "caio" })).estado, "deslogada");
  assert.equal(lerSituacoes(raiz).caio.situacao, "deslogada");
  assert.equal(existsSync(join(pasta, "sessoes", "caio")), false);
  assert.match(lerErros(raiz).map((e) => e.frase).join(), /desconectado no celular/);
  assert.equal(sockets.length, 1);
});

test("desconectar tira a conta; sem ninguém conectado o serviço sai sozinho e leva o servico.json", { skip: semBanco }, async (t) => {
  const { raiz, pasta, pedir, ligar, servico, encerrou } = await montar(t);
  await ligar();
  await pedir("/desconectar", { pessoa: "caio" });
  assert.deepEqual(lerSituacoes(raiz), {});
  servico.conferirOcio();
  await esperar(80);
  servico.conferirOcio();
  await esperar(50);
  assert.equal(encerrou(), 1);
  assert.equal(existsSync(join(pasta, "servico.json")), false);
});
