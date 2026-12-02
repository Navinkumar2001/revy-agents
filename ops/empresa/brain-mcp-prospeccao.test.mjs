// As tools prospeccao_pedir e prospeccao_estado do MCP do brain, com o servidor de verdade (stdio)
// falando com um servidor HTTP falso no lugar do servidor da prospecção da Lacerda.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { arquivoPessoas } from "../comum/caminhos.mjs";

const SERVIDOR = join(dirname(fileURLToPath(import.meta.url)), "brain-mcp.mjs");
// Valor fictício, montado em pedaços para o arquivo não parecer conter um segredo.
const TOKEN_FALSO = "tok" + "-falso-" + "x9Y8".repeat(4);

function raiz() {
  const r = mkdtempSync(join(tmpdir(), "brain-prosp-"));
  mkdirSync(join(r, "config"), { recursive: true });
  writeFileSync(arquivoPessoas(r), JSON.stringify({ gustavo: { dono: true }, ana: {} }));
  return r;
}

// Servidor falso: guarda o que recebe e responde conforme `respostas`.
async function falso(t, respostas = {}) {
  const pedidos = [];
  const srv = createServer((req, res) => {
    let corpo = "";
    req.on("data", (d) => (corpo += d));
    req.on("end", () => {
      pedidos.push({ metodo: req.method, caminho: req.url, auth: req.headers.authorization, corpo });
      const r = respostas[`${req.method} ${req.url}`] ?? { status: 404, json: {} };
      res.writeHead(r.status ?? 200, { "content-type": "application/json" });
      res.end(JSON.stringify(r.json));
    });
  });
  await new Promise((ok) => srv.listen(0, "127.0.0.1", ok));
  t.after(() => srv.close());
  return { porta: srv.address().port, pedidos };
}

function mcp(t, pessoa, env = {}) {
  const p = spawn(process.execPath, [SERVIDOR], {
    env: { ...process.env, BRAIN_RAIZ: raiz(), BRAIN_PESSOA: pessoa, PROSPECCAO_TOKEN: TOKEN_FALSO, ...env },
    stdio: ["pipe", "pipe", "inherit"],
  });
  t.after(() => p.kill());
  let buffer = "";
  const espera = new Map();
  p.stdout.on("data", (d) => {
    buffer += d;
    let i;
    while ((i = buffer.indexOf("\n")) >= 0) {
      const msg = JSON.parse(buffer.slice(0, i));
      buffer = buffer.slice(i + 1);
      espera.get(msg.id)?.(msg);
    }
  });
  let seq = 0;
  return async (name, args = {}) => {
    const id = ++seq;
    const r = await new Promise((ok) => {
      espera.set(id, ok);
      p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } }) + "\n");
    });
    return { erro: Boolean(r.result?.isError), texto: r.result?.content?.[0]?.text ?? "" };
  };
}

async function portaFechada() {
  const srv = createServer();
  await new Promise((ok) => srv.listen(0, "127.0.0.1", ok));
  const { port } = srv.address();
  await new Promise((ok) => srv.close(ok));
  return port;
}

test("prospeccao_pedir: o dono manda o texto literal, com o token, e recebe o recibo", async (t) => {
  const f = await falso(t, { "POST /pedido": { json: { ok: true, pedido: { id: 7, texto: "roda a prospecção", situacao: "rodando" } } } });
  const chamar = mcp(t, "gustavo", { PROSPECCAO_PORTA: String(f.porta) });
  const r = await chamar("prospeccao_pedir", { texto: "caiu o PIX da loja Lua & Sol" });
  assert.equal(r.erro, false);
  assert.match(r.texto, /Pedido 7 recebido/);
  assert.match(r.texto, /rodando/);
  assert.match(r.texto, /Telegram/);
  const post = f.pedidos.find((p) => p.metodo === "POST");
  assert.equal(post.caminho, "/pedido");
  assert.equal(post.auth, `Bearer ${TOKEN_FALSO}`);
  assert.deepEqual(JSON.parse(post.corpo), { texto: "caiu o PIX da loja Lua & Sol" });
  assert.ok(!r.texto.includes(TOKEN_FALSO));
});

test("prospeccao_pedir: colaborador é recusado e o servidor não recebe nada", async (t) => {
  const f = await falso(t, { "POST /pedido": { json: { ok: true, pedido: { id: 1, situacao: "rodando" } } } });
  const chamar = mcp(t, "ana", { PROSPECCAO_PORTA: String(f.porta) });
  for (const [nome, args] of [["prospeccao_pedir", { texto: "roda" }], ["prospeccao_estado", {}]]) {
    const r = await chamar(nome, args);
    assert.equal(r.erro, true);
    assert.match(r.texto, /só o dono/);
  }
  assert.equal(f.pedidos.length, 0);
});

test("prospeccao_pedir: pedido-rodando diz que já tem um rodando, com o início", async (t) => {
  const f = await falso(t, {
    "POST /pedido": { json: { ok: false, erro: "pedido-rodando" } },
    "GET /pedido": { json: { atual: { id: 3, texto: "prospecta hoje", inicio: "2026-12-01T15:30:00.000Z", situacao: "rodando" } } },
  });
  const chamar = mcp(t, "gustavo", { PROSPECCAO_PORTA: String(f.porta) });
  const r = await chamar("prospeccao_pedir", { texto: "roda a prospecção" });
  assert.match(r.texto, /já tem um rodando desde 01\/12.*12:30/);
});

