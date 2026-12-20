import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { retomarNoCanal, retomarNoWhatsapp } from "./retomar.mjs";

const chave = "agent:ana:whatsapp:direct:+5551900000001";
const pedido = { agente: "ana", chave, canal: "whatsapp", sessao: "s", titulo: "Você quer mandar um e-mail para x?" };

function falso(codigo = 0) {
  const chamadas = [];
  const iniciar = (cmd, args, opcoes) => {
    chamadas.push({ cmd, args, opcoes });
    const filho = new EventEmitter();
    setImmediate(() => filho.emit("close", codigo));
    return filho;
  };
  return { chamadas, iniciar };
}

test("retomarNoWhatsapp entrega a retomada no número da chave, na forma que o estado anotou", async () => {
  const estado = mkdtempSync(join(tmpdir(), "retomar-"));
  writeFileSync(join(estado, "whatsapp-numeros.json"), JSON.stringify({ "+5551900000001": "+555100000001" }));
  const { chamadas, iniciar } = falso();
  await retomarNoWhatsapp("/raiz", pedido, "aceitar", { estado, iniciar });
  const { cmd, args } = chamadas[0];
  assert.equal(cmd, "bash");
  const pos = (f) => args[args.indexOf(f) + 1];
  assert.equal(pos("--reply-channel"), "whatsapp");
  assert.equal(pos("--reply-to"), "+555100000001");
  assert.equal(pos("--session-key"), chave);
  assert.equal(pos("--agent"), "ana");
  assert.equal(pos("--message"), "Aprovado: mandar um e-mail para x. Pode fazer.");
  assert.ok(args.includes("--deliver"));
});

test("retomarNoWhatsapp sem número anotado usa o da chave, e falha com saída diferente de zero", async () => {
  const estado = mkdtempSync(join(tmpdir(), "retomar-"));
  const ok = falso();
  await retomarNoWhatsapp("/raiz", pedido, "recusar", { estado, iniciar: ok.iniciar });
  assert.equal(ok.chamadas[0].args[ok.chamadas[0].args.indexOf("--reply-to") + 1], "+5551900000001");
  await assert.rejects(retomarNoWhatsapp("/raiz", pedido, "aceitar", { estado, iniciar: falso(3).iniciar }), /saiu com 3/);
  await assert.rejects(retomarNoWhatsapp("/raiz", { ...pedido, chave: "agent:ana:main" }, "aceitar", { estado, iniciar: ok.iniciar }), /chave sem número/);
});

test("retomarNoCanal escolhe pelo caminho do pedido: WhatsApp aqui, Telegram pela chave dele", async () => {
  const estado = mkdtempSync(join(tmpdir(), "retomar-"));
  const { chamadas, iniciar } = falso();
  await retomarNoCanal("/raiz", pedido, "aceitar", { estado, iniciar });
  assert.equal(chamadas.length, 1);
  // Chave do Telegram: cai no caminho dele, que recusa chave sem chat antes de iniciar qualquer processo.
  await assert.rejects(retomarNoCanal("/raiz", { ...pedido, canal: "telegram", chave: "agent:ana:main" }, "aceitar", { estado, iniciar }), /chave sem chat do Telegram/);
  assert.equal(chamadas.length, 1);
});

// ---- Agentes nos canais: a retomada sai pelo bot da conversa ----

// A conta do bot segue a config (contaDaEntrada como agentesComBot): dono com Telegram e o token do bot no .env.
function raizComBot({ ligado = true, token = true } = {}) {
  const raiz = mkdtempSync(join(tmpdir(), "retomar-"));
  mkdirSync(join(raiz, "config"), { recursive: true });
  writeFileSync(join(raiz, "config", "cliente.json"), JSON.stringify({ modulos: { telegramAgentes: ligado } }));
  writeFileSync(join(raiz, "config", "pessoas.json"), JSON.stringify({ dono: { dono: true, telegram: { id: 555 } } }));
  if (token) writeFileSync(join(raiz, ".env"), "TELEGRAM_BOT_TOKEN_FINANCAS=123456789:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA\n");
  writeFileSync(join(raiz, "config", "agentes.json"), JSON.stringify({ agentes: {
    financas: { nome: "Finanças", personagem: "revy", faz: "x", instrucoes: "", modelo: "openclaw", contas: "todas", telegram: { usuario: "financas_bot", id: 7000000001 } },
    vendas: { nome: "Vendas", personagem: "revy", faz: "x", instrucoes: "", modelo: "openclaw", contas: "todas" },
  } }));
  return raiz;
}
const doTelegram = (agente) => ({ agente, chave: `agent:${agente}:telegram:direct:555`, canal: "telegram", sessao: "s", titulo: "Você quer mandar um e-mail para x?" });
const valor = (args, f) => (args.includes(f) ? args[args.indexOf(f) + 1] : undefined);

