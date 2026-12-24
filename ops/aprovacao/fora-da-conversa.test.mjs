import { after, test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { destinoDaRotina, destinoEhDaPessoa, entradaDoBotDaChave, enviarForaDaConversa } from "./fora-da-conversa.mjs";

const temporarias = [];
after(() => { for (const r of temporarias) rmSync(r, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }); });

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

// ---- Agentes nos canais: conversa com o bot de um agente ----

// A conta do bot segue a config: lu usa o agente e o token está no .env.
function raizComBot({ modulos = { telegramAgentes: true } } = {}) {
  const r = raiz({ modulos, pessoas: { ...P, lu: { ...P.lu, agentes: ["financas"] } } });
  writeFileSync(join(r, "config", "agentes.json"), JSON.stringify({ agentes: { financas: { nome: "Finanças", personagem: "revy", faz: "x", instrucoes: "", modelo: "openclaw", contas: "todas", telegram: { usuario: "financas_bot", id: 7000000001 } } } }));
  writeFileSync(join(r, ".env"), "TELEGRAM_BOT_TOKEN_FINANCAS=123456789:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA\n");
  return r;
}
const comBot = () => { const e = envios(); return { ...e, enviarPeloBot: async (a, t) => e.l.push(["bot", a.entrada, a.chat, t]) }; };

test("enviarForaDaConversa com a entrada do agente: sai pelo bot dele, para o colaborador e para o dono, sem telegramMultipessoa", async () => {
  const r = raizComBot(), e = comBot();
  await enviarForaDaConversa(r, { canal: "telegram", pessoa: "lu", entrada: "lu--financas", destino: { chat: "990000000002" } }, "a", e);
  await enviarForaDaConversa(r, { canal: "telegram", pessoa: "dona", entrada: "dona--financas", destino: { chat: "990000000001" } }, "b", e);
  assert.deepEqual(e.l, [["bot", "lu--financas", "990000000002", "a"], ["bot", "dona--financas", "990000000001", "b"]]);
});

test("enviarForaDaConversa: entrada de outra pessoa recusa; sem entrada, ou entrada da Revy, segue o caminho de hoje", async () => {
  const r = raizComBot(), e = comBot();
  await assert.rejects(enviarForaDaConversa(r, { canal: "telegram", pessoa: "lu", entrada: "dona--financas", destino: { chat: "990000000002" } }, "x", e), /fora do cadastro/);
  await enviarForaDaConversa(r, { canal: "telegram", pessoa: "dona", entrada: "dona", destino: { chat: "990000000001" } }, "y", e);
  await enviarForaDaConversa(r, { canal: "telegram", pessoa: "dona", destino: { chat: "990000000001" } }, "z", e);
  assert.deepEqual(e.l, [["dono", "y"], ["dono", "z"]]);
});

test("destinoEhDaPessoa com a entrada do agente: só o chat cadastrado da própria pessoa e com o bot ligado", () => {
  const r = raizComBot();
  const conversa = (pessoa, entrada, destino) => destinoEhDaPessoa(r, pessoa, { canal: "telegram", destino, entrada });
  assert.equal(conversa("lu", "lu--financas", "990000000002"), true);
  assert.equal(conversa("dona", "dona--financas", "990000000001"), true);
  assert.equal(conversa("lu", "lu--financas", "990000000001"), false);
  assert.equal(conversa("lu", "dona--financas", "990000000002"), false);
  assert.equal(conversa("lu", "lu--vendas", "990000000002"), false);
  assert.equal(destinoEhDaPessoa(raizComBot({ modulos: {} }), "lu", { canal: "telegram", destino: "990000000002", entrada: "lu--financas" }), false);
});

// ---- "Não fiz" do plugin numa conversa com o bot do agente (ops/agente/plugin/index.js) ----

const TOKEN_FINANCAS = "123456789:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

test("entradaDoBotDaChave: só a chave de conversa com o bot de um agente no Telegram", () => {
  assert.equal(entradaDoBotDaChave("agent:lu--financas:telegram:direct:990000000002"), "lu--financas");
  assert.equal(entradaDoBotDaChave("agent:lu:telegram:direct:990000000002"), undefined);
  assert.equal(entradaDoBotDaChave("agent:lu--financas:whatsapp:direct:+5551900000002"), undefined);
  assert.equal(entradaDoBotDaChave("agent:lu--financas:main"), undefined);
  assert.equal(entradaDoBotDaChave(undefined), undefined);
});