test("prospeccao_pedir: serviço fora do ar vira texto claro", async (t) => {
  const chamar = mcp(t, "gustavo", { PROSPECCAO_PORTA: String(await portaFechada()) });
  const r = await chamar("prospeccao_pedir", { texto: "roda" });
  assert.match(r.texto, /fora do ar/);
});

test("prospeccao_estado: serviço fora do ar", async (t) => {
  const chamar = mcp(t, "gustavo", { PROSPECCAO_PORTA: String(await portaFechada()) });
  const r = await chamar("prospeccao_estado");
  assert.match(r.texto, /fora do ar/);
  assert.ok(!r.texto.includes(TOKEN_FALSO));
});

test("prospeccao_estado: WhatsApp e pedido atual em poucas linhas", async (t) => {
  const f = await falso(t, {
    "GET /status": { json: { whatsapp: "conectado" } },
    "GET /pedido": { json: { atual: { id: 4, texto: "roda a prospecção", inicio: "2026-12-01T15:30:00.000Z", situacao: "rodando" }, ultimo: { id: 3, texto: "devolve a Lua", situacao: "ok", resumo: "devolvida" } } },
  });
  const chamar = mcp(t, "gustavo", { PROSPECCAO_PORTA: String(f.porta) });
  const r = await chamar("prospeccao_estado");
  assert.equal(r.erro, false);
  assert.match(r.texto, /WhatsApp conectado/);
  assert.match(r.texto, /roda a prospecção/);
  assert.match(r.texto, /rodando/);
});

test("prospeccao_estado: sem token diz que falta o token", async (t) => {
  const chamar = mcp(t, "gustavo", { PROSPECCAO_TOKEN: "", PROSPECCAO_PORTA: "1" });
  const r = await chamar("prospeccao_estado");
  assert.match(r.texto, /PROSPECCAO_TOKEN/);
});

test("prospeccao_estado: /status responde mas o /pedido dá 401 (tokens diferentes): diz que o token está errado", async (t) => {
  const f = await falso(t, {
    "GET /status": { json: { whatsapp: "qr" } },
    "GET /pedido": { status: 401, json: { erro: "token-invalido" } },
  });
  const chamar = mcp(t, "gustavo", { PROSPECCAO_PORTA: String(f.porta) });
  const r = await chamar("prospeccao_estado");
  assert.match(r.texto, /PROSPECCAO_TOKEN está errado/);
  assert.doesNotMatch(r.texto, /Nenhum pedido/);
  assert.ok(!r.texto.includes(TOKEN_FALSO));
});

test("prospeccao_estado: /pedido falhou por outro motivo: não diz que não há pedido", async (t) => {
  const f = await falso(t, {
    "GET /status": { json: { whatsapp: "conectado" } },
    "GET /pedido": { status: 500, json: { ok: false, erro: "falhou" } },
  });
  const chamar = mcp(t, "gustavo", { PROSPECCAO_PORTA: String(f.porta) });
  const r = await chamar("prospeccao_estado");
  assert.match(r.texto, /WhatsApp conectado/);
  assert.match(r.texto, /não consegui ler o pedido/);
  assert.doesNotMatch(r.texto, /Nenhum pedido/);
});

test("prospeccao_pedir: agente-rodando diz que o agente está respondendo lojas, sem inventar um pedido", async (t) => {
  const f = await falso(t, { "POST /pedido": { json: { ok: false, erro: "agente-rodando" } } });
  const chamar = mcp(t, "gustavo", { PROSPECCAO_PORTA: String(f.porta) });
  const r = await chamar("prospeccao_pedir", { texto: "roda a prospecção" });
  assert.match(r.texto, /o agente está respondendo lojas agora; tente em alguns minutos/);
  assert.doesNotMatch(r.texto, /não sei desde quando/);
});

test("prospeccao_pedir: recusa sem o campo erro vira resposta-inesperada, nunca undefined", async (t) => {
  const f = await falso(t, { "POST /pedido": { json: { ok: false } } });
  const chamar = mcp(t, "gustavo", { PROSPECCAO_PORTA: String(f.porta) });
  const r = await chamar("prospeccao_pedir", { texto: "roda a prospecção" });
  assert.match(r.texto, /resposta-inesperada/);
  assert.doesNotMatch(r.texto, /undefined/);
});

test("prospeccao_pedir: o horário do início é 00:05 à meia-noite, não 24:05", async (t) => {
  const f = await falso(t, {
    "POST /pedido": { json: { ok: false, erro: "pedido-rodando" } },
    "GET /pedido": { json: { atual: { id: 3, texto: "prospecta hoje", inicio: "2026-12-01T03:05:00.000Z", situacao: "rodando" } } },
  });
  const chamar = mcp(t, "gustavo", { PROSPECCAO_PORTA: String(f.porta) });
  const r = await chamar("prospeccao_pedir", { texto: "roda a prospecção" });
  assert.match(r.texto, /desde 01\/12 00:05/);
});
