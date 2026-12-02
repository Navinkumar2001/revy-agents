import { test } from "node:test";
import assert from "node:assert/strict";
import { criarProspeccao } from "./prospeccao.mjs";

const resposta = (corpo, status = 200) => new Response(JSON.stringify(corpo), { status, headers: { "content-type": "application/json" } });
const env = (extra = {}) => ({ PROSPECCAO_TOKEN: "token-ficticio", ...extra });

// Fila de respostas (ou erros) para o buscar falso; guarda cada chamada para conferir URL, cabeçalhos e corpo.
function espiar(respostas) {
  const chamadas = [];
  const buscar = async (url, opcoes = {}) => {
    chamadas.push({ url, opcoes, cabecalhos: new Headers(opcoes.headers) });
    const r = respostas.shift();
    if (r instanceof Error) throw r;
    return r;
  };
  return { buscar, chamadas };
}

test("cada função usa 127.0.0.1:<porta>, o token no cabeçalho e um limite de tempo", async () => {
  const { buscar, chamadas } = espiar([
    resposta({ whatsapp: "conectado", painel: "ligado" }),
    resposta({ atual: { id: 1 }, ultimo: { id: 0 } }),
    resposta({ qr: "2@abc" }),
    resposta({ ok: true, pedido: { id: 2, situacao: "rodando" } }),
    resposta({ atual: { id: 1 }, ultimo: { id: 0 } }),
  ]);
  const prospeccao = criarProspeccao({ env: env({ PROSPECCAO_PORTA: "4900" }), buscar, tempoMs: 1234 });

  assert.deepEqual(await prospeccao.estado(), { whatsapp: "conectado", painel: "ligado", pedido: { atual: { id: 1 }, ultimo: { id: 0 } } });
  assert.equal(await prospeccao.qr(), "2@abc");
  assert.deepEqual(await prospeccao.pedir("roda o dia"), { ok: true, pedido: { id: 2, situacao: "rodando" } });
  assert.deepEqual(await prospeccao.pedido(), { atual: { id: 1 }, ultimo: { id: 0 } });

  assert.deepEqual(chamadas.map((c) => c.url), [
    "http://127.0.0.1:4900/status",
    "http://127.0.0.1:4900/pedido",
    "http://127.0.0.1:4900/qr",
    "http://127.0.0.1:4900/pedido",
    "http://127.0.0.1:4900/pedido",
  ]);
  for (const chamada of chamadas) {
    assert.equal(chamada.cabecalhos.get("authorization"), "Bearer token-ficticio");
    assert.ok(chamada.opcoes.signal instanceof AbortSignal);
  }
  const post = chamadas[3];
  assert.equal(post.opcoes.method, "POST");
  assert.equal(post.cabecalhos.get("content-type"), "application/json");
  assert.deepEqual(JSON.parse(post.opcoes.body), { texto: "roda o dia" });
});

test("sem PROSPECCAO_PORTA usa 4777", async () => {
  for (const porta of [undefined, "", "abc"]) {
    const { buscar, chamadas } = espiar([resposta({ whatsapp: "qr" }), resposta({ atual: null, ultimo: null })]);
    await criarProspeccao({ env: env(porta === undefined ? {} : { PROSPECCAO_PORTA: porta }), buscar }).estado();
    assert.equal(chamadas[0].url, "http://127.0.0.1:4777/status");
  }
});

test("rede caída ou tempo estourado vira fora, sem lançar", async () => {
  for (const erro of [new TypeError("fetch failed"), new DOMException("tempo", "TimeoutError")]) {
    const buscar = async () => { throw erro; };
    const prospeccao = criarProspeccao({ env: env(), buscar });
    assert.deepEqual(await prospeccao.estado(), { whatsapp: "fora" });
    assert.deepEqual(await prospeccao.pedir("x"), { erro: "fora" });
    assert.deepEqual(await prospeccao.pedido(), { erro: "fora" });
    assert.equal(await prospeccao.qr(), null);
  }
});