test("'Não fiz' da colaboradora no bot do agente, sem telegramMultipessoa: sai pela conta do agente ao chat dela, nunca ao privado do dono", async (t) => {
  const r = raizComBot();
  writeFileSync(join(r, ".env"), `TELEGRAM_BOT_TOKEN_FINANCAS=${TOKEN_FINANCAS}\n`);
  const chave = "agent:lu--financas:telegram:direct:990000000002";
  const pedidos = [], aoDono = [];
  const fetchAntes = globalThis.fetch, saidaAntes = process.env.BRAIN_TELEGRAM_SAIDA;
  delete process.env.BRAIN_TELEGRAM_SAIDA;
  globalThis.fetch = async (url, init) => { pedidos.push({ url, corpo: JSON.parse(init.body) }); return { ok: true, json: async () => ({ result: { message_id: 1 } }) }; };
  t.after(() => { globalThis.fetch = fetchAntes; if (saidaAntes !== undefined) process.env.BRAIN_TELEGRAM_SAIDA = saidaAntes; });
  // A chamada do plugin: os mesmos argumentos e só os envios que ele passa (sem enviarAPessoa nem enviarPeloBot).
  const enviarAoDono = async (texto) => aoDono.push(texto);
  await enviarForaDaConversa(r, { canal: "telegram", pessoa: "lu", destino: { chat: "990000000002" }, entrada: entradaDoBotDaChave(chave) }, "Não fiz: x.", { enviarAoDono, enviarPeloZap: async () => {} });
  assert.deepEqual(aoDono, []);
  assert.equal(pedidos.length, 1);
  assert.ok(pedidos[0].url.includes(`/bot${TOKEN_FINANCAS}/`));
  assert.equal(pedidos[0].corpo.chat_id, 990000000002);
  assert.notEqual(pedidos[0].corpo.chat_id, 990000000001);
  // Sem a entrada (o plugin antes desta correção), o mesmo aviso ia ao privado do dono.
  await enviarForaDaConversa(r, { canal: "telegram", pessoa: "lu", destino: { chat: "990000000002" } }, "Não fiz: x.", { enviarAoDono, enviarPeloZap: async () => {} });
  assert.deepEqual(aoDono, ["Não fiz: x."]);
});

test("o plugin passa a entrada do bot da conversa no 'Não fiz' e não cai no privado do dono quando o módulo não carrega", () => {
  const plugin = readFileSync(new URL("../agente/plugin/index.js", import.meta.url), "utf8");
  const bloco = plugin.slice(plugin.indexOf("const aviso = await modulo(\"comum/texto.mjs\")"), plugin.indexOf("\"Não fiz\" não saiu"));
  // A conversa do aviso é a de avisoDoNaoFiz: a da origem da corrente no pedido de um agente chamado, senão a da chamada.
  assert.match(plugin, /const aviso30 = a\.avisoDoNaoFiz\(r\.aprovacao, \{ chave: ctx\.sessionKey, canal, destino \}\);/);
  assert.match(bloco, /enviarForaDaConversa\(WORKSPACE, \{ canal: aviso30\.canal, pessoa: a\.pessoaDe\(ctx\), destino: aviso30\.destino, entrada: f\.entradaDoBotDaChave\(aviso30\.chave\) \}/);
  assert.match(bloco, /catch \{ envio = doBotDoAgente \? Promise\.reject/);
});

test("WhatsApp na conversa com o número de um agente: só com a conta dele no destino; sem ela, lança e não envia", async () => {
  const e = envios(), r = raiz({ modulos: {}, pessoas: { dono: { dono: true, numero: "+5551900000001" } } });
  await enviarForaDaConversa(r, { canal: "whatsapp", pessoa: "dono", destino: { chat: "+5551900000001", conta: "agente-zq-teste" }, entrada: "dono--zq-teste" }, "a", e);
  await assert.rejects(enviarForaDaConversa(r, { canal: "whatsapp", pessoa: "dono", destino: { chat: "+5551900000001" }, entrada: "dono--zq-teste" }, "b", e), /sem a conta dele/);
  // a Revy segue sem conta, como sempre
  await enviarForaDaConversa(r, { canal: "whatsapp", pessoa: "dono", destino: { chat: "+5551900000001" } }, "c", e);
  assert.deepEqual(e.l, [["zap", "+5551900000001", "a"], ["zap", "+5551900000001", "c"]]);
});
