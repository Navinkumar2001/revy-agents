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
  t.after(() => rmSync(ws, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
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
      for (const f of handlers[nome] ?? []) { const x = await f(ev ?? {}, ctx); if (nome === "before_prompt_build" && r && x?.appendSystemContext) { r = { ...r, appendSystemContext: r.appendSystemContext + "\\n\\n" + x.appendSystemContext }; continue; } if (x !== undefined && r === undefined) r = x; }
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
  for (const x of r.slice(1)) assert.doesNotMatch(x.appendSystemContext, /painel\.exemplo\.com/);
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

// O gancho que leva a mensagem do dono ao painel (ops/canal/telegram-painel.mjs): o painel é um servidor falso aqui, então o
// subprocesso roda sem bloquear o teste.
async function rodarComPainel(t, passos, responder, preparo = "") {
  const { createServer } = await import("node:http");
  const { spawn } = await import("node:child_process");
  const recebidos = [];
  const painel = createServer((req, res) => {
    let corpo = "";
    req.on("data", (c) => { corpo += c; });
    req.on("end", () => {
      recebidos.push({ url: req.url, auth: req.headers.authorization, corpo: JSON.parse(corpo || "{}") });
      const [status, json] = responder(recebidos.at(-1));
      res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(json));
    });
  });
  await new Promise((r) => painel.listen(0, "127.0.0.1", r));
  t.after(() => new Promise((r) => painel.close(r)));
  const ws = mkdtempSync(join(tmpdir(), "plugin-painel-"));
  t.after(() => rmSync(ws, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  for (const p of ["config", "estado", "estado-perfil"]) mkdirSync(join(ws, p), { recursive: true });
  writeFileSync(join(ws, "config", "pessoas.json"), JSON.stringify({ dona: { dono: true, telegram: { id: 111 } }, bia: { telegram: { id: 222 } } }));
  writeFileSync(join(ws, "config", "cliente.json"), JSON.stringify({ modulos: { desenvolvedor: true, prospeccao: true } }));
  const base = { personagem: "financas", faz: "", instrucoes: "", contas: [] };
  writeFileSync(join(ws, "config", "agentes.json"), JSON.stringify({ agentes: { oficina: { ...base, nome: "Oficina", esteira: {} }, orquestra: { ...base, nome: "Orquestra", esteira: { chat: true } }, vitrine: { ...base, nome: "Vitrine", prospeccao: {} }, caixa: { ...base, nome: "Caixa" } } }));
  const token = "t".repeat(43);
  writeFileSync(join(ws, "estado", "canal-interno.json"), JSON.stringify({ porta: painel.address().port, token }));
  const script = `
    const handlers = {};
    const api = { on(n, f, o) { (handlers[n] ??= []).push([f, o ?? {}]); }, logger: { error() {}, warn() {} } };
    ${preparo}
    const { default: plugin } = await import(${JSON.stringify(PLUGIN)});
    plugin.register(api);
    const saidas = [];
    for (const [nome, ctx, ev] of ${JSON.stringify(passos)}) {
      let r;
      const lista = [...(handlers[nome] ?? [])].sort((a, b) => (b[1].priority ?? 0) - (a[1].priority ?? 0));
      for (const [f] of lista) { const x = await f(ev ?? {}, ctx); if (nome === "before_prompt_build" && r && x?.appendSystemContext) { r = { ...r, appendSystemContext: r.appendSystemContext + "\\n\\n" + x.appendSystemContext }; continue; } if (x !== undefined) { r = x; if (nome !== "before_prompt_build") break; } }
      saidas.push(r ?? null);
    }
    const opcoes = (handlers.before_agent_reply ?? []).map(([, o]) => o).find((o) => o.priority === 100) ?? null;
    console.log(JSON.stringify({ saidas, opcoes }));
    process.exit(0);`;
  const env = { ...process.env, BRAIN_MOTOR: raizDoMotor(), BRAIN_WORKSPACE: ws, OPENCLAW_STATE_DIR: join(ws, "estado-perfil") };
  delete env.BRAIN_RAIZ;
  const saida = await new Promise((resolve, reject) => {
    const p = spawn(process.execPath, ["--input-type=module", "-e", script], { env });
    let out = "", err = "";
    p.stdout.on("data", (c) => { out += c; });
    p.stderr.on("data", (c) => { err += c; });
    const tempo = setTimeout(() => { p.kill(); reject(new Error("o subprocesso não terminou")); }, 30000);
    p.on("close", (code) => { clearTimeout(tempo); if (code !== 0) reject(new Error(err)); else resolve(JSON.parse(out.trim().split("\n").pop())); });
  });
  return { ...saida, recebidos, token };
}

test("Telegram para o painel: só a mensagem do dono ao agente de esteira ou de Prospecção vai ao painel; o resto segue no gateway", async (t) => {
  const tg = (agentId, extra = {}) => ({ agentId, channel: "telegram", sessionKey: `agent:${agentId}:telegram:direct:111`, ...extra });
  const { saidas, opcoes, recebidos, token } = await rodarComPainel(t, [
    ["before_agent_reply", tg("dona--oficina"), { cleanedBody: "arruma o login" }],
    ["before_agent_reply", tg("dona--vitrine"), { cleanedBody: "busca padarias" }],
    ["before_agent_reply", tg("dona--oficina"), { cleanedBody: "painel recusa" }],
    ["before_agent_reply", tg("bia--oficina"), { cleanedBody: "oi" }],
    ["before_agent_reply", tg("dona--caixa"), { cleanedBody: "oi" }],
    ["before_agent_reply", { agentId: "dona--oficina", channel: "webchat" }, { cleanedBody: "oi" }],
    ["before_agent_reply", tg("dona--oficina", { jobId: "j1" }), { cleanedBody: "rotina" }],
    ["before_agent_reply", tg("dona--oficina"), { cleanedBody: "   " }],
  ], ({ corpo }) => corpo.texto === "painel recusa" ? [503, { erro: "fora" }] : [200, corpo.entrada === "dona--oficina" ? { tratada: true, resposta: "Abri o card #4: arruma o login." } : { tratada: true }]);
  assert.deepEqual(saidas, [
    { handled: true, reply: { text: "Abri o card #4: arruma o login." } },
    { handled: true },
    null, null, null, null, null, null,
  ]);
  assert.deepEqual(recebidos.map((r) => r.corpo), [{ entrada: "dona--oficina", texto: "arruma o login" }, { entrada: "dona--vitrine", texto: "busca padarias" }, { entrada: "dona--oficina", texto: "painel recusa" }]);
  assert.ok(recebidos.every((r) => r.url === "/api/canal/telegram" && r.auth === `Bearer ${token}`));
  assert.deepEqual(opcoes, { priority: 100, eligibleTriggers: ["user"] });
});

test("Telegram do Dev: o bloco de card da resposta vira a pergunta fixa; o próximo 'sim' leva a proposta ao painel uma vez; a proposta vence em 30 min", async (t) => {
  const sessao = (entrada, chat = 111) => `agent:${entrada}:telegram:direct:${chat}`;
  const tg = (entrada, chat) => ({ agentId: entrada, channel: "telegram", sessionKey: sessao(entrada, chat) });
  const resposta = (entrada, texto, chat) => ["reply_payload_sending", tg(entrada, chat), { kind: "final", sessionKey: sessao(entrada, chat), payload: { text: texto } }];
  const fala = 'Dá para fazer.\n\n```card\n{"pedido": "Arrumar o login do acme/app"}\n```';
  const { saidas, recebidos } = await rodarComPainel(t, [
    resposta("dona--oficina", fala),
    ["before_agent_reply", tg("dona--oficina"), { cleanedBody: "sim" }],
    ["before_agent_reply", tg("dona--oficina"), { cleanedBody: "sim" }],
    resposta("dona--oficina", fala),
    ["before_agent_reply", tg("dona--oficina"), { cleanedBody: "não, espera" }],
    ["before_agent_reply", tg("dona--oficina"), { cleanedBody: "sim" }],
    ["before_agent_reply", tg("dona--oficina", 999), { cleanedBody: "sim" }],
    resposta("bia--oficina", fala),
    resposta("dona--caixa", fala),
    resposta("dona--oficina", "Bom dia! Nada de card aqui."),
  ], ({ corpo }) => [200, corpo.proposta && corpo.texto === "sim" ? { tratada: true, resposta: "Abri o card #9: Arrumar o login do acme/app." } : { tratada: false }],
  `globalThis[Symbol.for("brain.proposta-de-card")] = new Map([[${JSON.stringify(sessao("dona--oficina", 999))}, { pedido: "velho", em: Date.now() - 31 * 60 * 1000 }]]);`);
  const pergunta = 'Dá para fazer.\n\nPosso abrir um card com este pedido:\n"Arrumar o login do acme/app"\n\nResponda "sim" para abrir.';
  assert.deepEqual(saidas[0], { payload: { text: pergunta } });
  assert.deepEqual(saidas[1], { handled: true, reply: { text: "Abri o card #9: Arrumar o login do acme/app." } });
  assert.equal(saidas[2], null, "a proposta valeu uma vez: o segundo sim é conversa");
  assert.deepEqual(saidas[3], { payload: { text: pergunta } });
  assert.equal(saidas[4], null);
  assert.equal(saidas[5], null, "outra resposta descartou a proposta");
  assert.equal(saidas[6], null, "proposta de 31 min atrás não vale");
  assert.equal(saidas[7], null, "colaborador: a resposta sai como veio");
  assert.equal(saidas[8], null, "agente sem esteira: a resposta sai como veio");
  assert.equal(saidas[9], null);
  assert.deepEqual(recebidos.map((r) => r.corpo), [
    { entrada: "dona--oficina", texto: "sim", proposta: { pedido: "Arrumar o login do acme/app" } },
    { entrada: "dona--oficina", texto: "sim" },
    { entrada: "dona--oficina", texto: "não, espera", proposta: { pedido: "Arrumar o login do acme/app" } },
    { entrada: "dona--oficina", texto: "sim" },
    { entrada: "dona--oficina", texto: "sim" },
  ]);
});

test("Telegram do Dev: quando o painel acha o 'sim' ambíguo (manterProposta), a proposta vale para a próxima mensagem, com a mesma validade", async (t) => {
  const sessao = "agent:dona--oficina:telegram:direct:111";
  const tg = { agentId: "dona--oficina", channel: "telegram", sessionKey: sessao };
  const fala = 'Dá para fazer.\n\n```card\n{"pedido": "Trocar o rodapé"}\n```';
  const AMBIGUO = 'Você tem um card proposto e um card esperando você: ... responda "abre o card".';
  const { saidas, recebidos } = await rodarComPainel(t, [
    ["reply_payload_sending", tg, { kind: "final", sessionKey: sessao, payload: { text: fala } }],
    ["before_agent_reply", tg, { cleanedBody: "sim" }],
    ["before_agent_reply", tg, { cleanedBody: "abre o card" }],
    ["before_agent_reply", tg, { cleanedBody: "sim" }],
  ], ({ corpo }) => [200, !corpo.proposta ? { tratada: false } : corpo.texto === "sim" ? { tratada: true, resposta: AMBIGUO, manterProposta: true } : { tratada: true, resposta: "Abri o card #9: Trocar o rodapé." }]);
  assert.deepEqual(saidas.slice(1), [{ handled: true, reply: { text: AMBIGUO } }, { handled: true, reply: { text: "Abri o card #9: Trocar o rodapé." } }, null]);
  assert.deepEqual(recebidos.map((r) => r.corpo), [
    { entrada: "dona--oficina", texto: "sim", proposta: { pedido: "Trocar o rodapé" } },
    { entrada: "dona--oficina", texto: "abre o card", proposta: { pedido: "Trocar o rodapé" } },
    { entrada: "dona--oficina", texto: "sim" },
  ], "depois de abrir, a proposta some");
});

test("Telegram do Dev: o prompt do dono leva a regra da proposta e os cards do painel; o do colaborador, a nota de sempre", async (t) => {
  const tg = (entrada) => ({ agentId: entrada, channel: "telegram", sessionKey: `agent:${entrada}:telegram:direct:111` });
  const { saidas, recebidos } = await rodarComPainel(t, [
    ["before_prompt_build", tg("dona--oficina")],
    ["before_prompt_build", tg("bia--oficina")],
  ], ({ corpo }) => [200, corpo.contexto ? { nota: "Cards andando com o dono:\n#4 Login (em andamento, acme/app)" } : { tratada: false }]);
  assert.match(saidas[0].appendSystemContext, /```card\n\{"pedido": "\.\.\."\}\n```/);
  assert.match(saidas[0].appendSystemContext, /#4 Login \(em andamento, acme\/app\)/);
  assert.doesNotMatch(saidas[0].appendSystemContext, /não é feito por aqui no Telegram/);
  assert.match(saidas[1].appendSystemContext, /não é feito por aqui no Telegram/);
  assert.doesNotMatch(saidas[1].appendSystemContext, /```card/);
  assert.deepEqual(recebidos.map((r) => r.corpo), [{ entrada: "dona--oficina", contexto: true }]);
});

test("Telegram do Dev com o chat das tarefas ligado: a regra das ferramentas no lugar da proposta", async (t) => {
  const { saidas } = await rodarComPainel(t, [["before_prompt_build", { agentId: "dona--orquestra", channel: "telegram", sessionKey: "agent:dona--orquestra:telegram:direct:111" }]], () => [200, { nota: "Nenhum card andando agora com o dono." }]);
  assert.match(saidas[0].appendSystemContext, /crie a tarefa com tarefa_criar/);
  assert.doesNotMatch(saidas[0].appendSystemContext, /```card/);
});