test("401 vira token-invalido", async () => {
  const { buscar } = espiar([resposta({ erro: "token-invalido" }, 401), resposta({}, 401), resposta({}, 401), resposta({}, 401)]);
  const prospeccao = criarProspeccao({ env: env(), buscar });
  assert.deepEqual(await prospeccao.estado(), { whatsapp: "fora", erro: "token-invalido" });
  assert.deepEqual(await prospeccao.pedir("x"), { erro: "token-invalido" });
  assert.deepEqual(await prospeccao.pedido(), { erro: "token-invalido" });
  assert.equal(await prospeccao.qr(), null);
});

test("sem PROSPECCAO_TOKEN responde sem-token e nunca chama a rede", async () => {
  for (const semToken of [{}, { PROSPECCAO_TOKEN: "" }]) {
    let chamadas = 0;
    const buscar = async () => { chamadas += 1; throw new Error("não devia ser chamado"); };
    const prospeccao = criarProspeccao({ env: semToken, buscar });
    assert.deepEqual(await prospeccao.estado(), { whatsapp: "fora", erro: "sem-token" });
    assert.deepEqual(await prospeccao.pedir("x"), { erro: "sem-token" });
    assert.deepEqual(await prospeccao.pedido(), { erro: "sem-token" });
    assert.equal(await prospeccao.qr(), null);
    assert.equal(chamadas, 0);
  }
});

test("qr: 200 com qr devolve a string; 404 e outras falhas devolvem null", async () => {
  const ok = criarProspeccao({ env: env(), buscar: async () => resposta({ qr: "2@abc" }) });
  assert.equal(await ok.qr(), "2@abc");
  const semQr = criarProspeccao({ env: env(), buscar: async () => resposta({ erro: "sem-qr" }, 404) });
  assert.equal(await semQr.qr(), null);
  const caido = criarProspeccao({ env: env(), buscar: async () => { throw new TypeError("fetch failed"); } });
  assert.equal(await caido.qr(), null);
  const lixo = criarProspeccao({ env: env(), buscar: async () => new Response("não é json") });
  assert.equal(await lixo.qr(), null);
});

test("falha no /pedido não derruba um /status válido", async () => {
  const falhas = [new TypeError("fetch failed"), resposta({ erro: "falhou" }, 500), new Response("não é json")];
  for (const falha of falhas) {
    const { buscar } = espiar([resposta({ whatsapp: "qr", painel: "ligado" }), falha]);
    assert.deepEqual(await criarProspeccao({ env: env(), buscar }).estado(), { whatsapp: "qr", painel: "ligado" });
  }
});

test("pedir devolve o corpo do servidor, inclusive a recusa", async () => {
  const prospeccao = criarProspeccao({ env: env(), buscar: async () => resposta({ ok: false, erro: "pedido-rodando" }) });
  assert.deepEqual(await prospeccao.pedir("roda o dia"), { ok: false, erro: "pedido-rodando" });
});

test("200 com corpo que não é objeto vira fora", async () => {
  for (const corpo of ["null", "42", '"texto"']) {
    const prospeccao = criarProspeccao({ env: env(), buscar: async () => new Response(corpo) });
    assert.deepEqual(await prospeccao.pedido(), { erro: "fora" });
    assert.deepEqual(await prospeccao.pedir("x"), { erro: "fora" });
  }
});

test("/status 200 e /pedido 401 (tokens diferentes) vira token-invalido, não um QR para ler", async () => {
  const { buscar } = espiar([resposta({ whatsapp: "qr", painel: "ligado" }), resposta({ erro: "token-invalido" }, 401)]);
  assert.deepEqual(await criarProspeccao({ env: env(), buscar }).estado(), { whatsapp: "fora", erro: "token-invalido" });
});

test("estado inclui respostas quando o /status traz", async () => {
  const { buscar, chamadas } = espiar([
    resposta({ whatsapp: "conectado", respostas: { ligado: true, esperando: 3 } }),
    resposta({ atual: null, ultimo: null }),
  ]);
  const prospeccao = criarProspeccao({ env: env(), buscar });
  assert.deepEqual(await prospeccao.estado(), {
    whatsapp: "conectado",
    respostas: { ligado: true, esperando: 3 },
    pedido: { atual: null, ultimo: null },
  });
  assert.deepEqual(chamadas.map((c) => c.url), [
    "http://127.0.0.1:4777/status",
    "http://127.0.0.1:4777/pedido",
  ]);
});

