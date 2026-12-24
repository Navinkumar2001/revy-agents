// Ganchos do plugin para os agentes que conversam entre si (regra em ops/agente/delegacao.mjs): a chave, a sessão e o turno de
// perguntar_ao_agente vêm do contexto, por cima do que o modelo mandar; na sessão aberta por outro agente, comando, script e
// prospecção ficam barrados; e o cartão do "sim" do agente chamado aparece também na conversa do painel de quem começou a
// corrente. Mesmo molde de ajudantes.test.mjs: um subprocesso registra o plugin com uma api de mentira.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { raizDoMotor } from "../../comum/raizes.mjs";
import { FRASE_BARRADO_NA_DELEGACAO, FRASE_SO_LEITURA_DO_CHAT } from "../delegacao.mjs";
import { URL_TESTE, bancoDeTeste, semBanco } from "../../testes/banco-teste.mjs";

const PLUGIN = pathToFileURL(join(raizDoMotor(), "ops", "agente", "plugin", "index.js")).href;
const CONVERSA = "11111111-2222-3333-4444-555555555555";
const DELEGADA = "66666666-7777-8888-9999-000000000000";
const DA_REVY = "77777777-8888-4999-8aaa-bbbbbbbbbbbb";
const VAZIA = "88888888-9999-4aaa-8bbb-cccccccccccc";
const SESSOES = (agente) => `estado/delegacoes/bia/agentes/${agente}/sessoes`;
// A corrente começou na conversa do painel com o agente zq-a (ids inventados).
const ORIGEM = `agent:bia--zq-a:explicit:${CONVERSA}`;
const BANCO_FORA = { BRAIN_DB_URL: "postgres://x:y@127.0.0.1:1/z", BRAIN_DB_ESQUEMA: "" };

