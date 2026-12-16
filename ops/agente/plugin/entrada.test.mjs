// O plugin lê o agentId do gateway como entrada (pessoa ou pessoa--agente): as regras de pessoa valem para a pessoa.
// Mesmo molde de whatsapp.test.mjs: um subprocesso registra o plugin com uma api de mentira.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { raizDoMotor } from "../../comum/raizes.mjs";
import { URL_TESTE, bancoDeTeste, semBanco } from "../../testes/banco-teste.mjs";
import { pedidoDeReview } from "../../aprovacao/aprovacao.mjs";

const PLUGIN = pathToFileURL(join(raizDoMotor(), "ops", "agente", "plugin", "index.js")).href;

function rodar(t, passos, agentes, extra = {}, cliente = null) {
  const ws = mkdtempSync(join(tmpdir(), "plugin-entrada-"));
  t.after(() => rmSync(ws, { recursive: true, force: true }));
  mkdirSync(join(ws, "config"), { recursive: true });
  mkdirSync(join(ws, "estado-perfil"), { recursive: true });
  writeFileSync(join(ws, "config", "pessoas.json"), JSON.stringify({ gustavo: { dono: true }, bia: {} }));
  if (agentes) writeFileSync(join(ws, "config", "agentes.json"), JSON.stringify({ agentes }));
  if (cliente) writeFileSync(join(ws, "config", "cliente.json"), JSON.stringify(cliente));
  const script = `
    const handlers = {};
    const api = { on(n, f) { (handlers[n] ??= []).push(f); }, logger: { error() {}, warn() {} } };
    const { default: plugin } = await import(${JSON.stringify(PLUGIN)});
    plugin.register(api);
    await new Promise((r) => setTimeout(r, 3000));
    const saidas = [];
    for (const [nome, ctx, ev] of ${JSON.stringify(passos)}) {
      let r;
      for (const f of handlers[nome] ?? []) { const x = await f(ev ?? {}, ctx); if (x !== undefined && r === undefined) r = x; }
      saidas.push(r ?? null);
    }
    console.log(JSON.stringify(saidas));
    process.exit(0);`;
  const env = { ...process.env, BRAIN_MOTOR: raizDoMotor(), BRAIN_WORKSPACE: ws, OPENCLAW_STATE_DIR: join(ws, "estado-perfil"), ...extra };
  delete env.BRAIN_RAIZ;
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", script], { env, encoding: "utf8", timeout: 30000 });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout.trim().split("\n").pop());
}

test("permissões: o agente de uma pessoa sem liberação é barrado como a pessoa, não passa por 'fora do registro'", (t) => {
  const tool = { toolName: "composio__GMAIL_SEND_EMAIL", params: {} };
  const r = rodar(t, [
    ["before_tool_call", { agentId: "bia", runId: "r1" }, tool],
    ["before_tool_call", { agentId: "bia--financas", runId: "r2" }, tool],
    ["before_tool_call", { agentId: "gustavo--financas", runId: "r3" }, { toolName: "brain__listar", params: {} }],
  ]);
  assert.match(r[0]?.blockReason ?? "", /^@bia não tem liberação/);
  assert.match(r[1]?.blockReason ?? "", /^@bia não tem liberação/);
  assert.equal(r[2], null);
});

test("Telegram: a entrada de um agente com esteira recebe a nota que aponta para o painel", (t) => {
  const antes = process.env.PAINEL_DOMINIO;
  process.env.PAINEL_DOMINIO = "painel.exemplo.com";
  t.after(() => { if (antes === undefined) delete process.env.PAINEL_DOMINIO; else process.env.PAINEL_DOMINIO = antes; });
  const r = rodar(t, [
    ["before_prompt_build", { agentId: "dono--dev", channel: "telegram", sessionKey: "agent:dono--dev:telegram:direct:1" }],
    ["before_prompt_build", { agentId: "dono--financas", channel: "telegram", sessionKey: "agent:dono--financas:telegram:direct:1" }],
    ["before_prompt_build", { agentId: "dono--dev", channel: "webchat" }],
  ], { dev: { nome: "Dev", personagem: "financas", faz: "", instrucoes: "", contas: [], esteira: {} }, financas: { nome: "Finanças", personagem: "financas", faz: "", instrucoes: "", contas: [] } });
  assert.match(r[0]?.appendSystemContext ?? "", /https:\/\/painel\.exemplo\.com\/conversa\?agente=dev/);
  assert.equal(r[1], null);
  assert.equal(r[2], null);
});

test("4.2: no Telegram do dono, 'manda' com um review avisado responde que está enviando e aceita o pedido; com o módulo desligado, não", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const agora = Date.now();
  const novo = () => ({ ...pedidoDeReview({
    cron: { id: "r1" }, pessoa: "dono1", slug: "acme/app", numero: 530, autor: "ana",
    url: "https://github.com/acme/app/pull/530", reviewId: 41, cabeca: "a".repeat(40), assinatura: "b",
    comentarios: [{ caminho: "src/a.ts", linha: 12, texto: "x" }], texto: "aviso",
  }, agora - 1000), avisadoAoDono: agora - 1000 });
  const gravar = async (r) => banco.consultar("insert into aprovacoes (id, agente, estado, criado, dados) values ($1, $2, $3, $4, $5)", [r.id, r.agente, r.estado, r.criado, JSON.stringify(r)]);
  const estadoDe = async (r) => (await banco.consultar("select estado from aprovacoes where id = $1", [r.id])).rows[0].estado;
  const env = { BRAIN_DB_URL: URL_TESTE, BRAIN_DB_ESQUEMA: banco.esquema };
  const ctx = { agentId: "dono1", channel: "telegram", sessionKey: "agent:dono1:telegram:direct:555", sessionId: "s-tg" };
  const desligado = novo();
  await gravar(desligado);
  assert.deepEqual(rodar(t, [["before_agent_reply", ctx, { cleanedBody: "manda" }]], undefined, env), [null]);
  assert.equal(await estadoDe(desligado), "pendente");
  await banco.consultar("delete from aprovacoes where id = $1", [desligado.id]);
  const rev = novo();
  await gravar(rev);
  const ligado = { modulos: { rotinasEvento: true } };
  // Rotina (jobId) não decide nada; a conversa do dono, sim.
  const r = rodar(t, [["before_agent_reply", { ...ctx, jobId: "j1" }, { cleanedBody: "manda" }], ["before_agent_reply", ctx, { cleanedBody: "manda" }]], undefined, env, ligado);
  assert.deepEqual(r, [null, { handled: true, reply: { text: "Enviando o review da #530. Te aviso quando sair." } }]);
  assert.equal(await estadoDe(rev), "aceito");
});
