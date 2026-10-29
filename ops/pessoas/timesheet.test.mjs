import { test } from "node:test";
import assert from "node:assert/strict";
import { clienteTimesheet } from "./timesheet.mjs";

// Cara de token e de senha, montados em pedaços para o arquivo não parecer guardar segredo.
const ACESSO = "acesso-" + "jwt-" + "x1y2z3";
const SENHA = "senha-" + "do-admin-" + "9f8e7d";
const TOKEN_MCP = "mcp_" + "a1b2".repeat(8);

function resposta(corpo, status = 200) {
  return new Response(JSON.stringify(corpo), { status, headers: { "content-type": "application/json" } });
}

// fetch falso: devolve as respostas da fila, na ordem, e anota cada chamada.
function falso(...respostas) {
  const chamadas = [];
  const fetch = async (url, opcoes = {}) => {
    chamadas.push({ url, metodo: opcoes.method ?? "GET", cabecalhos: opcoes.headers ?? {}, corpo: opcoes.body ? JSON.parse(opcoes.body) : undefined });
    const r = respostas.shift();
    if (!r) throw new Error("fetch falso sem resposta na fila: " + url);
    return typeof r === "function" ? r() : r;
  };
  return { fetch, chamadas };
}

function cliente(fetch) {
  return clienteTimesheet({ apiUrl: "https://ts.exemplo/api/", mcpUrl: "https://ts.exemplo/mcp", email: "dona@x.com", senha: SENHA, fetch });
}

const LOGIN = () => resposta({ access_token: ACESSO, user: { id: 1 } });
const USUARIOS = [
  { id: 7, name: "João Pedro", email: "Joao@X.com", role: "employee", is_active: true },
  { id: 8, name: "Inativa", email: "off@x.com", role: "employee", is_active: false },
];

test("login uma vez só, e o cabeçalho Authorization vai em cada rota de admin", async () => {
  const f = falso(LOGIN(), resposta(USUARIOS), resposta({ id: "t1", token: TOKEN_MCP }, 201), resposta({ ok: true }));
  const ts = cliente(f.fetch);
  await ts.acharUsuario("joao@x.com");
  await ts.emitirToken(7, "brain joao");
  await ts.revogarToken("t1");

  assert.equal(f.chamadas.filter((c) => c.url.endsWith("/auth/login")).length, 1);
  assert.deepEqual(f.chamadas[0].corpo, { email: "dona@x.com", password: SENHA });
  assert.equal(f.chamadas[0].url, "https://ts.exemplo/api/auth/login");
  for (const c of f.chamadas.slice(1)) assert.equal(c.cabecalhos.Authorization, `Bearer ${ACESSO}`);
  assert.deepEqual(f.chamadas.slice(1).map((c) => [c.metodo, c.url]), [
    ["GET", "https://ts.exemplo/api/admin/users"],
    ["POST", "https://ts.exemplo/api/admin/mcp-tokens"],
    ["DELETE", "https://ts.exemplo/api/admin/mcp-tokens/t1"],
  ]);
  assert.deepEqual(f.chamadas[2].corpo, { user_id: 7, label: "brain joao" });
});

test("acharUsuario ignora maiúscula e devolve só id, nome, email e papel", async () => {
  const f = falso(LOGIN(), resposta(USUARIOS));
  assert.deepEqual(await cliente(f.fetch).acharUsuario("JOAO@x.com"), { id: 7, name: "João Pedro", email: "Joao@X.com", role: "employee" });
});

test("acharUsuario falha se o email não existe ou se o usuário está inativo", async () => {
  for (const email of ["ninguem@x.com", "off@x.com"]) {
    const f = falso(LOGIN(), resposta(USUARIOS));
    await assert.rejects(cliente(f.fetch).acharUsuario(email), new RegExp(`usuário não encontrado no timesheet: ${email}`));
  }
});

