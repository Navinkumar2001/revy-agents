// config/mcps.json: MCPs que o workspace declara (código do cliente, fora do motor). Fixture em pasta temporária.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lerMcpsDoWorkspace } from "./mcps-workspace.mjs";
import { lerErros } from "../comum/erros.mjs";
import { precisaDeSim } from "../aprovacao/aprovacao.mjs";

function ws({ mcps, arquivos = ["mcps/x.mjs"], pessoas = { ana: { dono: true }, bia: {} } } = {}) {
  const raiz = mkdtempSync(join(tmpdir(), "mcps-ws-"));
  mkdirSync(join(raiz, "config"), { recursive: true });
  mkdirSync(join(raiz, "mcps"), { recursive: true });
  for (const a of arquivos) writeFileSync(join(raiz, a), "// mcp\n");
  writeFileSync(join(raiz, "config", "pessoas.json"), JSON.stringify(pessoas));
  if (mcps !== undefined) writeFileSync(join(raiz, "config", "mcps.json"), typeof mcps === "string" ? mcps : JSON.stringify(mcps));
  return raiz;
}
const ENV = { A: "valor" };

test("MCP válido entra", () => {
  const raiz = ws({ mcps: { pluggy: { arquivo: "mcps/x.mjs", env: ["A"], quem: "dono" } } });
  assert.deepEqual(lerMcpsDoWorkspace(raiz, { env: ENV, registrar: () => assert.fail("não devia registrar") }),
    { pluggy: { arquivo: "mcps/x.mjs", env: ["A"], quem: "dono" } });
});

test("quem pode ser todos ou lista de pessoas que existem", () => {
  const raiz = ws({ mcps: { um: { arquivo: "mcps/x.mjs", env: [], quem: "todos" }, dois: { arquivo: "mcps/x.mjs", env: [], quem: ["bia"] } } });
  assert.deepEqual(Object.keys(lerMcpsDoWorkspace(raiz, { env: {}, registrar: () => assert.fail("não devia registrar") })), ["um", "dois"]);
});

test("sem config/mcps.json, nenhum MCP e nenhum erro", () => {
  assert.deepEqual(lerMcpsDoWorkspace(ws(), { env: ENV, registrar: () => assert.fail("não devia registrar") }), {});
});

const INVALIDOS = {
  "arquivo que não existe": { m: { arquivo: "mcps/nao-existe.mjs", env: ["A"], quem: "dono" } },
  "arquivo fora do workspace (../x.mjs)": { m: { arquivo: "../x.mjs", env: ["A"], quem: "dono" } },
  "variável faltando": { m: { arquivo: "mcps/x.mjs", env: ["A", "FALTA"], quem: "dono" } },
  "quem desconhecido": { m: { arquivo: "mcps/x.mjs", env: ["A"], quem: ["carla"] } },
  "nome reservado brain_ana": { brain_ana: { arquivo: "mcps/x.mjs", env: ["A"], quem: "dono" } },
  "nome reservado playwright": { playwright: { arquivo: "mcps/x.mjs", env: ["A"], quem: "dono" } },
  "nome reservado github_escrita": { github_escrita: { arquivo: "mcps/x.mjs", env: ["A"], quem: "dono" } },
};
for (const [caso, mcps] of Object.entries(INVALIDOS)) {
  test(`inválido fica de fora e registra: ${caso}`, () => {
    const erros = [];
    assert.deepEqual(lerMcpsDoWorkspace(ws({ mcps }), { env: ENV, registrar: (_, e) => erros.push(e) }), {});
    assert.equal(erros.length, 1);
    assert.equal(erros[0].tipo, "mcp-invalido");
    assert.equal(erros[0].origem, "mcps");
  });
}

test("um inválido não derruba os outros", () => {
  const raiz = ws({ mcps: { bom: { arquivo: "mcps/x.mjs", env: ["A"], quem: "dono" }, ruim: { arquivo: "mcps/y.mjs", env: [], quem: "dono" } } });
  assert.deepEqual(Object.keys(lerMcpsDoWorkspace(raiz, { env: ENV, registrar: () => {} })), ["bom"]);
});

test("mcps.json que não é JSON registra e não lança", () => {
  const erros = [];
  assert.deepEqual(lerMcpsDoWorkspace(ws({ mcps: "{ quebrado" }), { env: ENV, registrar: (_, e) => erros.push(e) }), {});
  assert.equal(erros.length, 1);
});

test("com o registrarErro de verdade, MCP inválido não lança e grava no log do mês", () => {
  const raiz = ws({ mcps: { m: { arquivo: "mcps/nao-existe.mjs", env: [], quem: "dono" } } });
  assert.deepEqual(lerMcpsDoWorkspace(raiz, { env: {} }), {});
  assert.equal(lerErros(raiz, { origem: "mcps" }).length, 1);
});

test("MCP do workspace não pede sim (as tools de leitura passam direto)", () => {
  for (const t of ["fatura_Banco Exemplo", "investimentos_xp"]) assert.equal(precisaDeSim(`pluggy__${t}`, {}), null, t);
});
