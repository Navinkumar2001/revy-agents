// O plugin põe a regra de guardar como skill no prompt só nas conversas com a pessoa e só com o módulo ligado.
// Mesmo molde de entrada.test.mjs: um subprocesso registra o plugin com uma api de mentira.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { raizDoMotor } from "../../comum/raizes.mjs";
import { FRASE_OFERTA, fraseDaOferta } from "../oferta-skill.mjs";
import { PREAMBULO } from "../../aprovacao/crons.mjs";
import { vinculosNoBanco } from "../../aprovacao/rotinas.mjs";
import { URL_TESTE, bancoDeTeste, semBanco } from "../../testes/banco-teste.mjs";

const PLUGIN = pathToFileURL(join(raizDoMotor(), "ops", "agente", "plugin", "index.js")).href;

function rodar(t, ctxs, { ligado = true, prompt = "", idioma } = {}) {
  const ws = mkdtempSync(join(tmpdir(), "plugin-oferta-"));
  t.after(() => rmSync(ws, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  mkdirSync(join(ws, "config"), { recursive: true });
  mkdirSync(join(ws, "estado-perfil"), { recursive: true });
  writeFileSync(join(ws, "config", "pessoas.json"), JSON.stringify({ gustavo: { dono: true } }));
  if (ligado) writeFileSync(join(ws, "config", "cliente.json"), JSON.stringify({ modulos: { guardarSkill: true }, ...(idioma ? { idioma } : {}) }));
  const script = `
    const handlers = {};
    const api = { on(n, f) { (handlers[n] ??= []).push(f); }, logger: { error() {}, warn() {} } };
    const { default: plugin } = await import(${JSON.stringify(PLUGIN)});
    plugin.register(api);
    await new Promise((r) => setTimeout(r, 3000));
    const saidas = [];
    for (const ctx of ${JSON.stringify(ctxs)}) {
      let texto = "";
      for (const f of handlers.before_prompt_build ?? []) { const x = await f({ prompt: ${JSON.stringify(prompt)} }, ctx); if (x?.appendSystemContext) texto += x.appendSystemContext; }
      saidas.push(texto);
    }
    console.log(JSON.stringify(saidas));
    process.exit(0);`;
  const env = { ...process.env, BRAIN_MOTOR: raizDoMotor(), BRAIN_WORKSPACE: ws, OPENCLAW_STATE_DIR: join(ws, "estado-perfil") };
  delete env.BRAIN_RAIZ;
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", script], { env, encoding: "utf8", timeout: 30000 });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout.trim().split("\n").pop());
}

const painel = { agentId: "gustavo", sessionKey: "agent:gustavo:explicit:c1", sessionId: "c1" };
const agente = { agentId: "gustavo--financas", sessionKey: "agent:gustavo--financas:telegram:direct:1", sessionId: "s1" };

test("módulo ligado: o painel e o Telegram recebem a regra, com a ferramenta da pessoa", (t) => {
  const r = rodar(t, [painel, agente]);
  assert.ok(r[0].includes(FRASE_OFERTA) && r[0].includes("brain_gustavo__propor_skill"));
  assert.ok(r[1].includes("brain_gustavo__propor_skill"), "a pessoa da entrada, não o id cru");
  assert.ok(!r[1].includes("brain_gustavo--financas__"));
});

test("com a pessoa em inglês, qualquer agente recebe a pergunta da oferta em inglês", (t) => {
  const r = rodar(t, [painel, { agentId: "gustavo--horta", sessionKey: "agent:gustavo--horta:telegram:direct:1", sessionId: "s2" }], { idioma: "en" });
  for (const texto of r) { assert.ok(texto.includes(fraseDaOferta("en")) && texto.includes("brain_gustavo__propor_skill")); assert.ok(!texto.includes(FRASE_OFERTA)); }
});

test("job, WhatsApp e módulo desligado não recebem a regra", (t) => {
  const r = rodar(t, [{ ...painel, jobId: "j" }, { agentId: "gustavo", sessionKey: "agent:gustavo:whatsapp:direct:+5511999999999", sessionId: "w" }]);
  assert.ok(!r[0].includes(FRASE_OFERTA));
  assert.ok(!r[1].includes(FRASE_OFERTA));
  const off = rodar(t, [painel], { ligado: false });
  assert.ok(!off[0].includes(FRASE_OFERTA));
});

test("reflexão, perfil de teste de skill e prompt de cron não recebem a regra", (t) => {
  const r = rodar(t, [
    { agentId: "reflexao", sessionKey: "agent:reflexao:explicit:r1", sessionId: "r1" },
    { agentId: "skills-dono-abcd", sessionKey: "agent:skills-dono-abcd:explicit:s1", sessionId: "s1" },
  ]);
  assert.ok(!r[0].includes(FRASE_OFERTA), "reflexão");
  assert.ok(!r[1].includes(FRASE_OFERTA), "skills-*");
  const cron = rodar(t, [painel], { prompt: PREAMBULO + "Lembrete: x" });
  assert.ok(!cron[0].includes(FRASE_OFERTA), "prompt com PREAMBULO");
});

// before_tool_call de propor_skill: a conversa vem do contexto. Sem banco a consulta de rotina falha e o fallback é
// rotina = true (nunca ligar o "sim" da skill numa rotina): por isso o teste com módulo ligado usa o Postgres de teste.
const BANCO_FORA = { BRAIN_DB_URL: "postgres://x:y@127.0.0.1:1/z", BRAIN_DB_ESQUEMA: "" };
const DELEGADA = "66666666-7777-8888-9999-000000000000";
const PROPOR = "brain_gustavo__propor_skill";

// chamadas: [ctx, toolName, params]. Devolve, por chamada, o params final (o do último gancho que devolveu) ou null, sem o selo de
// quem chamou (quem-chama.test.mjs).
function rodarTools(t, chamadas, { ligado = true, banco = BANCO_FORA, motor = raizDoMotor() } = {}) {
  const ws = mkdtempSync(join(tmpdir(), "plugin-oferta-tool-"));
  t.after(() => rmSync(ws, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  for (const p of ["config", "estado-perfil", "estado/delegacoes/gustavo/agentes/pesquisa/sessoes"]) mkdirSync(join(ws, p), { recursive: true });
  writeFileSync(join(ws, "config", "pessoas.json"), JSON.stringify({ gustavo: { dono: true } }));
  writeFileSync(join(ws, "config", "agentes.json"), JSON.stringify({ pesquisa: { nome: "Pesquisa" } }));
  writeFileSync(join(ws, "estado/delegacoes/gustavo/agentes/pesquisa/sessoes", `${DELEGADA}.chave`), "agent:gustavo:telegram:direct:1");
  if (ligado) writeFileSync(join(ws, "config", "cliente.json"), JSON.stringify({ modulos: { guardarSkill: true } }));
  const script = `
    const handlers = {};
    const api = { on(n, f) { (handlers[n] ??= []).push(f); }, logger: { error() {}, warn() {} } };
    const { default: plugin } = await import(${JSON.stringify(PLUGIN)});
    plugin.register(api);
    await new Promise((r) => setTimeout(r, 3000));
    const saidas = [];
    for (const [ctx, toolName, params] of ${JSON.stringify(chamadas)}) {
      let juntos = null;
      for (const f of handlers.before_tool_call ?? []) { const x = await f({ toolName, params }, ctx); if (x?.params) juntos = x.params; } // como o OpenClaw 2026.9.6 (lastDefined): os do último gancho trocam os de antes, inteiros
      if (juntos) delete juntos._quem;
      saidas.push(juntos);
    }
    console.log(JSON.stringify(saidas));
    process.exit(0);`;
  const env = { ...process.env, ...banco, BRAIN_MOTOR: motor, BRAIN_WORKSPACE: ws, OPENCLAW_STATE_DIR: join(ws, "estado-perfil") };
  delete env.BRAIN_RAIZ;
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", script], { env, encoding: "utf8", timeout: 30000 });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout.trim().split("\n").pop());
}

const forjada = { conversa: "forjada", sessao: "forjada" };

test("propor_skill com módulo ligado e banco: a chave da conversa vem do contexto; rotina, delegação e job ficam sem conversa", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  await vinculosNoBanco(async () => banco).marcar("s-rotina", { id: "c1", pessoa: "gustavo" });
  const [conversa, rotina, delegada, job, cron, zap, outra] = rodarTools(t, [
    [painel, PROPOR, forjada],
    [{ ...painel, sessionKey: "agent:gustavo:explicit:s-rotina", sessionId: "s-rotina" }, PROPOR, forjada],
    [{ agentId: "gustavo--pesquisa", sessionKey: "agent:gustavo--pesquisa:telegram:direct:1", sessionId: DELEGADA }, "brain_gustavo__propor_skill", forjada],
    [{ ...painel, jobId: "j" }, PROPOR, forjada],
    [{ ...painel, trigger: "cron" }, PROPOR, forjada],
    [{ agentId: "gustavo", sessionKey: "agent:gustavo:whatsapp:direct:+5511999999999", sessionId: "w" }, PROPOR, forjada],
    [painel, "brain_gustavo__ler", forjada],
  ], { banco: { BRAIN_DB_URL: URL_TESTE, BRAIN_DB_ESQUEMA: banco.esquema } });
  assert.equal(conversa.conversa, "agent:gustavo:explicit:c1");
  assert.equal(conversa.sessao, "c1");
  for (const [nome, x] of Object.entries({ rotina, delegada, job, cron, zap })) { assert.equal(x?.conversa, null, nome); assert.equal(x?.sessao, null, nome); }
  assert.deepEqual(outra, forjada, "outra tool: o gancho não mexe nos params");
});

test("M2: quem escreve a skill, a linha e a edição vem do contexto; o agente que o modelo forjou não vale, nem com o módulo quebrado", (t) => {
  const mau = { ...forjada, entrada: "gustavo--pesquisa" }, ctx = { ...painel, agentId: "gustavo" };
  const vazio = mkdtempSync(join(tmpdir(), "motor-sem-modulo-"));
  t.after(() => rmSync(vazio, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  cpSync(join(raizDoMotor(), "ops"), join(vazio, "ops"), { recursive: true });
  rmSync(join(vazio, "ops", "empresa", "skill-na-conversa.mjs"));
  const [skill, linha, edicao] = rodarTools(t, [[ctx, PROPOR, mau], [ctx, "brain_gustavo__propor", mau], [ctx, "brain_gustavo__propor_edicao", mau]]);
  for (const x of [skill, linha, edicao]) assert.equal(x.entrada, "gustavo");
  assert.notEqual(rodarTools(t, [[ctx, PROPOR, mau]], { motor: vazio })[0].entrada, mau.entrada);
});

test("recusou_skill com módulo ligado e banco: conversa e sessao vêm do contexto, o que o modelo forjou é sobrescrito; fora da conversa ficam null", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const RECUSOU = "brain_gustavo__recusou_skill";
  const [conversa, job, cron, delegada, zap] = rodarTools(t, [
    [painel, RECUSOU, forjada],
    [{ ...painel, jobId: "j" }, RECUSOU, forjada],
    [{ ...painel, trigger: "cron" }, RECUSOU, forjada],
    [{ agentId: "gustavo--pesquisa", sessionKey: "agent:gustavo--pesquisa:telegram:direct:1", sessionId: DELEGADA }, RECUSOU, forjada],
    [{ agentId: "gustavo", sessionKey: "agent:gustavo:whatsapp:direct:+5511999999999", sessionId: "w" }, RECUSOU, forjada],
  ], { banco: { BRAIN_DB_URL: URL_TESTE, BRAIN_DB_ESQUEMA: banco.esquema } });
  assert.equal(conversa.conversa, "agent:gustavo:explicit:c1");
  assert.equal(conversa.sessao, "c1");
  for (const [nome, x] of Object.entries({ job, cron, delegada, zap })) { assert.equal(x?.conversa, null, nome); assert.equal(x?.sessao, null, nome); }
});

test("módulo skill-na-conversa ilegível: outra tool sai sem params extras e propor_skill/recusou_skill saem com os nulos", (t) => {
  // Cópia do motor sem o módulo: o import dele falha, o resto do plugin carrega.
  const vazio = mkdtempSync(join(tmpdir(), "motor-sem-modulo-"));
  t.after(() => rmSync(vazio, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  cpSync(join(raizDoMotor(), "ops"), join(vazio, "ops"), { recursive: true });
  rmSync(join(vazio, "ops", "empresa", "skill-na-conversa.mjs"));
  const [outra, propor, recusou] = rodarTools(t, [
    [painel, "brain_gustavo__ler", forjada],
    [painel, PROPOR, forjada],
    [painel, "brain_gustavo__recusou_skill", forjada],
  ], { motor: vazio });
  assert.deepEqual(outra, forjada);
  for (const x of [propor, recusou]) { assert.equal(x.conversa, null); assert.equal(x.sessao, null); }
});

test("propor_skill com módulo ligado mas sem banco: na dúvida sobre rotina, não liga a conversa", (t) => {
  const [x] = rodarTools(t, [[painel, PROPOR, forjada]]);
  assert.equal(x.conversa, null);
  assert.equal(x.sessao, null);
});

test("propor_skill com módulo desligado: conversa e sessao do modelo viram null", (t) => {
  const [x] = rodarTools(t, [[painel, PROPOR, forjada]], { ligado: false });
  assert.equal(x.conversa, null);
  assert.equal(x.sessao, null);
});

// "sim" no Telegram (before_agent_reply) e resumo da proposta (after_tool_call + reply_payload_sending).
// passos: [gancho, ctx, evento]; devolve o primeiro retorno que não é undefined, por passo.
function rodarGanchos(t, passos, { ligado = true, banco = BANCO_FORA, arquivos = {} } = {}) {
  const ws = mkdtempSync(join(tmpdir(), "plugin-sim-"));
  t.after(() => rmSync(ws, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  for (const p of ["config", "estado-perfil"]) mkdirSync(join(ws, p), { recursive: true });
  writeFileSync(join(ws, "config", "pessoas.json"), JSON.stringify({ gustavo: { dono: true } }));
  if (ligado) writeFileSync(join(ws, "config", "cliente.json"), JSON.stringify({ modulos: { guardarSkill: true } }));
  for (const [c, v] of Object.entries(arquivos)) writeFileSync(join(ws, c), v);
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
    await new Promise((r) => setTimeout(r, 1500)); // sinais.registrar não é esperado: dá tempo de gravar
    process.exit(0);`;
  const env = { ...process.env, ...banco, BRAIN_MOTOR: raizDoMotor(), BRAIN_WORKSPACE: ws, OPENCLAW_STATE_DIR: join(ws, "estado-perfil") };
  delete env.BRAIN_RAIZ;
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", script], { env, encoding: "utf8", timeout: 30000 });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout.trim().split("\n").pop());
}

const TG = { agentId: "gustavo", sessionKey: "agent:gustavo:telegram:direct:1", sessionId: "s-tg" };
const TG_ZAP = { agentId: "gustavo", sessionKey: "agent:gustavo:whatsapp:direct:+5511999999999", sessionId: "w" };

test("módulo desligado: sim, não, número e texto inteiro no Telegram seguem para o modelo como hoje", (t) => {
  const r = rodarGanchos(t, ["sim", "não", "1", "texto inteiro", "1, 3"].map((cleanedBody) => ["before_agent_reply", TG, { cleanedBody }]), { ligado: false });
  // Sem banco o caminho antigo cai no catch e devolve undefined (null aqui); com número e dono a colheita também não acha propostas.
  assert.deepEqual(r, [null, null, null, null, null]);
  const zap = rodarGanchos(t, [["before_agent_reply", TG_ZAP, { cleanedBody: "sim" }]], { ligado: false });
  assert.deepEqual(zap, [null]);
});

test("módulo desligado: propor_skill não troca a resposta final", (t) => {
  const r = rodarGanchos(t, [
    ["after_tool_call", TG, { toolName: PROPOR, params: {} }],
    ["reply_payload_sending", {}, { sessionKey: TG.sessionKey, kind: "final", payload: { text: "oi" } }],
  ], { ligado: false });
  assert.deepEqual(r, [null, null]);
});

test("módulo ligado sem banco: sim e texto inteiro falham fechado, o modelo segue", (t) => {
  const r = rodarGanchos(t, ["sim", "texto inteiro", "1"].map((cleanedBody) => ["before_agent_reply", TG, { cleanedBody }]));
  assert.deepEqual(r, [null, null, null]);
});

const SKILL_MD = "---\nname: x\n---\n\n# x\n\n## Passos\n1. Abrir a planilha\n2. Somar\n\n## Formato de saída\nUma linha.\n";

test("módulo ligado e banco: resumo troca a resposta, texto inteiro responde, o 1 depois dele não escolhe nada", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const { criarFila } = await import("../../empresa/fila.mjs");
  const agora = Date.now();
  await criarFila(async () => banco).inserir({ id: "p1", tipo: "skill", estado: "pendente", pessoa: "gustavo", nome: "fechar-mes", quando: "no fim do mes", conteudo: SKILL_MD, criadaEm: new Date(agora - 30_000).toISOString(), conversa: TG.sessionKey, sessao: null });
  const [apos, troca, inteiro, um, zap] = rodarGanchos(t, [
    ["after_tool_call", TG, { toolName: PROPOR, params: {} }],
    ["reply_payload_sending", {}, { sessionKey: TG.sessionKey, kind: "final", payload: { text: "ok" } }],
    ["before_agent_reply", TG, { cleanedBody: "texto inteiro" }],
    ["before_agent_reply", TG, { cleanedBody: "1" }],
    ["before_agent_reply", TG_ZAP, { cleanedBody: "texto inteiro" }],
  ], { banco: { BRAIN_DB_URL: URL_TESTE, BRAIN_DB_ESQUEMA: banco.esquema } });
  assert.equal(apos, null);
  assert.match(troca.payload.text, /^Skill nova: fechar-mes\n.*\n1\. Abrir a planilha\n2\. Somar/s);
  assert.match(troca.payload.text, /Responda sim para guardar/);
  assert.equal(inteiro.handled, true);
  assert.match(inteiro.reply.text, /^SKILL\.md da skill fechar-mes/);
  assert.match(inteiro.reply.text, /│ 1\. Abrir a planilha/);
  assert.equal(um, null, "sem Qual? guardado e sem colheita, o 1 segue para o modelo");
  assert.equal(zap, null, "no WhatsApp o texto inteiro não existe");
});

const RUN = "playwright__browser_run_code";
const acaoBarrada = (runId) => ["before_tool_call", { ...TG, runId }, { toolName: RUN, params: { code: "await page.click('x')" } }];
const aprov = (banco) => ({ BRAIN_DB_URL: URL_TESTE, BRAIN_DB_ESQUEMA: banco.esquema });
async function proporSkill(banco) {
  const { criarFila } = await import("../../empresa/fila.mjs");
  await criarFila(async () => banco).inserir({ id: "p1", tipo: "skill", estado: "pendente", pessoa: "gustavo", nome: "fechar-mes", quando: "no fim do mes", conteudo: SKILL_MD, criadaEm: new Date(Date.now() - 30_000).toISOString(), conversa: TG.sessionKey, sessao: null });
}

test("ação barrada e propor_skill no mesmo turno: a pergunta e o resumo saem, pergunta primeiro", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  await proporSkill(banco);
  const r = rodarGanchos(t, [
    acaoBarrada("r1"),
    ["after_tool_call", TG, { toolName: PROPOR, params: {} }],
    ["reply_payload_sending", {}, { sessionKey: TG.sessionKey, kind: "final", payload: { text: "ok" } }],
  ], { banco: aprov(banco) });
  assert.equal(r[0]?.block, true, JSON.stringify(r[0]));
  const texto = r[2].payload.text;
  assert.ok(texto.indexOf("Rodar código na página") >= 0 && texto.indexOf("Skill nova: fechar-mes") > texto.indexOf("Rodar código na página"), texto);
});

// A resposta do turno sai com a pergunta do pedido barrado.
const RESPOSTA = ["reply_payload_sending", {}, { sessionKey: TG.sessionKey, kind: "final", payload: { text: "Posso?" } }];
test("o sim logo depois da oferta de skill não aprova o pedido que já esperava; sem a oferta, aprova", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const sim = ["before_agent_reply", TG, { cleanedBody: "sim" }];
  const pendentes = async () => (await banco.consultar("select estado from aprovacoes")).rows.map((x) => x.estado);
  const env = { banco: aprov(banco) };
  rodarGanchos(t, [acaoBarrada("r1"), RESPOSTA], env);
  assert.deepEqual(await pendentes(), ["pendente"]);
  // Oferta depois do pedido, com o módulo ligado, e o sim: o pedido segue pendente.
  const o = rodarGanchos(t, [["reply_payload_sending", {}, { sessionKey: TG.sessionKey, kind: "final", payload: { text: "Pronto. Quer que eu guarde isso como skill?" } }], sim], env);
  assert.equal(o[1], null);
  assert.deepEqual(await pendentes(), ["pendente"]);
  // Sem a oferta, o mesmo sim aprova.
  rodarGanchos(t, [sim], env);
  assert.deepEqual(await pendentes(), ["aceito"]);
});

const estadosDe = async (banco, tabela) => (await banco.consultar(`select estado from ${tabela} order by criado`)).rows.map((x) => x.estado);
const OFERTA = ["reply_payload_sending", {}, { sessionKey: TG.sessionKey, kind: "final", payload: { text: "Pronto. Quer que eu guarde isso como skill?" } }];
const sim = ["before_agent_reply", TG, { cleanedBody: "sim" }];
const nao = ["before_agent_reply", TG, { cleanedBody: "não" }];
const SKILL_VALIDA = (nome) => `---
name: ${nome}
description: Fechar o mês. Usar para fechar o mês. Não usar para outra coisa.
tools: brain
owner: dono
---

# ${nome}

## Quando usar
No fim do mês.

## Quando não usar
Fora do fim do mês.

## Passos
1. Abrir a planilha
2. Somar

## Formato de saída
Uma linha.

## Erros conhecidos
Nenhum.

## Exemplos de pedido
- "Fecha o mês."
- "Fechamento."
- "Soma o mês."

## Casos de teste
Ver \`casos.json\`.

## Aprendizados
- 2026-10-01: nada ainda.
`;
const skillDe = async (banco, id, nome, antes = 3600_000, conteudo = SKILL_MD) => {
  const { criarFila } = await import("../../empresa/fila.mjs");
  await criarFila(async () => banco).inserir({ id, tipo: "skill", estado: "pendente", pessoa: "gustavo", nome, quando: "no fim do mes", conteudo, casos: [{ nome: "a", pedido: "Feche o mês.", espera: { skill: nome, citar: ["ok"] } }, { nome: "b", pedido: "Feche sem a planilha.", espera: { skill: nome, naoFazer: ["inventar"] } }], criadaEm: new Date(Date.now() - antes).toISOString(), conversa: TG.sessionKey, sessao: null });
};
const estadoDaSkill = async (banco, id) => (await banco.consultar("select estado from propostas where id = $1", [id])).rows[0]?.estado;

test("módulo desligado e banco: o sim aprova (mesmo depois da frase da oferta), o não recusa, números vão ao modelo", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const env = { ligado: false, banco: aprov(banco) };
  const a = rodarGanchos(t, [acaoBarrada("r1"), OFERTA, sim], env);
  assert.equal(a[0]?.block, true);
  assert.equal(a[2], null);
  assert.deepEqual(await estadosDe(banco, "aprovacoes"), ["aceito"]);
  const b2 = await bancoDeTeste(t, { migrado: true });
  const env2 = { ligado: false, banco: aprov(b2) };
  rodarGanchos(t, [acaoBarrada("r2"), RESPOSTA], env2);
  const n = rodarGanchos(t, ["1", "texto inteiro", "1, 3"].map((cleanedBody) => ["before_agent_reply", TG, { cleanedBody }]), env2);
  assert.deepEqual(n, [null, null, null]);
  assert.deepEqual(await estadosDe(b2, "aprovacoes"), ["pendente"]);
  rodarGanchos(t, [nao], env2);
  assert.deepEqual(await estadosDe(b2, "aprovacoes"), ["recusado"]);
  const sinais = (await b2.consultar("select tipo from sinais")).rows.map((x) => x.tipo);
  assert.ok(sinais.includes("recusa_sim"), JSON.stringify(sinais));
});

test("skill antiga pendente + oferta nova: o sim e o não vão ao modelo e a skill antiga continua pendente", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  await skillDe(banco, "p1", "fechar-mes");
  const env = { banco: aprov(banco) };
  assert.equal(rodarGanchos(t, [OFERTA, sim], env)[1], null);
  assert.equal(rodarGanchos(t, [OFERTA, nao], env)[1], null);
  assert.equal(await estadoDaSkill(banco, "p1"), "pendente");
});

test("resumo que não chegou (troca vencida): o sim mostra o resumo e não grava; o segundo sim grava", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  await skillDe(banco, "p1", "fechar-mes", 30_000, SKILL_VALIDA("fechar-mes"));
  // after_tool_call guarda o resumo, mas a resposta final sai sem a troca (outra conversa/sessão, ou troca vencida): nunca foi visto.
  const r = rodarGanchos(t, [
    ["after_tool_call", TG, { toolName: PROPOR, params: {} }],
    ["reply_payload_sending", {}, { sessionKey: "agent:gustavo:telegram:direct:999", kind: "final", payload: { text: "ok" } }],
    sim, sim,
  ], { banco: aprov(banco), arquivos: { "SKILLS.md": "# SKILLS.md\n\n| Skill | Quando usar |\n|---|---|\n| `anotar` | anotar um fato |\n" } });
  assert.match(r[2].reply.text, /^Skill nova: fechar-mes/);
  assert.equal(r[3].handled, true);
  assert.match(r[3].reply.text, /^Guardei a skill fechar-mes/);
  assert.equal(await estadoDaSkill(banco, "p1"), "aprovada");
  assert.ok(!/^Skill nova/.test(r[3].reply.text), "o segundo sim decide, não repete o resumo");
});

test("resumo entregue pela troca: o primeiro sim já decide", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  await skillDe(banco, "p1", "fechar-mes", 30_000);
  const r = rodarGanchos(t, [
    ["after_tool_call", TG, { toolName: PROPOR, params: {} }],
    ["reply_payload_sending", {}, { sessionKey: TG.sessionKey, kind: "final", payload: { text: "ok" } }],
    sim,
  ], { banco: aprov(banco) });
  assert.match(r[1].payload.text, /^Skill nova: fechar-mes/);
  assert.ok(!/^Skill nova/.test(r[2].reply.text), r[2].reply.text);
});

test("duas skills no mesmo turno: escolher a que o resumo não mostrou devolve o resumo dela e não grava", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  await skillDe(banco, "p1", "alfa", 40_000);
  await skillDe(banco, "p2", "beta", 30_000);
  const r = rodarGanchos(t, [
    ["after_tool_call", TG, { toolName: PROPOR, params: {} }],
    ["reply_payload_sending", {}, { sessionKey: TG.sessionKey, kind: "final", payload: { text: "ok" } }],
    sim,
    ["before_agent_reply", TG, { cleanedBody: "1" }],
  ], { banco: aprov(banco) });
  assert.match(r[1].payload.text, /^Skill nova: beta/, "a troca guarda o resumo da última");
  assert.match(r[2].reply.text, /Qual\?/);
  assert.match(r[3].reply.text, /^Skill nova: alfa/);
  assert.equal(await estadoDaSkill(banco, "p1"), "pendente");
});
