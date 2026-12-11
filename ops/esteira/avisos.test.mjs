import test from "node:test";
import assert from "node:assert/strict";
import { criarAvisos, linkDoCard, textoDoAviso } from "./avisos.mjs";

test("linkDoCard usa o domínio sem espaços e em minúsculas; sem domínio dá null", () => {
  assert.equal(linkDoCard("abc", { PAINEL_DOMINIO: " Painel.Exemplo.com.br " }), "https://painel.exemplo.com.br/conversa?abrir=abc");
  assert.equal(linkDoCard("abc", { PAINEL_DOMINIO: "" }), null);
  assert.equal(linkDoCard("a b", { PAINEL_DOMINIO: "p.com" }), "https://p.com/conversa?abrir=a%20b");
});

test("textoDoAviso: uma linha só, motivo cortado em 200 com reticências, link no fim", () => {
  const travou = { estado: "travou", titulo: "Somar", repo: "gacherubini/x", motivo: "a mesma falha 3 vezes" };
  assert.equal(textoDoAviso(travou, { link: null }), "Travou: Somar (gacherubini/x): a mesma falha 3 vezes");
  assert.equal(textoDoAviso({ ...travou, estado: "pr-pronta" }, { link: "https://p.com/c" }), "PR pronta: Somar (gacherubini/x) https://p.com/c");
  const longo = textoDoAviso({ ...travou, motivo: `linha um\n\n  linha   dois ${"x".repeat(400)}` }, {});
  assert.doesNotMatch(longo, /\n/);
  assert.match(longo, /^Travou: Somar \(gacherubini\/x\): linha um linha dois x+…$/);
  assert.equal(longo.split(": ").slice(2).join(": ").length, 201);
  assert.equal(textoDoAviso({ estado: "fazendo", titulo: "t", repo: "r" }, {}), null);
});

test("depois só manda na entrada em pr-pronta ou travou", async () => {
  const enviados = [];
  const a = criarAvisos({ enviarAoDono: async (t) => { enviados.push(t); }, env: { PAINEL_DOMINIO: "p.com" }, segredos: () => [] });
  const card = { estado: "pr-pronta", titulo: "T", repo: "o/r", conversa: "abc" };
  assert.deepEqual(await a.depois({ estado: "fazendo" }, card), { enviado: true });
  assert.deepEqual(enviados, ["PR pronta: T (o/r) https://p.com/conversa?abrir=abc"]);
  assert.deepEqual(await a.depois({ estado: "fazendo" }, { ...card, estado: "travou", motivo: "m" }), { enviado: true });
  assert.deepEqual(await a.depois({ estado: "travou" }, { ...card, estado: "travou", motivo: "outro" }), { enviado: false });
  assert.deepEqual(await a.depois("na-fila", { ...card, estado: "fazendo" }), { enviado: false });
  assert.equal(enviados.length, 2);
  assert.deepEqual(await a.depois("travou", { ...card, estado: "travou", motivo: "outro" }), { enviado: false });
});

test("o motivo sai mascarado e a falha do envio vira { erro } sem lançar", async () => {
  const enviados = [];
  const a = criarAvisos({ enviarAoDono: async (t) => { enviados.push(t); }, env: {}, segredos: () => ["segredo-muito-longo-123"] });
  await a.depois("fazendo", { estado: "travou", titulo: "T", repo: "o/r", motivo: "erro com segredo-muito-longo-123 aqui" });
  assert.ok(!enviados[0].includes("segredo-muito-longo-123"));
  const b = criarAvisos({ enviarAoDono: async () => { throw new Error("Telegram não configurado"); }, env: {}, segredos: () => [] });
  assert.deepEqual(await b.depois("fazendo", { estado: "travou", titulo: "T", repo: "o/r", motivo: "m" }), { erro: "Telegram não configurado" });
});
