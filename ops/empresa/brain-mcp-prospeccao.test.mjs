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
  const f = await falso(t, {
    "POST /pedido": { json: { ok: true, pedido: { id: "3f2a9c1e-aaaa-bbbb", texto: "roda a prospecção", situacao: "rodando" }, substituido: null } },
  });
  const chamar = mcp(t, "gustavo", { PROSPECCAO_PORTA: String(f.porta) });
  const r = await chamar("prospeccao_pedir", { texto: "caiu o PIX da loja Lua & Sol" });
  assert.equal(r.erro, false);
  assert.match(r.texto, /Pedido 3f2a9c1e recebido, rodando/);
  assert.match(r.texto, /Respostas ligadas/);
  assert.match(r.texto, /Telegram/);
  const post = f.pedidos.find((p) => p.metodo === "POST");
  assert.equal(post.caminho, "/pedido");
  assert.equal(post.auth, `Bearer ${TOKEN_FALSO}`);
  assert.deepEqual(JSON.parse(post.corpo), { texto: "caiu o PIX da loja Lua & Sol" });
  assert.ok(!r.texto.includes(TOKEN_FALSO));
});

test("prospeccao_pedir: pedido que substitui outro diz qual parou", async (t) => {
  const f = await falso(t, {
    "POST /pedido": {
      json: {
        ok: true,
        pedido: { id: "abcdef12-3456", texto: "caiu o PIX da Lua", situacao: "rodando" },
        substituido: { id: "pedido-antigo", texto: "roda o dia" },
      },
    },
  });
  const chamar = mcp(t, "gustavo", { PROSPECCAO_PORTA: String(f.porta) });
  const r = await chamar("prospeccao_pedir", { texto: "caiu o PIX da Lua" });
  assert.equal(r.erro, false);
  assert.match(r.texto, /Pedido abcdef12 recebido, rodando/);
  assert.match(r.texto, /Respostas ligadas/);
  assert.match(r.texto, /Parei o anterior: "roda o dia"/);
  assert.match(r.texto, /Telegram/);
});

