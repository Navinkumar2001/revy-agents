import { after, test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { destinoDaRotina, enviarForaDaConversa } from "./fora-da-conversa.mjs";

const temporarias = [];
after(() => { for (const r of temporarias) rmSync(r, { recursive: true, force: true }); });

function raiz({ modulos, pessoas }) {
  const r = mkdtempSync(join(tmpdir(), "fora-da-conversa-"));
  temporarias.push(r);
  mkdirSync(join(r, "config"), { recursive: true });
  mkdirSync(join(r, "estado"), { recursive: true });
  writeFileSync(join(r, "config", "cliente.json"), JSON.stringify({ modulos: modulos ?? {} }));
  writeFileSync(join(r, "config", "pessoas.json"), JSON.stringify(pessoas));
  return r;
}

const P = {
  dona: { dono: true, telegram: { id: 990000000001, grupo: -1009900000001, topicos: { rotinas: 2, alertas: 3 } } },
  jo: { dono: true, telegram: { id: 990000000003 } },
  lu: { telegram: { id: 990000000002 } },
  bia: { numero: "+5551900000005" },
};

const envios = () => { const l = []; return { l, enviarAoDono: async (t) => l.push(["dono", t]), enviarPeloZap: async (d, t) => l.push(["zap", d.chat, t]), enviarAPessoa: async (a, t) => l.push(["pessoa", a.pessoa, a.chat, t]) }; };

test("destinoDaRotina desligado: dono com Telegram como hoje; bia pelo WhatsApp só com o canal; lu sem nada (fixa)", () => {
  const est = mkdtempSync(join(tmpdir(), "est-"));
  temporarias.push(est);
  const r = raiz({ modulos: { whatsapp: true }, pessoas: P });
  assert.deepEqual(destinoDaRotina(r, "dona", { estado: est }), { canal: "telegram", destino: { chat: "990000000001" } });
  assert.deepEqual(destinoDaRotina(r, "jo", { estado: est }), { canal: "telegram", destino: { chat: "990000000003" } });
  assert.deepEqual(destinoDaRotina(r, "bia", { estado: est }), { canal: "whatsapp", destino: { chat: "+5551900000005" } });
  assert.deepEqual(destinoDaRotina(r, "lu", { estado: est }), { canal: null, destino: null });
});

test("destinoDaRotina ligado: lu no próprio chat do Telegram, antes do WhatsApp", () => {
  const est = mkdtempSync(join(tmpdir(), "est-"));
  temporarias.push(est);
  const r = raiz({ modulos: { telegramMultipessoa: true, whatsapp: true }, pessoas: { ...P, lu: { ...P.lu, numero: "+5551900000002" } } });
  assert.deepEqual(destinoDaRotina(r, "lu", { estado: est }), { canal: "telegram", destino: { chat: "990000000002" } });
});

test("enviarForaDaConversa desligado: Telegram sempre ao dono, como hoje (fixa)", async () => {
  const e = envios();
  await enviarForaDaConversa(raiz({ modulos: {}, pessoas: P }), { canal: "telegram", pessoa: "lu", destino: { chat: "990000000002" } }, "Não fiz: x.", e);
  assert.deepEqual(e.l, [["dono", "Não fiz: x."]]);
});

test("enviarForaDaConversa ligado: lu no chat dela, a dona pelo caminho de hoje, chat trocado não envia", async () => {
  const r = raiz({ modulos: { telegramMultipessoa: true }, pessoas: P }), e = envios();
  await enviarForaDaConversa(r, { canal: "telegram", pessoa: "lu", destino: { chat: "990000000002" } }, "a", e);
  await enviarForaDaConversa(r, { canal: "telegram", pessoa: "dona", destino: { chat: "990000000001" } }, "b", e);
  await assert.rejects(enviarForaDaConversa(r, { canal: "telegram", pessoa: "lu", destino: { chat: "990000000003" } }, "c", e), /fora do cadastro/);
  assert.deepEqual(e.l, [["pessoa", "lu", 990000000002, "a"], ["dono", "b"]]);
});

test("enviarForaDaConversa ligado: o 'Não fiz' do dono chega com o chat em qualquer forma (só dígitos ou telegram:<id>)", async () => {
  const r = raiz({ modulos: { telegramMultipessoa: true }, pessoas: P }), e = envios();
  await enviarForaDaConversa(r, { canal: "telegram", pessoa: "dona", destino: { chat: "telegram:990000000001" } }, "a", e);
  await enviarForaDaConversa(r, { canal: "telegram", pessoa: "dona", destino: { chat: "990000000001" } }, "b", e);
  assert.deepEqual(e.l, [["dono", "a"], ["dono", "b"]]);
});

test("enviarForaDaConversa no WhatsApp: pelo destino da conversa (fixa)", async () => {
  const e = envios();
  await enviarForaDaConversa(raiz({ modulos: {}, pessoas: P }), { canal: "whatsapp", pessoa: "bia", destino: { chat: "+5551900000005" } }, "a", e);
  assert.deepEqual(e.l, [["zap", "+5551900000005", "a"]]);
});
