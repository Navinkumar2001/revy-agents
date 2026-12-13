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

test("domínio com esquema e barra final vira só o host", () => {
  assert.equal(linkDoCard("abc", { PAINEL_DOMINIO: "https://X.com/" }), "https://x.com/conversa?abrir=abc");
});

test("só o motivo é mascarado, antes de cortar; título e link sobrevivem", async () => {
  const segredo = "sk-ant-abcdefghijklmnopqrstuvwxyz0123456789";
  const enviados = [];
  const a = criarAvisos({ enviarAoDono: async (t) => { enviados.push(t); }, env: { PAINEL_DOMINIO: "p.com" }, segredos: () => [segredo] });
  await a.depois("fazendo", { estado: "travou", titulo: "Título", repo: "o/r", conversa: "abc", motivo: `falhou com ${segredo} aqui` });
  assert.ok(!enviados[0].includes(segredo));
  assert.ok(enviados[0].startsWith("Travou: Título (o/r): falhou com "));
  assert.ok(enviados[0].endsWith("https://p.com/conversa?abrir=abc"));
  // O segredo começa no caractere 190: cortar antes de mascarar deixaria 10 caracteres dele no aviso.
  const meio = `${"a ".repeat(95)}${segredo} ${"b ".repeat(30)}`;
  await a.depois("fazendo", { estado: "travou", titulo: "T", repo: "o/r", motivo: meio });
  assert.match(enviados[1], /…$/, "o corte aconteceu");
  for (let n = 6; n <= segredo.length; n++) assert.ok(!enviados[1].includes(segredo.slice(0, n)), `prefixo de ${n} caracteres sobrou`);
});

test("segredo achado só pelo padrão (sem lista literal): o motivo some, título e link ficam", async () => {
  const chave = "sk-ant-api03-ZXCVBNMASDFGHJKLQWERTYUIOP1234567890abcd";
  const enviados = [];
  const a = criarAvisos({ enviarAoDono: async (t) => { enviados.push(t); }, env: { PAINEL_DOMINIO: "p.com" }, segredos: () => [] });
  await a.depois("fazendo", { estado: "travou", titulo: "Título", repo: "o/r", conversa: "abc", motivo: `deu erro com a chave ${chave}` });
  assert.ok(!enviados[0].includes(chave) && !enviados[0].includes("sk-ant"));
  assert.ok(enviados[0].startsWith("Travou: Título (o/r): "));
  assert.ok(enviados[0].endsWith("https://p.com/conversa?abrir=abc"));
});

test("dizer: uma linha com o link do card; segredo mascarado; Telegram fora devolve erro sem lançar", async () => {
  const enviados = [];
  const a = criarAvisos({ enviarAoDono: async (t) => { enviados.push(t); }, env: { PAINEL_DOMINIO: "p.com" }, segredos: () => ["segredo-muito-longo-123"] });
  assert.deepEqual(await a.dizer("Está no ar: T\nsegredo-muito-longo-123", "abc"), { enviado: true });
  assert.equal(enviados.length, 1);
  assert.doesNotMatch(enviados[0], /\n|segredo-muito-longo-123/);
  assert.match(enviados[0], /^Está no ar: T .* https:\/\/p\.com\/conversa\?abrir=abc$/);
  const sem = criarAvisos({ enviarAoDono: async (t) => { enviados.push(t); }, env: {}, segredos: () => [] });
  await sem.dizer("Oi", "abc");
  assert.equal(enviados.at(-1), "Oi");
  const fora = criarAvisos({ enviarAoDono: async () => { throw new Error("Telegram não configurado"); }, env: {}, segredos: () => [] });
  assert.deepEqual(await fora.dizer("Oi", "abc"), { erro: "Telegram não configurado" });
});
