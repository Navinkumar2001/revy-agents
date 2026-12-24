// Ganchos do plugin para os ajudantes (regra em ops/agente/ajudantes.mjs): abrir e esperar ajudante só na conversa
// do painel, e o ajudante nunca pede o "sim" (quem chamou pede). Mesmo molde de whatsapp.test.mjs: um subprocesso
// registra o plugin com uma api de mentira e roda todos os handlers de before_tool_call de cada chamada.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { raizDoMotor } from "../../comum/raizes.mjs";
import { vinculosNoBanco } from "../../aprovacao/rotinas.mjs";
import { URL_TESTE, bancoDeTeste, semBanco } from "../../testes/banco-teste.mjs";

const PLUGIN = pathToFileURL(join(raizDoMotor(), "ops", "agente", "plugin", "index.js")).href;
const SO_PAINEL = "Ajudantes só na conversa pelo painel.";
const CONVERSA = "11111111-2222-3333-4444-555555555555";
const DELEGADA = "66666666-7777-8888-9999-000000000000";
const BANCO_FORA = { BRAIN_DB_URL: "postgres://x:y@127.0.0.1:1/z", BRAIN_DB_ESQUEMA: "" };

function montar(t, modulos = { subagentes: true }) {
  const ws = mkdtempSync(join(tmpdir(), "plugin-ajudantes-"));
  t.after(() => rmSync(ws, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  for (const p of ["config", "estado", "estado-perfil", "estado/delegacoes/bia/agentes/pesquisa/sessoes"]) mkdirSync(join(ws, p), { recursive: true });
  writeFileSync(join(ws, "config", "cliente.json"), JSON.stringify({ modulos }));
  writeFileSync(join(ws, "config", "pessoas.json"), JSON.stringify({ bia: { dono: true } }));
  writeFileSync(join(ws, "config", "agentes.json"), JSON.stringify({ pesquisa: { nome: "Pesquisa" } }));
  // Delegação da Revy para bia--pesquisa: a sessão do agente aponta a conversa de onde veio (ops/agente/delegacao.mjs).
  writeFileSync(join(ws, "estado/delegacoes/bia/agentes/pesquisa/sessoes", `${DELEGADA}.chave`), "agent:bia:telegram:direct:1");
  return ws;
}

// chamadas: [ctx, toolName, params]. Devolve, por chamada, todos os resultados definidos dos handlers.
function rodar(ws, chamadas, banco = BANCO_FORA) {
  const script = `
    const handlers = {};
    const api = { on(n, f) { (handlers[n] ??= []).push(f); }, logger: { error() {}, warn() {} } };
    const { default: plugin } = await import(${JSON.stringify(PLUGIN)});
    plugin.register(api);
    await new Promise((r) => setTimeout(r, 3000));
    const saidas = [];
    for (const [ctx, toolName, params] of ${JSON.stringify(chamadas)}) {
      const r = [];
      for (const f of handlers.before_tool_call ?? []) { const x = await f({ toolName, params }, ctx); if (x !== undefined) r.push(x); }
      saidas.push(r);
    }
    console.log(JSON.stringify(saidas));
    process.exit(0);`;
  const env = {
    PATH: process.env.PATH, HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE, SYSTEMROOT: process.env.SYSTEMROOT,
    BRAIN_MOTOR: raizDoMotor(), BRAIN_WORKSPACE: ws, OPENCLAW_STATE_DIR: join(ws, "estado-perfil"), ...banco,
  };
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", script], { env, encoding: "utf8", timeout: 30000 });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout.trim().split("\n").pop());
}

const motivos = (rs) => rs.filter((x) => x?.block).map((x) => x.blockReason);
const painel = { agentId: "bia", sessionKey: `agent:bia:explicit:${CONVERSA}`, sessionId: CONVERSA, runId: "r1", trigger: "user" };
const ajudante = { agentId: "bia", sessionKey: "agent:bia:subagent:9a1b-22", sessionId: "s-filho", runId: "r2", trigger: "user" };
const abrir = { task: "ler a pasta A", collect: true };

test("fora do painel, e com o módulo desligado, abrir e esperar ajudante é barrado", (t) => {
  const ws = montar(t);
  const r = rodar(ws, [
    [{ ...painel, sessionKey: "agent:bia:telegram:direct:1", sessionId: "s-tg" }, "sessions_spawn", abrir],
    [{ ...painel, sessionKey: "agent:bia:whatsapp:direct:+5511", sessionId: "s-zap" }, "agents_wait", {}],
    [{ ...painel, jobId: "j1" }, "sessions_spawn", abrir],
    [{ ...painel, trigger: "cron" }, "agents_wait", {}],
    [{ ...painel, agentId: "bia--pesquisa", sessionKey: `agent:bia--pesquisa:explicit:${DELEGADA}`, sessionId: DELEGADA }, "sessions_spawn", abrir],
  ]);
  for (const [i, x] of r.entries()) assert.deepEqual(motivos(x), [SO_PAINEL], `chamada ${i}`);
  const desligado = rodar(montar(t, {}), [[painel, "sessions_spawn", abrir], [painel, "agents_wait", {}]]);
  for (const x of desligado) assert.deepEqual(motivos(x), [SO_PAINEL]);
});

test("ajudante não abre outro; sem collect o resultado viria depois do turno", (t) => {
  const ws = montar(t);
  const [neto, semCollect] = rodar(ws, [[ajudante, "sessions_spawn", abrir], [painel, "sessions_spawn", { task: "ler" }]]);
  assert.deepEqual(motivos(neto), ["Ajudante não abre outro ajudante."]);
  assert.deepEqual(motivos(semCollect), ["Abra o ajudante com collect: true e espere com agents_wait."]);
});

test("sem o banco para conferir se é rotina, o ajudante não abre", (t) => {
  const [r] = rodar(montar(t), [[painel, "sessions_spawn", abrir]]);
  assert.equal(motivos(r).length, 1);
  assert.match(motivos(r)[0], /não abri o ajudante/);
});

test("no ajudante, a ação que pediria o sim é barrada sem pedido de aprovação; tool comum passa", (t) => {
  const ws = montar(t);
  const [email, leitura] = rodar(ws, [
    [ajudante, "composio_bia__GMAIL_SEND_EMAIL", { recipient_email: "fornecedor@exemplo.com", subject: "Pedido" }],
    [ajudante, "read", { path: "a.md" }],
  ]);
  const m = motivos(email);
  assert.ok(m.some((x) => /^Precisa do sim do dono: .*fornecedor@exemplo\.com\. Não faça\. Devolva a quem te chamou o que faltou fazer\.$/.test(x)), JSON.stringify(m));
  // Com o banco fora, chegar ao registro daria "Não consegui registrar o pedido de aprovação".
  assert.ok(!m.some((x) => /registrar o pedido/.test(x)), JSON.stringify(m));
  assert.deepEqual(motivos(leitura), []);
});

test("com o banco: no painel o ajudante abre; na rotina não; o sim do ajudante não grava pedido", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  await vinculosNoBanco(async () => banco).marcar("s-rotina", { id: "c1", pessoa: "bia" });
  const ws = montar(t);
  const [abriu, esperou, rotina, email] = rodar(ws, [
    [painel, "sessions_spawn", abrir],
    [painel, "agents_wait", {}],
    [{ ...painel, sessionKey: "agent:bia:explicit:s-rotina", sessionId: "s-rotina" }, "sessions_spawn", abrir],
    [ajudante, "composio_bia__GMAIL_SEND_EMAIL", { recipient_email: "fornecedor@exemplo.com" }],
  ], { BRAIN_DB_URL: URL_TESTE, BRAIN_DB_ESQUEMA: banco.esquema });
  assert.deepEqual(motivos(abriu), []);
  assert.deepEqual(motivos(esperou), []);
  assert.deepEqual(motivos(rotina), [SO_PAINEL]);
  assert.ok(motivos(email).some((x) => x.startsWith("Precisa do sim do dono:")));
  assert.equal((await banco.consultar("select count(*)::int as n from aprovacoes")).rows[0].n, 0);
});
