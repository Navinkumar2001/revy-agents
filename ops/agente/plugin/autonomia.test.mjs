// "Age sozinho" nos dois motores de verdade, com o banco: o gancho do gateway (plugin) e o hook do Claude Code, no mesmo arquivo de
// configuração e na mesma lista de destinos. Regra em ops/aprovacao/autonomia.mjs; agente inventado.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { raizDoMotor } from "../../comum/raizes.mjs";
import { anotarCitados, destinosNoBanco } from "../../aprovacao/autonomia.mjs";
import { URL_TESTE, bancoDeTeste, semBanco } from "../../testes/banco-teste.mjs";

const PLUGIN = pathToFileURL(join(raizDoMotor(), "ops", "agente", "plugin", "index.js")).href;
const HOOK = join(raizDoMotor(), "ops", "claude-code", "aprovacao-hook.mjs");
const AG = "zq-agente-7", CONVERSA = "11111111-2222-4333-8444-555555555555";
const EMAIL = "composio_ana__GMAIL_SEND_EMAIL";
const painel = { agentId: `ana--${AG}`, sessionKey: `agent:ana--${AG}:explicit:${CONVERSA}`, sessionId: CONVERSA, runId: "r1", trigger: "user" };
const zap = { agentId: `ana--${AG}`, sessionKey: `agent:ana--${AG}:telegram:direct:77`, sessionId: "s-tg", runId: "r2", trigger: "user", channel: "telegram", senderId: "77", chatId: "77" };