test("retomarNoTelegram: conversa com o bot do agente sai pela conta dele, junto do canal e do chat", async () => {
  const raiz = raizComBot(), { chamadas, iniciar } = falso();
  await retomarNoCanal(raiz, doTelegram("dono--financas"), "aceitar", { iniciar });
  const { args } = chamadas[0];
  assert.equal(valor(args, "--agent"), "dono--financas");
  assert.equal(valor(args, "--session-key"), "agent:dono--financas:telegram:direct:555");
  assert.equal(valor(args, "--reply-channel"), "telegram");
  assert.equal(valor(args, "--reply-account"), "agente-financas");
  assert.equal(valor(args, "--reply-to"), "555");
  assert.ok(args.includes("--deliver"));
});

test("retomarNoTelegram: a Revy segue sem --reply-account, como hoje", async () => {
  const { chamadas, iniciar } = falso();
  await retomarNoCanal(raizComBot(), doTelegram("dono"), "aceitar", { iniciar });
  assert.equal(chamadas.length, 1);
  assert.ok(!chamadas[0].args.includes("--reply-account"));
  assert.equal(valor(chamadas[0].args, "--reply-to"), "555");
});

test("retomarNoTelegram: conversa de bot de agente sem a conta no gateway não sai, nem pelo bot da Revy", async () => {
  const { chamadas, iniciar } = falso();
  // agente sem bot (desconectado), módulo desligado, token fora do .env (a config não tem a conta)
  for (const [raiz, agente] of [[raizComBot(), "dono--vendas"], [raizComBot({ ligado: false }), "dono--financas"], [raizComBot({ token: false }), "dono--financas"]]) {
    await assert.rejects(retomarNoCanal(raiz, doTelegram(agente), "aceitar", { iniciar }), /não sai pelo bot da Revy/);
  }
  // chave do bot de outra entrada que não a do pedido
  await assert.rejects(retomarNoCanal(raizComBot(), { ...doTelegram("dono--financas"), agente: "dono" }, "aceitar", { iniciar }), /não sai pelo bot da Revy/);
  assert.equal(chamadas.length, 0);
});

// Um número por agente: a retomada na conversa com o número do agente sai pela conta dele.
function raizComNumero({ ligado = true } = {}) {
  const raiz = mkdtempSync(join(tmpdir(), "retomar-zap-"));
  mkdirSync(join(raiz, "config"), { recursive: true });
  writeFileSync(join(raiz, "config", "cliente.json"), JSON.stringify({ modulos: {} }));
  writeFileSync(join(raiz, "config", "pessoas.json"), JSON.stringify({ ana: { dono: true, numero: "+5551900000001" } }));
  writeFileSync(join(raiz, "config", "agentes.json"), JSON.stringify({ agentes: { "zq-teste": { nome: "Zq Teste", personagem: "ideias", faz: "", instrucoes: "", contas: [], ...(ligado ? { whatsapp: true } : {}) } } }));
  return raiz;
}
test("retomarNoWhatsapp: conversa com o número de um agente sai com --reply-account dele; fora do gateway ou de outra entrada, não sai", async () => {
  const k = "agent:ana--zq-teste:whatsapp:direct:+5551900000001", estado = mkdtempSync(join(tmpdir(), "retomar-"));
  const { chamadas, iniciar } = falso();
  await retomarNoWhatsapp(raizComNumero(), { ...pedido, agente: "ana--zq-teste", chave: k }, "aceitar", { estado, iniciar });
  const args = chamadas[0].args;
  assert.equal(args[args.indexOf("--reply-account") + 1], "agente-zq-teste");
  await assert.rejects(retomarNoWhatsapp(raizComNumero({ ligado: false }), { ...pedido, agente: "ana--zq-teste", chave: k }, "aceitar", { estado, iniciar }), /não sai pelo número da Revy/);
  await assert.rejects(retomarNoWhatsapp(raizComNumero(), { ...pedido, agente: "ana", chave: k }, "aceitar", { estado, iniciar }), /não sai pelo número da Revy/);
  // a Revy segue sem conta
  await retomarNoWhatsapp(raizComNumero(), pedido, "aceitar", { estado, iniciar });
  assert.equal(chamadas.length, 2);
  assert.ok(!chamadas[1].args.includes("--reply-account"));
});