test("prospeccao_pedir, _respostas, _parar e _estado: colaborador é recusado e o servidor não recebe nada", async (t) => {
  const f = await falso(t, {});
  const chamar = mcp(t, "ana", { PROSPECCAO_PORTA: String(f.porta) });
  for (const [nome, args] of [
    ["prospeccao_pedir", { texto: "roda" }],
    ["prospeccao_estado", {}],
    ["prospeccao_respostas", { ligar: true }],
    ["prospeccao_parar", {}],
  ]) {
    const r = await chamar(nome, args);
    assert.equal(r.erro, true);
    assert.match(r.texto, /só o dono/);
  }
  assert.equal(f.pedidos.length, 0);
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

test("prospeccao_respostas: liga e diz quantas lojas esperam", async (t) => {
  const f = await falso(t, {
    "POST /respostas": { json: { ok: true, ligado: true, esperando: 2 } },
  });
  const chamar = mcp(t, "gustavo", { PROSPECCAO_PORTA: String(f.porta) });
  const r = await chamar("prospeccao_respostas", { ligar: true });
  assert.equal(r.erro, false);
  assert.equal(r.texto, "Respostas ligadas. 2 lojas esperando.");
  const post = f.pedidos.find((p) => p.metodo === "POST");
  assert.equal(post.caminho, "/respostas");
  assert.equal(post.auth, `Bearer ${TOKEN_FALSO}`);
  assert.deepEqual(JSON.parse(post.corpo), { ligar: true });
});

test("prospeccao_respostas: desliga", async (t) => {
  const f = await falso(t, {
    "POST /respostas": { json: { ok: true, ligado: false, esperando: 0 } },
  });
  const chamar = mcp(t, "gustavo", { PROSPECCAO_PORTA: String(f.porta) });
  const r = await chamar("prospeccao_respostas", { ligar: false });
  assert.equal(r.erro, false);
  assert.equal(r.texto, "Respostas desligadas.");
  assert.deepEqual(JSON.parse(f.pedidos[0].corpo), { ligar: false });
});

test("prospeccao_parar: diz o pedido que parou e as respostas desligadas", async (t) => {
  const f = await falso(t, {
    "POST /parar": { json: { ok: true, parou: { pedido: "abc12345", respostas: true, construtor: false } } },
    "GET /pedido": { json: { atual: null, ultimo: { id: "abc12345", texto: "roda o dia", situacao: "interrompido" } } },
  });
  const chamar = mcp(t, "gustavo", { PROSPECCAO_PORTA: String(f.porta) });
  const r = await chamar("prospeccao_parar", {});
  assert.equal(r.erro, false);
  assert.equal(r.texto, 'Parei: pedido "roda o dia", respostas. Respostas desligadas.');
  assert.equal(f.pedidos.find((p) => p.metodo === "POST").caminho, "/parar");
});

test("prospeccao_parar: sem nada rodando, só desliga as respostas", async (t) => {
  const f = await falso(t, {
    "POST /parar": { json: { ok: true, parou: { pedido: null, respostas: false, construtor: false } } },
  });
  const chamar = mcp(t, "gustavo", { PROSPECCAO_PORTA: String(f.porta) });
  const r = await chamar("prospeccao_parar", {});
  assert.equal(r.erro, false);
  assert.equal(r.texto, "Parei: nada estava rodando. Respostas desligadas.");
});

test("prospeccao_estado: mostra respostas ligadas e lojas esperando", async (t) => {
  const f = await falso(t, {
    "GET /status": { json: { whatsapp: "conectado", respostas: { ligado: true, esperando: 3 } } },
    "GET /pedido": { json: { atual: null, ultimo: null } },
  });
  const chamar = mcp(t, "gustavo", { PROSPECCAO_PORTA: String(f.porta) });
  const r = await chamar("prospeccao_estado");
  assert.equal(r.erro, false);
  assert.match(r.texto, /WhatsApp conectado/);
  assert.match(r.texto, /Respostas ligadas, 3 lojas esperando/);
});

test("prospeccao_estado: respostas desligadas", async (t) => {
  const f = await falso(t, {
    "GET /status": { json: { whatsapp: "conectado", respostas: { ligado: false, esperando: 0 } } },
    "GET /pedido": { json: { atual: null, ultimo: null } },
  });
  const chamar = mcp(t, "gustavo", { PROSPECCAO_PORTA: String(f.porta) });
  const r = await chamar("prospeccao_estado");
  assert.match(r.texto, /Respostas desligadas, 0 lojas esperando/);
});

test("prospeccao_pedir: recusa sem o campo erro vira resposta-inesperada, nunca undefined", async (t) => {
  const f = await falso(t, { "POST /pedido": { json: { ok: false } } });
  const chamar = mcp(t, "gustavo", { PROSPECCAO_PORTA: String(f.porta) });
  const r = await chamar("prospeccao_pedir", { texto: "roda a prospecção" });
  assert.match(r.texto, /resposta-inesperada/);
  assert.doesNotMatch(r.texto, /undefined/);
});

const NOMES_PROSPECCAO = ["prospeccao_pedir", "prospeccao_respostas", "prospeccao_parar", "prospeccao_estado"];

test("prospeccao_pedir: modelo claude na chamada vai no corpo e o recibo diz no Claude", async (t) => {
  const f = await falso(t, { "POST /pedido": { json: { ok: true, pedido: { id: "3f2a9c1e-aaaa", situacao: "rodando", modelo: "claude" } } } });
  const chamar = mcp(t, "gustavo", { PROSPECCAO_PORTA: String(f.porta) });
  const r = await chamar("prospeccao_pedir", { texto: "roda", modelo: "claude" });
  assert.match(r.texto, /Pedido 3f2a9c1e recebido, rodando, no Claude\./);
  assert.match(r.texto, /Respostas ligadas/);
  assert.deepEqual(JSON.parse(f.pedidos[0].corpo), { texto: "roda", modelo: "claude" });
});

test("prospeccao_pedir: sem modelo e sem env, não manda modelo; recibo diz o modelo do serviço", async (t) => {
  const f = await falso(t, { "POST /pedido": { json: { ok: true, pedido: { id: "3f2a9c1e-aaaa", situacao: "rodando", modelo: "deepseek" } } } });
  const chamar = mcp(t, "gustavo", { PROSPECCAO_PORTA: String(f.porta), BRAIN_MCP_MODELO_PROSPECCAO: "" });
  const r = await chamar("prospeccao_pedir", { texto: "roda" });
  assert.match(r.texto, /rodando, no DeepSeek\./);
  assert.deepEqual(JSON.parse(f.pedidos[0].corpo), { texto: "roda" });
});

test("prospeccao_pedir: sem modelo na chamada usa BRAIN_MCP_MODELO_PROSPECCAO; valor inválido é ignorado", async (t) => {
  const f = await falso(t, { "POST /pedido": { json: { ok: true, pedido: { id: "3f2a9c1e-aaaa", situacao: "rodando" } } } });
  const claude = mcp(t, "gustavo", { PROSPECCAO_PORTA: String(f.porta), BRAIN_MCP_MODELO_PROSPECCAO: "claude" });
  const r = await claude("prospeccao_pedir", { texto: "roda" });
  assert.deepEqual(JSON.parse(f.pedidos[0].corpo), { texto: "roda", modelo: "claude" });
  assert.doesNotMatch(r.texto, /, no /);
  const ruim = mcp(t, "gustavo", { PROSPECCAO_PORTA: String(f.porta), BRAIN_MCP_MODELO_PROSPECCAO: "gpt" });
  await ruim("prospeccao_pedir", { texto: "roda" });
  assert.deepEqual(JSON.parse(f.pedidos[1].corpo), { texto: "roda" });
});

test("prospeccao_respostas: modelo repassado e confirmação cita o modelo", async (t) => {
  const f = await falso(t, { "POST /respostas": { json: { ok: true, ligado: true, esperando: 2, modelo: "claude" } } });
  const chamar = mcp(t, "gustavo", { PROSPECCAO_PORTA: String(f.porta) });
  const r = await chamar("prospeccao_respostas", { ligar: true, modelo: "claude" });
  assert.equal(r.texto, "Respostas ligadas. 2 lojas esperando (Claude).");
  assert.deepEqual(JSON.parse(f.pedidos[0].corpo), { ligar: true, modelo: "claude" });
});

test("prospeccao_respostas: env vira modelo padrão", async (t) => {
  const f = await falso(t, { "POST /respostas": { json: { ok: true, ligado: true, esperando: 0 } } });
  const chamar = mcp(t, "gustavo", { PROSPECCAO_PORTA: String(f.porta), BRAIN_MCP_MODELO_PROSPECCAO: "claude" });
  await chamar("prospeccao_respostas", { ligar: true });
  assert.deepEqual(JSON.parse(f.pedidos[0].corpo), { ligar: true, modelo: "claude" });
});

test("prospeccao_estado: cita o modelo das respostas", async (t) => {
  const f = await falso(t, {
    "GET /status": { json: { whatsapp: "conectado", respostas: { ligado: true, esperando: 3, modelo: "deepseek" } } },
    "GET /pedido": { json: { atual: null, ultimo: null } },
  });
  const chamar = mcp(t, "gustavo", { PROSPECCAO_PORTA: String(f.porta) });
  const r = await chamar("prospeccao_estado");
  assert.match(r.texto, /Respostas ligadas, 3 lojas esperando.*DeepSeek/);
});

test("entrada-invalida cobre pedido vazio e modelo inválido", async (t) => {
  const f = await falso(t, { "POST /pedido": { json: { ok: false, erro: "entrada-invalida" } } });
  const chamar = mcp(t, "gustavo", { PROSPECCAO_PORTA: String(f.porta) });
  const r = await chamar("prospeccao_pedir", { texto: "roda" });
  assert.match(r.texto, /o pedido veio vazio ou com modelo inválido/);
});

test("agente-desligado diz que falta agente pronto para o modelo e manda reiniciar o serviço", async (t) => {
  const f = await falso(t, { "POST /pedido": { json: { ok: false, erro: "agente-desligado" } } });
  const chamar = mcp(t, "gustavo", { PROSPECCAO_PORTA: String(f.porta) });
  const r = await chamar("prospeccao_pedir", { texto: "roda" });
  assert.match(r.texto, /sem agente pronto para esse modelo/);
  assert.match(r.texto, /reinicie o serviço da prospecção/);
});

test("BRAIN_MCP_SO=prospeccao: tools/list só tem as quatro prospeccao_* e outras tools falham", async (t) => {
  const p = spawn(process.execPath, [SERVIDOR], {
    env: { ...process.env, BRAIN_RAIZ: raiz(), BRAIN_PESSOA: "gustavo", BRAIN_MCP_SO: "prospeccao" },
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
  const rpc = (method, params = {}) => new Promise((ok) => {
    const id = ++seq;
    espera.set(id, ok);
    p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
  });
  const lista = await rpc("tools/list");
  assert.deepEqual(lista.result.tools.map((x) => x.name).sort(), [...NOMES_PROSPECCAO].sort());
  const r = await rpc("tools/call", { name: "registrar_falha", arguments: { frase: "x" } });
  assert.equal(r.result.isError, true);
  assert.match(r.result.content[0].text, /tool indisponível/);
});

test("prospeccao_respostas: desligar não manda o modelo padrão do env", async (t) => {
  const f = await falso(t, { "POST /respostas": { json: { ok: true, ligado: false, esperando: 0 } } });
  const chamar = mcp(t, "gustavo", { PROSPECCAO_PORTA: String(f.porta), BRAIN_MCP_MODELO_PROSPECCAO: "claude" });
  const r = await chamar("prospeccao_respostas", { ligar: false });
  assert.equal(r.texto, "Respostas desligadas.");
  assert.deepEqual(JSON.parse(f.pedidos[0].corpo), { ligar: false });
});

async function descricaoDoModelo(t, env) {
  const p = spawn(process.execPath, [SERVIDOR], {
    env: { ...process.env, BRAIN_RAIZ: raiz(), BRAIN_PESSOA: "gustavo", BRAIN_MCP_SO: "prospeccao", ...env },
    stdio: ["pipe", "pipe", "inherit"],
  });
  t.after(() => p.kill());
  const lista = await new Promise((ok) => {
    let buffer = "";
    p.stdout.on("data", (d) => {
      buffer += d;
      const i = buffer.indexOf("\n");
      if (i >= 0) ok(JSON.parse(buffer.slice(0, i)));
    });
    p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }) + "\n");
  });
  const tools = Object.fromEntries(lista.result.tools.map((x) => [x.name, x]));
  return ["prospeccao_pedir", "prospeccao_respostas"].map((n) => tools[n].inputSchema.properties.modelo.description);
}

test("schema do modelo cita o padrão efetivo: BRAIN_MCP_MODELO_PROSPECCAO válido, senão DeepSeek", async (t) => {
  for (const d of await descricaoDoModelo(t, { BRAIN_MCP_MODELO_PROSPECCAO: "claude" })) {
    assert.match(d, /o padrão é Claude/);
    assert.match(d, /"deepseek"/);
  }
  for (const valor of ["", "gpt"]) {
    for (const d of await descricaoDoModelo(t, { BRAIN_MCP_MODELO_PROSPECCAO: valor })) {
      assert.match(d, /o padrão é DeepSeek/);
      assert.match(d, /"claude"/);
    }
  }
});

// ---- perguntar_ao_agente só aparece para quem tem agente ----

function listaDeTools(t, pessoa, { agentes, pessoas }) {
  const r = mkdtempSync(join(tmpdir(), "brain-equipe-"));
  mkdirSync(join(r, "config"), { recursive: true });
  writeFileSync(arquivoPessoas(r), JSON.stringify(pessoas));
  if (agentes !== undefined) writeFileSync(join(r, "config", "agentes.json"), agentes);
  const p = spawn(process.execPath, [SERVIDOR], { env: { ...process.env, BRAIN_RAIZ: r, BRAIN_PESSOA: pessoa }, stdio: ["pipe", "pipe", "inherit"] });
  t.after(() => p.kill());
  return new Promise((ok) => {
    let buffer = "";
    p.stdout.on("data", (d) => {
      buffer += d;
      const i = buffer.indexOf("\n");
      if (i >= 0) ok(JSON.parse(buffer.slice(0, i)).result.tools.map((x) => x.name));
    });
    p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) + "\n");
  });
}
const AGENTES = JSON.stringify({ agentes: { financas: { nome: "Finanças", personagem: "revy", faz: "x", instrucoes: "", modelo: "openclaw", contas: "todas" } } });
const PESSOAS = { gustavo: { dono: true }, ana: { agentes: ["financas"] }, bia: {} };