test("respostas liga e desliga pelo POST /respostas, com o token e o corpo", async () => {
  const { buscar, chamadas } = espiar([
    resposta({ ok: true, ligado: true, esperando: 2 }),
    resposta({ ok: true, ligado: false, esperando: 0 }),
  ]);
  const prospeccao = criarProspeccao({ env: env(), buscar });
  assert.deepEqual(await prospeccao.respostas(true), { ok: true, ligado: true, esperando: 2 });
  assert.deepEqual(await prospeccao.respostas(false), { ok: true, ligado: false, esperando: 0 });
  assert.deepEqual(chamadas.map((c) => [c.url, c.opcoes.method, JSON.parse(c.opcoes.body)]), [
    ["http://127.0.0.1:4777/respostas", "POST", { ligar: true }],
    ["http://127.0.0.1:4777/respostas", "POST", { ligar: false }],
  ]);
  for (const chamada of chamadas) assert.equal(chamada.cabecalhos.get("authorization"), "Bearer token-ficticio");
});

test("parar chama o POST /parar e devolve o que parou", async () => {
  const { buscar, chamadas } = espiar([resposta({ ok: true, parou: { pedido: "abc", respostas: true, construtor: false } })]);
  const prospeccao = criarProspeccao({ env: env(), buscar });
  assert.deepEqual(await prospeccao.parar(), { ok: true, parou: { pedido: "abc", respostas: true, construtor: false } });
  assert.equal(chamadas[0].url, "http://127.0.0.1:4777/parar");
  assert.equal(chamadas[0].opcoes.method, "POST");
});

test("respostas e parar normalizam falha de rede e 401", async () => {
  const caido = criarProspeccao({ env: env(), buscar: async () => { throw new TypeError("fetch failed"); } });
  assert.deepEqual(await caido.respostas(true), { erro: "fora" });
  assert.deepEqual(await caido.parar(), { erro: "fora" });
  const semAuth = criarProspeccao({ env: env(), buscar: async () => resposta({}, 401) });
  assert.deepEqual(await semAuth.respostas(false), { erro: "token-invalido" });
  assert.deepEqual(await semAuth.parar(), { erro: "token-invalido" });
});

test("respostas e parar sem token nem chamam a rede", async () => {
  let chamadas = 0;
  const prospeccao = criarProspeccao({ env: {}, buscar: async () => { chamadas += 1; } });
  assert.deepEqual(await prospeccao.respostas(true), { erro: "sem-token" });
  assert.deepEqual(await prospeccao.parar(), { erro: "sem-token" });
  assert.equal(chamadas, 0);
});

test("pedir e respostas mandam modelo só quando definido", async () => {
  const { buscar, chamadas } = espiar([
    resposta({ ok: true }), resposta({ ok: true }), resposta({ ok: true }), resposta({ ok: true }),
  ]);
  const prospeccao = criarProspeccao({ env: env(), buscar });
  await prospeccao.pedir("roda", "claude");
  await prospeccao.pedir("roda");
  await prospeccao.respostas(true, "deepseek");
  await prospeccao.respostas(false);
  const corpos = chamadas.map((c) => JSON.parse(c.opcoes.body));
  assert.deepEqual(corpos, [{ texto: "roda", modelo: "claude" }, { texto: "roda" }, { ligar: true, modelo: "deepseek" }, { ligar: false }]);
  assert.equal("modelo" in corpos[1], false);
  assert.equal("modelo" in corpos[3], false);
});

test("estado devolve respostas.modelo quando o serviço manda", async () => {
  const { buscar } = espiar([
    resposta({ whatsapp: "conectado", respostas: { ligado: true, esperando: 1, modelo: "claude" } }),
    resposta({ atual: null, ultimo: null }),
  ]);
  const e = await criarProspeccao({ env: env(), buscar }).estado();
  assert.deepEqual(e.respostas, { ligado: true, esperando: 1, modelo: "claude" });
});