test("emitirToken devolve id e token", async () => {
  const f = falso(LOGIN(), resposta({ id: "t9", user_id: 7, label: "x", created_at: "hoje", token: TOKEN_MCP }, 201));
  assert.deepEqual(await cliente(f.fetch).emitirToken(7, "x"), { id: "t9", token: TOKEN_MCP });
});

test("erro HTTP traz o status e a mensagem, sem token nem senha", async () => {
  const f = falso(LOGIN(), resposta({ error: "Colaborador não encontrado." }, 404));
  await assert.rejects(cliente(f.fetch).emitirToken(7, "x"), (err) => {
    assert.match(err.message, /404/);
    assert.match(err.message, /Colaborador não encontrado\./);
    for (const segredo of [ACESSO, SENHA, TOKEN_MCP]) assert.ok(!err.message.includes(segredo));
    return true;
  });
});

test("revogarToken com 404 lança um erro com status 404, sem token nem senha", async () => {
  const f = falso(LOGIN(), resposta({ error: "Token não encontrado." }, 404));
  await assert.rejects(cliente(f.fetch).revogarToken("t1"), (err) => {
    assert.equal(err.status, 404);
    for (const segredo of [ACESSO, SENHA, TOKEN_MCP]) assert.ok(!err.message.includes(segredo));
    return true;
  });
});

test("login recusado falha sem repetir a senha", async () => {
  const f = falso(resposta({ error: "Credenciais inválidas." }, 401));
  await assert.rejects(cliente(f.fetch).acharUsuario("a@x.com"), (err) => {
    assert.match(err.message, /401/);
    assert.ok(!err.message.includes(SENHA));
    return true;
  });
});

test("quemSouEu chama a tool quem_sou_eu com o token e devolve o objeto", async () => {
  const quem = { id: 7, nome: "João Pedro", papel: "employee", cargo: null };
  const f = falso(
    resposta({ jsonrpc: "2.0", id: 1, result: { protocolVersion: "2025-03-26", capabilities: {}, serverInfo: { name: "x", version: "1" } } }),
    resposta({ jsonrpc: "2.0", id: 2, result: { content: [{ type: "text", text: JSON.stringify(quem) }] } }),
  );
  assert.deepEqual(await cliente(f.fetch).quemSouEu(TOKEN_MCP), quem);

  assert.equal(f.chamadas.some((c) => c.url.endsWith("/auth/login")), false, "quemSouEu não usa o login de admin");
  for (const c of f.chamadas) {
    assert.equal(c.url, "https://ts.exemplo/mcp");
    assert.equal(c.metodo, "POST");
    assert.equal(c.cabecalhos.Authorization, `Bearer ${TOKEN_MCP}`);
    assert.equal(c.cabecalhos["Content-Type"], "application/json");
    assert.equal(c.cabecalhos.Accept, "application/json, text/event-stream");
  }
  assert.equal(f.chamadas[0].corpo.method, "initialize");
  assert.equal(f.chamadas.at(-1).corpo.method, "tools/call");
  assert.equal(f.chamadas.at(-1).corpo.params.name, "quem_sou_eu");
});

test("quemSouEu com token recusado (401) diz que o timesheet recusou, sem o token", async () => {
  const f = falso(resposta({ error: "Não autorizado." }, 401));
  await assert.rejects(cliente(f.fetch).quemSouEu(TOKEN_MCP), (err) => {
    assert.equal(err.message, "token recusado pelo timesheet");
    return true;
  });
});

test("quemSouEu com a tool em erro lança sem vazar o token", async () => {
  const f = falso(
    resposta({ jsonrpc: "2.0", id: 1, result: {} }),
    resposta({ jsonrpc: "2.0", id: 2, result: { isError: true, content: [{ type: "text", text: "falhou" }] } }),
  );
  await assert.rejects(cliente(f.fetch).quemSouEu(TOKEN_MCP), (err) => {
    assert.match(err.message, /quem_sou_eu/);
    assert.ok(!err.message.includes(TOKEN_MCP));
    return true;
  });
});