test("m1: perguntar_ao_agente aparece para quem tem agente e some para quem não tem, para a reflexão e com o registro ilegível", async (t) => {
  assert.ok((await listaDeTools(t, "ana", { agentes: AGENTES, pessoas: PESSOAS })).includes("perguntar_ao_agente"));
  assert.ok((await listaDeTools(t, "gustavo", { agentes: AGENTES, pessoas: PESSOAS })).includes("perguntar_ao_agente"));
  for (const [pessoa, agentes] of [["bia", AGENTES], ["reflexao", AGENTES], ["ana", undefined], ["ana", "{ quebrado"]]) {
    const nomes = await listaDeTools(t, pessoa, { agentes, pessoas: PESSOAS });
    assert.ok(!nomes.includes("perguntar_ao_agente"), `${pessoa} ${agentes}`);
    assert.ok(nomes.includes("ler"), "as outras tools seguem");
  }
});

// ---- prospeccao_pausar / prospeccao_retomar: efeito local no banco, só com o módulo ligado, só o dono ----
import { arquivoAgentes } from "../comum/caminhos.mjs";
import { modoDaTool } from "../aprovacao/permissoes.mjs";
import { URL_TESTE, bancoDeTeste, semBanco } from "../testes/banco-teste.mjs";
import { lerControle } from "../prospeccao/controle.mjs";