function montar(t, agente) {
  const ws = mkdtempSync(join(tmpdir(), "plugin-autonomia-"));
  t.after(() => rmSync(ws, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  for (const p of ["config", "estado", "estado-perfil"]) mkdirSync(join(ws, p));
  writeFileSync(join(ws, "config", "cliente.json"), JSON.stringify({ modulos: {} }));
  writeFileSync(join(ws, "config", "pessoas.json"), JSON.stringify({ ana: { dono: true } }));
  writeFileSync(join(ws, "config", "agentes.json"), JSON.stringify({ agentes: { [AG]: { nome: "Zq", contas: [], ...agente } } }));
  return ws;
}
const ambiente = (ws, banco) => ({ PATH: process.env.PATH, HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE, SYSTEMROOT: process.env.SYSTEMROOT, BRAIN_MOTOR: raizDoMotor(), BRAIN_WORKSPACE: ws, OPENCLAW_STATE_DIR: join(ws, "estado-perfil"), BRAIN_DB_URL: URL_TESTE, BRAIN_DB_ESQUEMA: banco.esquema });

// passos: [gancho, ctx, ev]. Devolve true quando a chamada foi barrada.
function gateway(ws, banco, passos) {
  const script = `
    const handlers = {};
    const api = { on(n, f) { (handlers[n] ??= []).push(f); }, logger: { error() {}, warn(m) { console.error(m); } } };
    const { default: plugin } = await import(${JSON.stringify(PLUGIN)});
    plugin.register(api);
    await new Promise((r) => setTimeout(r, 3000));
    const saidas = [];
    for (const [nome, ctx, ev] of ${JSON.stringify(passos)}) {
      let barrou = false;
      for (const f of handlers[nome] ?? []) { const x = await f(ev, ctx); if (x?.block) barrou = true; }
      saidas.push(barrou);
    }
    console.log(JSON.stringify(saidas));
    process.exit(0);`;
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", script], { env: ambiente(ws, banco), encoding: "utf8", timeout: 40000 });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout.trim().split("\n").pop());
}
const envio = (para) => ({ toolName: EMAIL, params: { recipient_email: para, subject: "x" }, toolCallId: "t1" });
const pedidos = async (banco) => (await banco.consultar("select dados from aprovacoes order by dados->>'criado'")).rows.map((r) => r.dados);

// O hook espera 10 min pela resposta: passar é sair com 0; pedido aberto no banco é a prova de que perguntou.
async function claude(ws, banco, para) {
  const antes = (await pedidos(banco)).length;
  const p = spawn(process.execPath, [HOOK, "--raiz", ws, "--estado", join(ws, "estado-perfil"), "--entrada", `ana--${AG}`, "--sessao", CONVERSA, "--conexoes", "composio"], { env: ambiente(ws, banco) });
  const saiu = new Promise((ok) => p.on("exit", ok));
  p.stdin.end(JSON.stringify({ tool_name: "mcp__composio__GMAIL_SEND_EMAIL", tool_input: { recipient_email: para } }));
  for (;;) {
    const fim = await Promise.race([saiu, new Promise((r) => setTimeout(r, 200, "ainda"))]);
    if (fim !== "ainda") return fim === 0 ? "passou" : "negou";
    if ((await pedidos(banco)).length > antes) { p.kill(); await saiu; return "pediu"; }
  }
}

test("gateway e Claude Code: destino citado passa sem pedido, destino de fora pede; desligar vale na próxima ação", { skip: semBanco, timeout: 120000 }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const ws = montar(t, { autonomia: "sozinho" });
  await anotarCitados(destinosNoBanco(async () => banco), { pessoa: "ana", chave: CONVERSA, texto: "manda para maria@x.com" });
  assert.deepEqual(gateway(ws, banco, [["before_tool_call", painel, envio("maria@x.com")], ["before_tool_call", painel, envio("mau@z.com")]]), [false, true]);
  assert.equal((await pedidos(banco)).length, 1);
  assert.equal(await claude(ws, banco, "maria@x.com"), "passou");
  assert.equal(await claude(ws, banco, "mau2@z.com"), "pediu");
  writeFileSync(join(ws, "config", "agentes.json"), JSON.stringify({ agentes: { [AG]: { nome: "Zq", contas: [] } } }));
  assert.deepEqual(gateway(ws, banco, [["before_tool_call", painel, { ...envio("maria@x.com"), params: { recipient_email: "maria@x.com", subject: "y" } }]]), [true]);
  assert.equal(await claude(ws, banco, "maria@x.com"), "pediu");
});

test("Telegram: o endereço que o dono escreve conta; rotina não passa; \"sempre deixar\" libera a ação só deste agente", { skip: semBanco, timeout: 120000 }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const ws = montar(t, { autonomia: "sozinho" });
  assert.deepEqual(gateway(ws, banco, [
    ["before_agent_reply", zap, { cleanedBody: "manda um e-mail para maria@x.com" }],
    ["before_tool_call", zap, envio("maria@x.com")],
    ["before_tool_call", zap, envio("mau@z.com")],
    ["before_tool_call", { ...zap, jobId: "j1", trigger: "cron", runId: "r9", sessionId: "s-cron" }, envio("maria@x.com")],
  ]), [false, false, true, true]);
  // Agora no modo que pergunta.
  const arquivo = join(ws, "config", "agentes.json");
  writeFileSync(arquivo, JSON.stringify({ agentes: { [AG]: { nome: "Zq", contas: [] }, outro: { nome: "O", contas: [] } } }));
  await banco.consultar("delete from aprovacoes");
  const chamada = { ...envio("maria@x.com"), params: { recipient_email: "maria@x.com", subject: "z" } };
  assert.deepEqual(gateway(ws, banco, [["before_tool_call", zap, chamada], ["before_agent_reply", zap, { cleanedBody: "sempre deixar" }], ["before_tool_call", zap, chamada], ["before_tool_call", zap, { ...chamada, params: { recipient_email: "maria@x.com", subject: "outro" } }]]), [true, false, false, false]);
  const { agentes } = JSON.parse(readFileSync(arquivo, "utf8"));
  assert.deepEqual(agentes[AG].sempre, ["composio__gmail_send_email"]);
  assert.equal(agentes.outro.sempre, undefined);
});
