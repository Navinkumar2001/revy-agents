import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdtempSync, writeFileSync } from "node:fs";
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