function raizComAgentes({ modulo = true } = {}) {
  const r = raiz();
  writeFileSync(arquivoAgentes(r), JSON.stringify({ agentes: {
    vendas: { nome: "Vendas", personagem: "prospeccao", faz: "", instrucoes: "", contas: [], prospeccao: {} },
    comum: { nome: "Comum", personagem: "x", faz: "", instrucoes: "", contas: [] },
  } }));
  if (modulo) writeFileSync(join(r, "config", "cliente.json"), JSON.stringify({ modulos: { prospeccao: true } }));
  return r;
}

async function pedir(t, pessoa, r, env, metodo, params = {}) {
  const p = spawn(process.execPath, [SERVIDOR], { env: { ...process.env, BRAIN_RAIZ: r, BRAIN_PESSOA: pessoa, ...env }, stdio: ["pipe", "pipe", "inherit"] });
  t.after(() => p.kill());
  const resposta = new Promise((ok) => p.stdout.once("data", (d) => ok(JSON.parse(String(d).split("\n")[0]))));
  p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 1, method: metodo, params }) + "\n");
  return resposta;
}

test("prospeccao_pausar e _retomar: grava o controle do agente; só o dono; módulo desligado esconde a tool", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const env = { BRAIN_DB_URL: URL_TESTE, BRAIN_DB_ESQUEMA: banco.esquema };
  const r = raizComAgentes();
  const lista = await pedir(t, "gustavo", r, env, "tools/list");
  const nomes = lista.result.tools.map((x) => x.name);
  assert.ok(nomes.includes("prospeccao_pausar") && nomes.includes("prospeccao_retomar"));
  const chamar = (pessoa, name, args, raizUsada = r) => pedir(t, pessoa, raizUsada, env, "tools/call", { name, arguments: args }).then((x) => ({ erro: x.result.isError, texto: x.result.content[0].text }));
  const a = await chamar("gustavo", "prospeccao_pausar", { agente: "vendas" });
  assert.equal(a.erro, false);
  assert.match(a.texto, /pausad/i);
  assert.equal((await lerControle(banco, "vendas")).pausado, true);
  const b = await chamar("gustavo", "prospeccao_retomar", { agente: "vendas" });
  assert.equal(b.erro, false);
  assert.equal((await lerControle(banco, "vendas")).pausado, false);
  // agente que não é de prospecção, e quem não é o dono: nada muda
  assert.equal((await chamar("gustavo", "prospeccao_pausar", { agente: "comum" })).erro, true);
  assert.equal((await chamar("ana", "prospeccao_pausar", { agente: "vendas" })).erro, true);
  assert.equal((await lerControle(banco, "vendas")).pausado, false);
  // módulo desligado: a tool nem aparece nem roda
  const sem = raizComAgentes({ modulo: false });
  const listaSem = await pedir(t, "gustavo", sem, env, "tools/list");
  assert.ok(!listaSem.result.tools.some((x) => x.name.startsWith("prospeccao_pausar") || x.name === "prospeccao_retomar"));
  assert.equal((await chamar("gustavo", "prospeccao_pausar", { agente: "vendas" }, sem)).erro, true);
  assert.equal((await lerControle(banco, "vendas")).pausado, false);
});

test("uma rotina chama prospeccao_pausar sem o sim: a tool do brain conta como leitura", () => {
  assert.equal(modoDaTool("brain__prospeccao_pausar"), "leitura");
  assert.equal(modoDaTool("brain__prospeccao_retomar"), "leitura");
});

test("prospeccao_retomar com o serviço parado ainda retoma (o acordar é ignorado)", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const env = { BRAIN_DB_URL: URL_TESTE, BRAIN_DB_ESQUEMA: banco.esquema, PROSPECCAO_SERVICO_PASTA: join(tmpdir(), "sem-servico-n6") };
  const r = await pedir(t, "gustavo", raizComAgentes(), env, "tools/call", { name: "prospeccao_retomar", arguments: { agente: "vendas" } });
  assert.equal(r.result.isError, false);
});
