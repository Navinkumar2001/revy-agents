// A ponte do Telegram para o painel: quem vai (só o dono, só agente que trabalha no painel com o módulo ligado), o arquivo
// do canal e a entrega, que nunca lança e devolve null para o gateway seguir como antes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ROTA_CANAL_TELEGRAM, abrirCanalInterno, contextoDoPainel, entradaDoPainel, entregarAoPainel, lerCanalInterno } from "./telegram-painel.mjs";

function raiz(t, { modulos = { desenvolvedor: true, prospeccao: true } } = {}) {
  const r = mkdtempSync(join(tmpdir(), "tg-painel-"));
  t.after(() => rmSync(r, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  mkdirSync(join(r, "config"), { recursive: true });
  writeFileSync(join(r, "config", "pessoas.json"), JSON.stringify({ dona: { dono: true, telegram: { id: 111 } }, bia: { telegram: { id: 222 } } }));
  writeFileSync(join(r, "config", "cliente.json"), JSON.stringify({ modulos }));
  const base = { personagem: "trabalho", faz: "x", instrucoes: "x", contas: [] };
  writeFileSync(join(r, "config", "agentes.json"), JSON.stringify({ agentes: {
    oficina: { ...base, nome: "Oficina", esteira: {} },
    vitrine: { ...base, nome: "Vitrine", prospeccao: {} },
    vendas: { ...base, nome: "Vendas" },
  } }));
  return r;
}

test("entradaDoPainel: o dono falando com agente de esteira ou de Prospecção; colaborador, agente comum, a Revy e módulo desligado ficam no gateway", (t) => {
  const r = raiz(t);
  assert.deepEqual(entradaDoPainel(r, "dona--oficina"), { pessoa: "dona", agente: "oficina", tipo: "desenvolvedor" });
  assert.deepEqual(entradaDoPainel(r, "dona--vitrine"), { pessoa: "dona", agente: "vitrine", tipo: "prospeccao" });
  for (const e of ["bia--oficina", "bia--vitrine", "dona--vendas", "dona", "dona--revy", "dona--sumido", "", null, 42]) assert.equal(entradaDoPainel(r, e), null, String(e));
  const desligado = raiz(t, { modulos: {} });
  assert.equal(entradaDoPainel(desligado, "dona--oficina"), null);
  assert.equal(entradaDoPainel(desligado, "dona--vitrine"), null);
  const quebrado = raiz(t);
  writeFileSync(join(quebrado, "config", "agentes.json"), "{");
  assert.equal(entradaDoPainel(quebrado, "dona--oficina"), null, "registro ilegível: o gateway segue");
});

test("canal interno: grava porta e token novos a cada subida, em estado/ e só para o dono do arquivo; lido inválido vale null", (t) => {
  const r = raiz(t);
  assert.equal(lerCanalInterno(r), null);
  const token = abrirCanalInterno(r, 8787);
  assert.ok(token.length >= 32);
  assert.deepEqual(lerCanalInterno(r), { porta: 8787, token });
  assert.notEqual(abrirCanalInterno(r, 8787), token, "outro token na próxima subida");
  if (process.platform !== "win32") assert.equal(statSync(join(r, "estado", "canal-interno.json")).mode & 0o777, 0o600);
  writeFileSync(join(r, "estado", "canal-interno.json"), JSON.stringify({ porta: 99999, token }));
  assert.equal(lerCanalInterno(r), null);
  writeFileSync(join(r, "estado", "canal-interno.json"), JSON.stringify({ porta: 1, token: "curto" }));
  assert.equal(lerCanalInterno(r), null);
});

test("entregarAoPainel: POST no loopback com o token; tratada volta com a resposta; painel fora, erro ou não tratada devolvem null", async (t) => {
  const r = raiz(t);
  assert.equal(await entregarAoPainel({ raiz: r, entrada: "dona--oficina", texto: "oi", buscar: async () => { throw new Error("não devia chamar"); } }), null, "sem o arquivo do canal");
  const token = abrirCanalInterno(r, 4321);
  const pedidos = [];
  const responde = (status, corpo) => async (url, opcoes) => { pedidos.push({ url, opcoes }); return new Response(JSON.stringify(corpo), { status }); };
  assert.deepEqual(await entregarAoPainel({ raiz: r, entrada: "dona--oficina", texto: "arruma o login", buscar: responde(200, { tratada: true, resposta: "Abri o card #3." }) }), { tratada: true, resposta: "Abri o card #3." });
  assert.equal(pedidos[0].url, `http://127.0.0.1:4321${ROTA_CANAL_TELEGRAM}`);
  assert.equal(pedidos[0].opcoes.headers.authorization, `Bearer ${token}`);
  assert.deepEqual(JSON.parse(pedidos[0].opcoes.body), { entrada: "dona--oficina", texto: "arruma o login" });
  assert.deepEqual(await entregarAoPainel({ raiz: r, entrada: "dona--vitrine", texto: "x", buscar: responde(200, { tratada: true }) }), { tratada: true }, "sem resposta: silêncio, a fala vem depois pelo bot");
  assert.equal(await entregarAoPainel({ raiz: r, entrada: "dona--oficina", texto: "x", buscar: responde(200, { tratada: false }) }), null);
  assert.equal(await entregarAoPainel({ raiz: r, entrada: "dona--oficina", texto: "x", buscar: responde(403, { erro: "Não permitido." }) }), null);
  assert.equal(await entregarAoPainel({ raiz: r, entrada: "dona--oficina", texto: "x", buscar: async () => { throw new TypeError("fetch failed"); } }), null);
  assert.equal(await entregarAoPainel({ raiz: r, entrada: "dona--oficina", texto: "   ", buscar: responde(200, { tratada: true }) }), null, "texto vazio nem sai");
  abrirCanalInterno(r, 4321, token, "::1");
  await entregarAoPainel({ raiz: r, entrada: "dona--oficina", texto: "x", buscar: responde(200, { tratada: true }) });
  assert.equal(pedidos.at(-1).url, `http://[::1]:4321${ROTA_CANAL_TELEGRAM}`, "painel que escuta só no ::1");
});

test("entregarAoPainel leva a proposta de card junto; contextoDoPainel devolve a nota ou vazio, sem lançar", async (t) => {
  const r = raiz(t);
  assert.equal(await contextoDoPainel({ raiz: r, entrada: "dona--oficina", buscar: async () => { throw new Error("não devia chamar"); } }), "");
  abrirCanalInterno(r, 4321);
  const corpos = [];
  const buscar = async (url, o) => { corpos.push(JSON.parse(o.body)); return new Response(JSON.stringify({ tratada: true, nota: "#4 Login" }), { status: 200 }); };
  await entregarAoPainel({ raiz: r, entrada: "dona--oficina", texto: "sim", proposta: { pedido: "Arrumar o login" }, buscar });
  assert.deepEqual(corpos[0], { entrada: "dona--oficina", texto: "sim", proposta: { pedido: "Arrumar o login" } });
  assert.equal(await contextoDoPainel({ raiz: r, entrada: "dona--oficina", buscar }), "#4 Login");
  assert.deepEqual(corpos[1], { entrada: "dona--oficina", contexto: true });
  assert.equal(await contextoDoPainel({ raiz: r, entrada: "dona--oficina", buscar: async () => { throw new Error("caiu"); } }), "");
  assert.equal(await contextoDoPainel({ raiz: r, entrada: "dona--oficina", buscar: async () => new Response("x", { status: 500 }) }), "");
});
