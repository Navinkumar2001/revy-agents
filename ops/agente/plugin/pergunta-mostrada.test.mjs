// O "sim" escrito no canal só decide o pedido cuja pergunta saiu nele. A pergunta troca a resposta final do agente
// (ops/aprovacao/troca.mjs); pedido aberto que ninguém leu ali espera o painel, ou a pergunta sair.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { raizDoMotor } from "../../comum/raizes.mjs";
import { URL_TESTE, bancoDeTeste, semBanco } from "../../testes/banco-teste.mjs";

const PLUGIN = pathToFileURL(join(raizDoMotor(), "ops", "agente", "plugin", "index.js")).href;
const DM = "agent:dona:telegram:direct:555", DELEGADA = "66666666-7777-4888-9999-000000000000";
const dm = { agentId: "dona", channel: "telegram", sessionKey: DM, sessionId: "s-tg", runId: "r1", chatId: "555" };
const doAgente = { agentId: "dona--zq-c", sessionKey: `agent:dona--zq-c:explicit:${DELEGADA}`, sessionId: DELEGADA, runId: "r2" };
const mandar = (para) => ({ toolName: "composio__GMAIL_SEND_EMAIL", params: { recipient_email: para, subject: "Resumo", body: "x" } });
const final = (texto) => ["reply_payload_sending", { conversationId: "555" }, { kind: "final", sessionKey: DM, payload: { text: texto } }];
const sim = ["before_agent_reply", dm, { cleanedBody: "sim" }];

// `passos`: [gancho, ctx, ev], ou ["relogio", ms] para o tempo passar entre um e outro.
async function rodar(t, passos) {
  const banco = await bancoDeTeste(t, { migrado: true });
  const ws = mkdtempSync(join(tmpdir(), "plugin-mostrada-"));
  t.after(() => rmSync(ws, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  const sessoes = join(ws, "estado", "delegacoes", "dona", "agentes", "zq-c", "sessoes");
  for (const p of [join(ws, "config"), join(ws, "estado-perfil"), sessoes]) mkdirSync(p, { recursive: true });
  writeFileSync(join(ws, "config", "pessoas.json"), JSON.stringify({ dona: { dono: true, telegram: { id: 555 } } }));
  writeFileSync(join(ws, "config", "agentes.json"), JSON.stringify({ agentes: { "zq-c": { nome: "ZQ-C" } } }));
  writeFileSync(join(sessoes, `${DELEGADA}.chave`), DM);
  const script = `
    const handlers = {}, relogio = Date.now;
    let adiante = 0;
    Date.now = () => relogio() + adiante;
    const api = { on(n, f) { (handlers[n] ??= []).push(f); }, logger: { error() {}, warn() {} } };
    const { default: plugin } = await import(${JSON.stringify(PLUGIN)});
    plugin.register(api);
    await new Promise((r) => setTimeout(r, 3000));
    const saidas = [];
    for (const [nome, ctx, ev] of ${JSON.stringify(passos)}) {
      if (nome === "relogio") { adiante += ctx; continue; }
      let r;
      for (const f of handlers[nome] ?? []) { const x = await f(ev ?? {}, ctx); if (x !== undefined && r === undefined) r = x; }
      saidas.push(r ?? null);
      await new Promise((r) => setTimeout(r, 5));
    }
    console.log(JSON.stringify(saidas));
    process.exit(0);`;
  const env = { ...process.env, BRAIN_MOTOR: raizDoMotor(), BRAIN_WORKSPACE: ws, OPENCLAW_STATE_DIR: join(ws, "estado-perfil"), BRAIN_DB_URL: URL_TESTE, BRAIN_DB_ESQUEMA: banco.esquema };
  delete env.BRAIN_RAIZ;
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", script], { env, encoding: "utf8", timeout: 30000 });
  assert.equal(r.status, 0, r.stderr);
  const { rows } = await banco.consultar("select dados from aprovacoes");
  const estadoDe = (para) => rows.map((l) => l.dados).find((d) => JSON.stringify(d.detalhes).includes(para))?.estado;
  return { saidas: JSON.parse(r.stdout.trim().split("\n").pop()), estadoDe };
}

test("clique que não diz em que botão é barrado com o motivo; com o nome, segue a regra de sempre", { skip: semBanco }, async (t) => {
  const clicar = (params) => ["before_tool_call", dm, { toolName: "playwright__browser_click", params }];
  const { saidas } = await rodar(t, [clicar({ target: "e12" }), clicar({ target: "e12", element: "link Ver detalhes" }), clicar({ target: "e12", element: "Comprar" })]);
  assert.equal(saidas[0]?.block, true);
  assert.match(saidas[0].blockReason, /element/);
  assert.equal(saidas[1], null);
  assert.equal(saidas[2].block, true);
});

test("com dois pedidos na conversa, o sim decide o que está escrito na pergunta, não o último aberto", { skip: semBanco }, async (t) => {
  const { saidas, estadoDe } = await rodar(t, [
    ["before_tool_call", dm, mandar("socia@exemplo.com")],
    ["before_tool_call", dm, mandar("outro@exemplo.com")],
    ["before_tool_call", dm, mandar("socia@exemplo.com")],
    final("Posso mandar?"), sim,
  ]);
  assert.match(saidas[3].payload.text, /socia@exemplo\.com/);
  assert.equal(estadoDe("socia@exemplo.com"), "aceito");
  assert.equal(estadoDe("outro@exemplo.com"), "pendente");
});

test("pergunta que não chegou a sair: o sim dado ao texto do agente não aprova o pedido", { skip: semBanco }, async (t) => {
  const { saidas, estadoDe } = await rodar(t, [
    ["before_tool_call", dm, mandar("outro@exemplo.com")],
    ["relogio", 130_000],
    final("Quer o resumo aqui mesmo?"), sim,
    // O agente repete a chamada, a pergunta sai, e aí o sim vale.
    ["before_tool_call", dm, mandar("outro@exemplo.com")],
    final("Posso mandar?"),
  ]);
  assert.equal(saidas[1], null, "saiu o texto do agente");
  assert.equal(estadoDe("outro@exemplo.com"), "pendente");
  assert.match(saidas[4].payload.text, /outro@exemplo\.com/);
});

test("pedido do agente chamado por outro: a pergunta sai na conversa de quem começou, e só então o sim decide", { skip: semBanco }, async (t) => {
  const antes = await rodar(t, [["before_tool_call", doAgente, mandar("outro@exemplo.com")], sim]);
  assert.equal(antes.estadoDe("outro@exemplo.com"), "pendente");
  const depois = await rodar(t, [["before_tool_call", doAgente, mandar("outro@exemplo.com")], final("O ZQ-C quer mandar um resumo. Pode?"), sim]);
  assert.match(depois.saidas[1].payload.text, /outro@exemplo\.com/);
  assert.equal(depois.estadoDe("outro@exemplo.com"), "aceito");
});
