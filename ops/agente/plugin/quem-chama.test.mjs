// O selo de quem chamou uma tool do brain sai do contexto do gateway, por cima do que o modelo mandar, e sobrevive aos outros
// ganchos: o OpenClaw fica com os params do último, inteiros. Mesmo molde de oferta.test.mjs, com uma api de mentira.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { raizDoMotor } from "../../comum/raizes.mjs";
import { CAMPO, quemChamou } from "../quem-chama.mjs";
import { pastaDasDelegacoes, sessaoDaDelegacao } from "../delegacao.mjs";

const PLUGIN = pathToFileURL(join(raizDoMotor(), "ops", "agente", "plugin", "index.js")).href;
const CONVERSA = "3a1b2c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d";
const ctx = { agentId: "ana--zelador", sessionKey: `agent:ana--zelador:explicit:${CONVERSA}`, sessionId: CONVERSA, runId: "r1" };

function rodar(t, chamadas, preparar = () => {}) {
  const ws = mkdtempSync(join(tmpdir(), "plugin-selo-"));
  t.after(() => rmSync(ws, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  for (const p of ["config", "estado-perfil"]) mkdirSync(join(ws, p), { recursive: true });
  writeFileSync(join(ws, "config", "pessoas.json"), JSON.stringify({ ana: { dono: true } }));
  writeFileSync(join(ws, "config", "agentes.json"), JSON.stringify({ agentes: { zelador: { nome: "Zelador", personagem: "ideias", contas: [] } } }));
  preparar(ws);
  const script = `
    const handlers = {}, avisos = [];
    const api = { on(n, f) { (handlers[n] ??= []).push(f); }, logger: { error() {}, warn(m) { avisos.push(m); } } };
    const { default: plugin } = await import(${JSON.stringify(PLUGIN)});
    plugin.register(api);
    const saidas = [];
    for (const [ctx, toolName, params] of ${JSON.stringify(chamadas)}) {
      let ultimo = null;
      for (const f of handlers.before_tool_call) { const x = await f({ toolName, params }, ctx); if (x?.block) { ultimo = x; break; } if (x?.params) ultimo = x.params; }
      saidas.push(ultimo);
    }
    console.log(JSON.stringify(saidas));
    process.exit(0);`;
  const env = { ...process.env, BRAIN_DB_URL: "postgres://x:y@127.0.0.1:1/z", BRAIN_DB_ESQUEMA: "", BRAIN_MOTOR: raizDoMotor(), BRAIN_WORKSPACE: ws, OPENCLAW_STATE_DIR: join(ws, "estado-perfil") };
  delete env.BRAIN_RAIZ;
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", script], { env, encoding: "utf8", timeout: 60000 });
  assert.equal(r.status, 0, r.stderr);
  return { ws, saidas: JSON.parse(r.stdout.trim().split("\n").pop()) };
}

test("toda tool do brain sai com o selo do contexto, e o que o modelo escreveu não vale", (t) => {
  const tools = ["ler", "listar", "buscar", "propor", "propor_edicao", "propor_cron", "propor_skill", "recusou_skill", "perguntar_ao_agente", "aprender", "tarefa_listar", "crons", "tool_que_ainda_nao_existe"];
  const forjado = { caminho: "MEMORY.md", [CAMPO]: "inventado", entrada: "ana" };
  const { ws, saidas } = rodar(t, [...tools.map((n) => [ctx, `brain_ana__${n}`, forjado]), [ctx, "web_fetch", { url: "https://x" }], [{ ...ctx, agentId: undefined }, "brain_ana__ler", forjado]]);
  tools.forEach((tool, i) => {
    assert.deepEqual(quemChamou(ws, saidas[i][CAMPO], { pessoa: "ana", tool }), ["zelador"], tool);
    assert.equal(saidas[i].caminho, "MEMORY.md", tool);
  });
  // O gancho que já punha a chave da conversa segue pondo, junto do selo.
  assert.equal(saidas[tools.indexOf("perguntar_ao_agente")].chave, ctx.sessionKey);
  assert.equal(saidas.at(-2), null); // tool que não é do brain não ganha params
  assert.deepEqual(quemChamou(ws, saidas.at(-1)[CAMPO], { pessoa: "ana", tool: "ler" }), []); // sem agente no contexto: ninguém
});

test("a mesma chamada repetida leva o mesmo selo, para o gateway perceber o modelo em círculos", (t) => {
  const { saidas } = rodar(t, [[ctx, "brain_ana__ler", { caminho: "a.md" }], [ctx, "brain_ana__ler", { caminho: "a.md" }]]);
  assert.deepEqual(saidas[0], saidas[1]);
});

test("GitHub: quem não vê todos os projetos não usa a conexão, nem pedindo à Revy", (t) => {
  const preparar = (ws) => {
    writeFileSync(join(ws, "config", "projetos-agentes.json"), JSON.stringify({ zelador: [] }));
    writeFileSync(join(ws, "config", "agentes.json"), JSON.stringify({ agentes: { zelador: { nome: "Zelador", personagem: "ideias", contas: [] }, corredor: { nome: "Corredor", personagem: "ideias", contas: [] } } }));
    spawnSync("git", ["init", "-q", ws]); spawnSync("git", ["-C", ws, "remote", "add", "origin", "git@github.com:ana/brain.git"]);
    const sessao = sessaoDaDelegacao(ctx.sessionKey, "revy"), pasta = pastaDasDelegacoes(ws, "ana", "revy");
    mkdirSync(join(pasta, "sessoes"), { recursive: true });
    writeFileSync(join(pasta, "sessoes", `${sessao}.chave`), ctx.sessionKey);
    writeFileSync(join(pasta, "00000001-1111-4222-8333-444444444444.pedido.json"), JSON.stringify({ pessoa: "ana", agente: "revy", sessao, chave: ctx.sessionKey, pedido: "x", quem: "zelador", pai: null, via: "revy", corrente: { id: "a".repeat(32), esperando: ["zelador"], ancestrais: [] } }));
  };
  const sessao = sessaoDaDelegacao(ctx.sessionKey, "revy"), revy = { agentId: "ana", sessionKey: `agent:ana:explicit:${CONVERSA}`, sessionId: CONVERSA, runId: "r2" };
  const chamada = { agentId: "ana--revy", sessionKey: `agent:ana--revy:explicit:${sessao}`, sessionId: sessao, runId: "r3" }, corredor = { agentId: "ana--corredor", sessionKey: `agent:ana--corredor:explicit:${CONVERSA}`, sessionId: CONVERSA, runId: "r4" };
  const { saidas } = rodar(t, [[ctx, "composio_ana--zelador__GITHUB_LIST_PULL_REQUESTS", {}], [ctx, "github__search", {}], [chamada, "composio_ana--revy__GITHUB_LIST_PULL_REQUESTS", {}],
    [revy, "composio_ana__GITHUB_LIST_PULL_REQUESTS", {}], [corredor, "composio_ana--corredor__GITHUB_LIST_PULL_REQUESTS", {}], [ctx, "composio_ana--zelador__GMAIL_FETCH_EMAILS", {}]], preparar);
  assert.deepEqual(saidas.map((s) => s?.block === true), [true, true, true, false, false, false], JSON.stringify(saidas));
  assert.match(saidas[2].blockReason, /não vê todos os projetos/);
});
