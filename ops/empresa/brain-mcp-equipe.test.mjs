// perguntar_ao_agente no MCP do brain, com o servidor de verdade (stdio). No Claude Code do chat (BRAIN_MCP_SO=equipe) só essa
// tool aparece, e quem pergunta vem do ambiente (BRAIN_MCP_CHAVE), nunca dos argumentos. Ids de agente inventados. Nenhum caso
// aqui chega a rodar um agente: todos param antes, em recusa.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { arquivoAgentes, arquivoPessoas } from "../comum/caminhos.mjs";
import { FRASE_SEM_CONVERSA } from "../agente/delegacao.mjs";

const SERVIDOR = join(dirname(fileURLToPath(import.meta.url)), "brain-mcp.mjs");
const CONVERSA = "3a1b2c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d";

function montar(t) {
  const r = mkdtempSync(join(tmpdir(), "brain-mcp-equipe-"));
  t.after(() => rmSync(r, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  mkdirSync(join(r, "config"), { recursive: true });
  writeFileSync(arquivoPessoas(r), JSON.stringify({ dono1: { dono: true }, bia: { agentes: ["zq-a", "zq-b"] } }));
  writeFileSync(arquivoAgentes(r), JSON.stringify({ agentes: {
    "zq-a": { nome: "ZQ-A", personagem: "x", faz: "Cuida de A.", instrucoes: "", contas: [] },
    "zq-b": { nome: "ZQ-B", personagem: "x", faz: "Cuida de B.", instrucoes: "", contas: [] },
    "zq-x": { nome: "ZQ-X", personagem: "x", faz: "Só do dono.", instrucoes: "", contas: [] },
  } }));
  return r;
}

async function pedir(t, pessoa, r, env, metodo, params = {}) {
  const p = spawn(process.execPath, [SERVIDOR], { env: { ...process.env, BRAIN_RAIZ: r, BRAIN_PESSOA: pessoa, BRAIN_MCP_SO: "", BRAIN_MCP_CHAVE: "", ...env }, stdio: ["pipe", "pipe", "inherit"] });
  t.after(() => p.kill());
  const resposta = new Promise((ok) => p.stdout.once("data", (d) => ok(JSON.parse(String(d).split("\n")[0]))));
  p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 1, method: metodo, params }) + "\n");
  return resposta;
}
const chamar = async (t, r, env, args) => (await pedir(t, "bia", r, env, "tools/call", { name: "perguntar_ao_agente", arguments: args })).result.content[0].text;
const DO_ZQA = { BRAIN_MCP_SO: "equipe", BRAIN_MCP_AGENTE: "zq-a", BRAIN_MCP_CHAVE: `agent:bia--zq-a:explicit:${CONVERSA}` };

test("equipe: o Claude Code do chat vê só o perguntar_ao_agente, com a Revy e os agentes da pessoa no texto", async (t) => {
  const r = montar(t);
  const { tools } = (await pedir(t, "bia", r, DO_ZQA, "tools/list")).result;
  assert.deepEqual(tools.map((x) => x.name), ["perguntar_ao_agente"]);
  const d = tools[0].description;
  assert.match(d, /Agentes: Revy \("revy"\); ZQ-A \("zq-a"\): Cuida de A\.; ZQ-B \("zq-b"\): Cuida de B\.\.$/);
  assert.doesNotMatch(d, /ZQ-X/); // colaboradora não vê agente do dono que não é dela
  assert.match(d, /Perguntar não pede o "sim"/);
  assert.deepEqual(Object.keys(tools[0].inputSchema.properties), ["agente", "pedido"]);
});

test("equipe: quem pergunta vem do ambiente; chave, sessão e turno nos argumentos não contam", async (t) => {
  const r = montar(t);
  // Se a chave forjada (a da Revy) valesse, o zq-a seria um alvo válido. Vale a do ambiente: o zq-a pergunta a si mesmo.
  const forjada = { agente: "zq-a", pedido: "x", chave: "agent:bia:telegram:direct:1", sessao: "s", turno: "t" };
  assert.match(await chamar(t, r, DO_ZQA, forjada), /^Você é ZQ-A: não dá para perguntar a si mesmo/);
  // Sem a chave no ambiente, recusa, mesmo com uma chave boa nos argumentos.
  assert.equal(await chamar(t, r, { ...DO_ZQA, BRAIN_MCP_CHAVE: "" }, forjada), FRASE_SEM_CONVERSA);
  // Colaboradora não alcança o agente do dono.
  assert.equal(await chamar(t, r, DO_ZQA, { agente: "ZQ-X", pedido: "x" }), "Você ainda não tem acesso ao ZQ-X. Peça ao dono1.");
  assert.equal(existsSync(join(r, "privado")), false);
});

test("gateway: chave de outra pessoa nos argumentos (sem o gancho do plugin) recusa sem gravar", async (t) => {
  const r = montar(t);
  for (const chave of ["agent:dono1:telegram:direct:555", "agent:dono1--zq-x:explicit:abc", undefined])
    assert.equal(await chamar(t, r, {}, { agente: "zq-b", pedido: "x", chave }), FRASE_SEM_CONVERSA, String(chave));
  assert.equal(existsSync(join(r, "privado")), false);
});