function montar(t) {
  const ws = mkdtempSync(join(tmpdir(), "plugin-delegacao-"));
  t.after(() => rmSync(ws, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  for (const p of ["config", "estado", "estado-perfil", SESSOES("zq-c"), SESSOES("zq-d"), SESSOES("revy")]) mkdirSync(join(ws, p), { recursive: true });
  writeFileSync(join(ws, "config", "cliente.json"), JSON.stringify({ modulos: {} }));
  writeFileSync(join(ws, "config", "pessoas.json"), JSON.stringify({ bia: { dono: true } }));
  writeFileSync(join(ws, "config", "agentes.json"), JSON.stringify({ "zq-a": { nome: "ZQ-A" }, "zq-c": { nome: "ZQ-C" } }));
  // zq-c rodando por delegação: a sessão aponta a conversa de onde veio a corrente (no estado do motor, fora de toda pasta
  // de agente). zq-d tem o arquivo vazio: continua delegada. A Revy chamada (bia--revy) não precisa de arquivo.
  writeFileSync(join(ws, SESSOES("zq-c"), `${DELEGADA}.chave`), ORIGEM);
  writeFileSync(join(ws, SESSOES("zq-c"), `${DELEGADA}.via`), "zq-b");
  writeFileSync(join(ws, SESSOES("zq-d"), `${VAZIA}.chave`), "");
  // Arquivo da Revy com a sessão do painel dela: a entrada da Revy (bia) nunca é delegada.
  writeFileSync(join(ws, SESSOES("revy"), `${DA_REVY}.chave`), ORIGEM);
  return ws;
}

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
      for (const f of handlers.before_tool_call ?? []) { const x = await f({ toolName, params, toolCallId: "t1" }, ctx); if (x !== undefined) r.push(x); }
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

// Os do último gancho que devolveu (como o OpenClaw), sem o selo de quem chamou (quem-chama.test.mjs).
const paramsFinais = (rs) => { const { _quem, ...params } = rs.findLast((x) => x?.params).params; return params; };
const motivos = (rs) => rs.filter((x) => x?.block).map((x) => x.blockReason);
const painelDoA = { agentId: "bia--zq-a", sessionKey: ORIGEM, sessionId: CONVERSA, runId: "r1", trigger: "user" };
const zqC = { agentId: "bia--zq-c", sessionKey: `agent:bia--zq-c:explicit:${DELEGADA}`, sessionId: DELEGADA, runId: "r2", trigger: "user" };
const revyChamada = { agentId: "bia--revy", sessionKey: "agent:bia--revy:explicit:12345678-2222-4333-8444-555555555555", sessionId: "12345678-2222-4333-8444-555555555555", runId: "r3", trigger: "user" };
const revyNoPainel = { agentId: "bia", sessionKey: `agent:bia:explicit:${DA_REVY}`, sessionId: DA_REVY, runId: "r4", trigger: "user" };
const zqDVazia = { agentId: "bia--zq-d", sessionKey: `agent:bia--zq-d:explicit:${VAZIA}`, sessionId: VAZIA, runId: "r5", trigger: "user" };

test("perguntar_ao_agente: a chave, a sessão e o turno do contexto vencem os que o modelo forjou", (t) => {
  const [r] = rodar(montar(t), [[zqC, "brain_bia__perguntar_ao_agente", { agente: "zq-d", pedido: "x", chave: "agent:bia:telegram:direct:1", sessao: "forjada", turno: "forjado" }]]);
  const params = paramsFinais(r);
  assert.deepEqual(params, { agente: "zq-d", pedido: "x", chave: zqC.sessionKey, sessao: DELEGADA, turno: "r2" });
  assert.deepEqual(motivos(r), []);
});

test("tarefa_*: a chave é a da conversa do contexto, nunca a do modelo; sem contexto vai nula e o painel recusa", (t) => {
  const [r, sem] = rodar(montar(t), [
    [{ ...painelDoA, sessionKey: "agent:bia--zq-a:telegram:direct:1" }, "brain_bia__tarefa_aprovar_plano", { numero: 3, chave: "agent:bia--zq-a:telegram:direct:2" }],
    [{ agentId: "bia--zq-a" }, "brain_bia__tarefa_cancelar", { numero: 3, chave: "forjada" }],
  ]);
  assert.deepEqual(paramsFinais(r), { numero: 3, chave: "agent:bia--zq-a:telegram:direct:1" });
  assert.deepEqual(paramsFinais(sem), { numero: 3, chave: null });
});

test("pergunta vinda do chat das tarefas: o agente chamado não grava; com o chat desligado, ou de outra origem, grava como sempre", (t) => {
  const ws = montar(t), chamadas = [[zqC, "write", { path: "a.md" }], [zqC, "brain_bia__propor_edicao", {}], [zqC, "brain_bia__propor_cron", {}], [zqC, "brain_bia__aprender", {}], [zqDVazia, "edit", {}], [zqC, "brain_bia__ler", {}], [painelDoA, "write", { path: "a.md" }], [revyNoPainel, "write", { path: "a.md" }]];
  const barra = () => rodar(ws, chamadas).map((r) => motivos(r).includes(FRASE_SO_LEITURA_DO_CHAT));
  assert.deepEqual(barra(), Array(8).fill(false));
  const ligar = (id) => {
    writeFileSync(join(ws, "config", "cliente.json"), JSON.stringify({ modulos: { desenvolvedor: true } }));
    writeFileSync(join(ws, "config", "agentes.json"), JSON.stringify({ agentes: { "zq-a": { nome: "ZQ-A", esteira: {} }, "zq-c": { nome: "ZQ-C" }, "zq-e": { nome: "ZQ-E", esteira: {} }, [id]: { nome: id, esteira: { chat: true } } } }));
  };
  ligar("zq-a");
  assert.deepEqual(barra(), [true, true, true, true, true, false, false, false]);
  ligar("zq-e");
  assert.deepEqual(barra(), [false, false, false, false, true, false, false, false], "origem ilegível conta como se fosse do chat");
});

test("sessão aberta por outro agente: comando, script e prospecção barrados (a Revy chamada também); fora dela, não", (t) => {
  const ws = montar(t);
  const [cmdRevy, script, prosp, leitura, cmdPainel, vazia, codeMode] = rodar(ws, [
    [revyChamada, "exec", { command: "curl https://exemplo.invalid" }],
    [zqC, "brain_bia__rodar", { skill: "x", acao: "y" }],
    [revyChamada, "brain_bia__prospeccao_pedir", { texto: "x" }],
    [zqC, "read", { path: "a.md" }],
    [revyNoPainel, "exec", { command: "ls" }],
    [zqDVazia, "exec", { command: "ls" }],
    [revyChamada, "wait", {}],
  ]);
  assert.deepEqual(motivos(cmdRevy), [FRASE_BARRADO_NA_DELEGACAO], "a Revy chamada, sem arquivo de sessão nenhum");
  assert.deepEqual(motivos(script), [FRASE_BARRADO_NA_DELEGACAO]);
  assert.deepEqual(motivos(prosp), [FRASE_BARRADO_NA_DELEGACAO]);
  assert.deepEqual(motivos(leitura), []);
  assert.ok(!motivos(cmdPainel).includes(FRASE_BARRADO_NA_DELEGACAO), "a Revy do painel não é delegada, nem com arquivo de mesmo nome");
  assert.deepEqual(motivos(vazia), [FRASE_BARRADO_NA_DELEGACAO], "arquivo de sessão vazio não desliga a barreira");
  assert.deepEqual(motivos(codeMode), [FRASE_BARRADO_NA_DELEGACAO], "o wait do Code Mode também");
});

test("com o banco: o 'sim' do agente chamado vira cartão também na conversa do painel de quem começou a corrente", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const ws = montar(t);
  const [email] = rodar(ws, [[zqC, "composio_bia__GMAIL_SEND_EMAIL", { recipient_email: "fornecedor@exemplo.com", subject: "Pedido" }]], { BRAIN_DB_URL: URL_TESTE, BRAIN_DB_ESQUEMA: banco.esquema });
  assert.equal(motivos(email).length, 1);
  const { rows } = await banco.consultar("select dados from aprovacoes");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].dados.agente, "bia--zq-c");
  assert.equal(rows[0].dados.conversa, ORIGEM);
  assert.equal(rows[0].dados.via, "zq-b");
  const arquivo = join(ws, "estado-perfil", "passos", `${CONVERSA}.jsonl`);
  assert.ok(existsSync(arquivo), "a conversa de origem ganha o cartão");
  const eventos = readFileSync(arquivo, "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.deepEqual(eventos.map((e) => [e.tipo, e.id, e.caminho]), [["aprovacao", rows[0].dados.id, "delegado"]]);
  // A sessão do próprio chamado também tem o cartão, como antes.
  assert.ok(existsSync(join(ws, "estado-perfil", "passos", `${DELEGADA}.jsonl`)));
});
