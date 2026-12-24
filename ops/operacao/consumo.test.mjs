import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { zstdCompressSync } from "node:zlib";
import { FRASE_TETO_DIA, FRASE_TETO_TOOLS, TETOS_PADRAO, criarGuarda, diarioDe, diarioEmMemoria, diarioNoBanco, estadoDoOpenClaw, lerTetos, tetoDe, usoDoDia, validarTetos } from "./consumo.mjs";
import { bancoDeTeste, semBanco } from "../testes/banco-teste.mjs";
import { diaDe } from "../comum/erros.mjs";
import { PREAMBULO } from "../aprovacao/crons.mjs";
import { lerErros } from "../comum/erros.mjs";
import { arquivoPessoas, arquivoTetos } from "../comum/caminhos.mjs";

// 12h em São Paulo. Ontem às 23h de lá é 02h UTC do mesmo dia.
const AGORA = Date.parse("2026-10-10T15:00:00Z");
const ONTEM = Date.parse("2026-10-10T02:00:00Z");
const HOJE_CEDO = Date.parse("2026-10-10T04:00:00Z");

// Uma pasta com git (o diário mora na pasta de estado do brain) e o registro de pessoas.
function raiz(pessoas = { ana: {}, gustavo: { dono: true } }, tetos) {
  const r = mkdtempSync(join(tmpdir(), "consumo-"));
  execFileSync("git", ["init", "-q", r]);
  mkdirSync(dirname(arquivoPessoas(r)), { recursive: true });
  writeFileSync(arquivoPessoas(r), JSON.stringify(pessoas));
  if (tetos) writeFileSync(arquivoTetos(r), JSON.stringify(tetos));
  return r;
}

const resposta = ({ input = 1000, output = 100, cacheRead = 0, custo, run = "run-1", provider = "opencode-go", model = "deepseek-v4.1-flash" } = {}) => ({
  type: "message",
  message: { role: "assistant", content: [{ type: "text", text: "TEXTO_DA_RESPOSTA" }], provider, model, usage: { input, output, cacheRead, cacheWrite: 0, ...(custo === undefined ? {} : { cost: { total: custo } }) }, __openclaw: { runId: run } },
});
const resultado = () => ({ type: "message", message: { role: "toolResult", toolName: "read", content: [{ type: "text", text: "TEXTO_DA_TOOL" }] } });
const pergunta = () => ({ type: "message", message: { role: "user", content: "TEXTO_DA_PERGUNTA" } });

// O banco de um perfil no formato do OpenClaw 2026.9.9: só as colunas que a leitura usa.
// `eventos` é [sessão, quando, evento, comprimido?].
function banco(estado, pessoa, eventos) {
  const pasta = join(estado, "agents", pessoa, "agent");
  mkdirSync(pasta, { recursive: true });
  const db = new DatabaseSync(join(pasta, "openclaw-agent.sqlite"));
  db.exec("create table if not exists transcript_events (session_id text not null, seq integer not null, event_json text, created_at integer not null, event_zstd blob, primary key (session_id, seq))");
  const por = db.prepare("insert into transcript_events values (?, ?, ?, ?, ?)");
  eventos.forEach(([sessao, quando, evento, comprimido], i) => {
    const json = JSON.stringify(evento);
    por.run(sessao, i, comprimido ? null : json, quando, comprimido ? zstdCompressSync(Buffer.from(json)) : null);
  });
  db.close();
  return join(pasta, "openclaw-agent.sqlite");
}

const estadoNovo = () => mkdtempSync(join(tmpdir(), "openclaw-"));

test("sem arquivo valem os tetos padrão; a exceção por pessoa troca só o campo que traz", () => {
  const r = raiz();
  assert.deepEqual(tetoDe(lerTetos(r), "ana"), TETOS_PADRAO);
  writeFileSync(arquivoTetos(r), JSON.stringify({ padrao: { usdPorDia: 1 }, pessoas: { ana: { toolsPorTurno: 5 } }, pisoSaldo: { USD: 10 } }));
  const tetos = lerTetos(r);
  assert.deepEqual(tetoDe(tetos, "ana"), { toolsPorTurno: 5, usdPorDia: 1, claudeUsdPorMes: 100 });
  assert.deepEqual(tetoDe(tetos, "bia"), { toolsPorTurno: TETOS_PADRAO.toolsPorTurno, usdPorDia: 1, claudeUsdPorMes: 100 });
  assert.deepEqual(tetos.pisoSaldo, { USD: 10, CNY: 15 });
});

test("teto inválido recusa o arquivo inteiro", () => {
  for (const ruim of [[], { padrao: { toolsPorTurno: 0 } }, { padrao: { usdPorDia: -1 } }, { padrao: { usdPorDia: "1" } }, { pessoas: { "Ana!": {} } }, { pessoas: { ana: { outro: 1 } } }, { pisoSaldo: { BRL: 1 } }, { extra: 1 }]) {
    assert.throws(() => validarTetos(ruim), /^Error: tetos: /, JSON.stringify(ruim));
  }
});

test("soma do dia de São Paulo: tokens, custo gravado, chamadas de tool e turnos; ontem fica de fora", async () => {
  const estado = estadoNovo();
  banco(estado, "ana", [
    ["s1", ONTEM, resposta({ custo: 9 })],
    ["s1", HOJE_CEDO, pergunta()],
    ["s1", HOJE_CEDO + 1, resposta({ input: 1000, output: 100, cacheRead: 5000, custo: 0.002, run: "run-a" })],
    ["s1", HOJE_CEDO + 2, resultado()],
    ["s1", HOJE_CEDO + 3, resultado()],
    // Evento comprimido, como o OpenClaw guarda os maiores.
    ["s1", HOJE_CEDO + 4, resposta({ input: 2000, output: 50, custo: 0.001, run: "run-a" }), true],
    ["s2", HOJE_CEDO + 5, resposta({ input: 10, output: 1, custo: 0.0005, run: "run-b", provider: "deepseek" })],
  ]);
  const uso = await usoDoDia({ raiz: raiz(), estado, pessoas: ["ana", "gustavo"], agora: AGORA, diario: diarioEmMemoria() });
  assert.equal(uso.dia, "2026-10-10");
  const { porModelo, ...ana } = uso.pessoas.ana;
  assert.deepEqual(ana, { tokensEntrada: 3010, tokensSaida: 151, tokensCache: 5000, custoUsd: 0.0035, chamadasModelo: 3, chamadasTool: 2, turnos: 2, semPreco: 0 });
  // Cada modelo com o custo e as respostas dele: a soma bate com o total do dia.
  assert.deepEqual(Object.keys(porModelo).sort(), ["deepseek/deepseek-v4.1-flash", "opencode-go/deepseek-v4.1-flash"]);
  assert.equal(Object.values(porModelo).reduce((s, m) => s + m.respostas, 0), 3);
  assert.ok(Math.abs(Object.values(porModelo).reduce((s, m) => s + m.usd, 0) - 0.0035) < 1e-9);
  // Perfil sem banco nunca conversou: zero, não falha.
  assert.equal(uso.pessoas.gustavo.chamadasModelo, 0);
  assert.deepEqual(uso.falhas, []);
  assert.deepEqual(uso.ultimo, { modelo: "deepseek/deepseek-v4.1-flash", quando: HOJE_CEDO + 5 });
  assert.ok(!JSON.stringify(uso).includes("TEXTO_"));
});

test("o gasto das entradas pessoa--agente conta para a pessoa, e só para ela", async () => {
  const estado = estadoNovo();
  banco(estado, "ana", [["s1", HOJE_CEDO, resposta({ custo: 0.01, run: "r1" })]]);
  banco(estado, "ana--financas", [["s1", HOJE_CEDO, resposta({ custo: 0.02, run: "r2" })]]);
  banco(estado, "bia--financas", [["s1", HOJE_CEDO, resposta({ custo: 0.5, run: "r3" })]]);
  banco(estado, "outra--x", [["s1", HOJE_CEDO, resposta({ custo: 0.7, run: "r4" })]]);
  const uso = await usoDoDia({ raiz: raiz(), estado, pessoas: ["ana", "bia"], agora: AGORA, diario: diarioEmMemoria() });
  assert.equal(Math.round(uso.pessoas.ana.custoUsd * 1000), 30);
  assert.equal(uso.pessoas.ana.chamadasModelo, 2);
  assert.equal(Math.round(uso.pessoas.bia.custoUsd * 1000), 500);
  assert.deepEqual(Object.keys(uso.pessoas).sort(), ["ana", "bia"]);
  assert.deepEqual(uso.falhas, []);
});

test("sem custo gravado vale a tabela de preço; modelo fora da tabela conta em semPreco", async () => {
  const estado = estadoNovo();
  banco(estado, "ana", [
    ["s1", HOJE_CEDO, resposta({ input: 1_000_000, output: 1_000_000, cacheRead: 1_000_000 })],
    ["s1", HOJE_CEDO + 1, resposta({ provider: "outro", model: "modelo-novo" })],
  ]);
  const { ana } = (await usoDoDia({ raiz: raiz(), estado, pessoas: ["ana"], agora: AGORA, diario: diarioEmMemoria() })).pessoas;
  assert.equal(Math.round(ana.custoUsd * 1000), 753);
  assert.equal(ana.semPreco, 1);
});

test("o que já foi contado fica no diário quando o OpenClaw apaga a transcrição, e o diário não guarda texto", async () => {
  const estado = estadoNovo();
  const r = raiz();
  const diario = diarioEmMemoria();
  const arquivo = banco(estado, "ana", [["s1", HOJE_CEDO, resposta({ custo: 0.01 })], ["s1", HOJE_CEDO + 1, resultado()]]);
  assert.equal((await usoDoDia({ raiz: r, estado, pessoas: ["ana"], agora: AGORA, diario })).pessoas.ana.custoUsd, 0.01);
  const db = new DatabaseSync(arquivo);
  db.exec("delete from transcript_events");
  db.prepare("insert into transcript_events values ('s2', 0, ?, ?, null)").run(JSON.stringify(resposta({ custo: 0.02, run: "run-2" })), HOJE_CEDO + 9);
  db.close();
  const depois = (await usoDoDia({ raiz: r, estado, pessoas: ["ana"], agora: AGORA + 60_000, diario })).pessoas.ana;
  assert.equal(Math.round(depois.custoUsd * 100), 3);
  assert.equal(depois.chamadasTool, 1);
  assert.ok(!JSON.stringify(await diarioDe(r).ler(diaDe(AGORA))).includes("TEXTO_"));
  // No dia seguinte a conta recomeça.
  assert.equal((await usoDoDia({ raiz: r, estado, pessoas: ["ana"], agora: AGORA + 24 * 3600 * 1000, diario })).pessoas.ana.custoUsd, 0);
});

test("leitura recente devolve o diário sem abrir o banco", async () => {
  const estado = estadoNovo();
  const r = raiz();
  const diario = diarioEmMemoria();
  const arquivo = banco(estado, "ana", [["s1", HOJE_CEDO, resposta({ custo: 0.01 })]]);
  await usoDoDia({ raiz: r, estado, pessoas: ["ana"], agora: AGORA, diario });
  const db = new DatabaseSync(arquivo);
  db.prepare("insert into transcript_events values ('s1', 1, ?, ?, null)").run(JSON.stringify(resposta({ custo: 0.05, run: "run-2" })), HOJE_CEDO + 9);
  db.close();
  assert.equal((await usoDoDia({ raiz: r, estado, pessoas: ["ana"], agora: AGORA + 5000, diario })).pessoas.ana.custoUsd, 0.01);
  assert.equal(Math.round((await usoDoDia({ raiz: r, estado, pessoas: ["ana"], agora: AGORA + 31_000, diario })).pessoas.ana.custoUsd * 100), 6);
});

test("banco ilegível de uma pessoa entra em falhas e não derruba a das outras", async () => {
  const estado = estadoNovo();
  banco(estado, "ana", [["s1", HOJE_CEDO, resposta({ custo: 0.01 })]]);
  mkdirSync(join(estado, "agents/bia/agent"), { recursive: true });
  writeFileSync(join(estado, "agents/bia/agent/openclaw-agent.sqlite"), "isto não é um banco");
  const uso = await usoDoDia({ raiz: raiz(), estado, pessoas: ["ana", "bia", "../fora"], agora: AGORA, diario: diarioEmMemoria() });
  assert.deepEqual(uso.falhas, ["bia"]);
  assert.equal(uso.pessoas.ana.custoUsd, 0.01);
  assert.ok(!Object.hasOwn(uso.pessoas, "../fora"));
});

test("quem estourou o gasto do dia recebe a frase fixa, sem chamar o modelo, e vira um evento só", async () => {
  const estado = estadoNovo();
  const r = raiz(undefined, { padrao: { usdPorDia: 0.01 } });
  banco(estado, "ana", [["s1", HOJE_CEDO, resposta({ custo: 0.004 })]]);
  const guarda = criarGuarda({ raiz: r, estado, agora: () => AGORA, maxIdadeMs: 0, diario: diarioEmMemoria() });
  assert.equal(await guarda.antesDaResposta({ agentId: "ana", corpo: "oi" }), undefined);
  banco(estado, "ana", [["s2", HOJE_CEDO + 10, resposta({ custo: 0.006, run: "run-2" })]]);
  assert.deepEqual(await guarda.antesDaResposta({ agentId: "ana", corpo: "oi" }), { handled: true, reply: { text: FRASE_TETO_DIA } });
  await guarda.antesDaResposta({ agentId: "ana", corpo: "oi de novo" });
  const eventos = lerErros(r, { mes: "2026-10", pessoa: "ana" });
  assert.deepEqual(eventos.map((e) => [e.origem, e.tipo, e.frase]), [["agente", "teto-dia", "limite de gasto do dia atingido"]]);
});

test("a frase do teto sai no idioma da pessoa, na Revy e em qualquer agente", async () => {
  const estado = estadoNovo(), r = raiz(undefined, { padrao: { usdPorDia: 0.01 } });
  banco(estado, "ana", [["s1", HOJE_CEDO, resposta({ custo: 1 })]]);
  mkdirSync(join(r, "config", "perfis"), { recursive: true });
  writeFileSync(join(r, "config", "perfis", "ana.json"), JSON.stringify({ idioma: "en" }));
  const guarda = criarGuarda({ raiz: r, estado, agora: () => AGORA, maxIdadeMs: 0, diario: diarioEmMemoria() });
  for (const agentId of ["ana", "ana--horta"]) assert.equal((await guarda.antesDaResposta({ agentId, corpo: "hi" })).reply.text, "You reached today's usage limit. I'll be back tomorrow.");
});

test("entrada de agente (ana--financas) vale como a pessoa: teto do dia e de tools são os de ana", async () => {
  const estado = estadoNovo();
  const r = raiz(undefined, { padrao: { usdPorDia: 0.01, toolsPorTurno: 2 } });
  banco(estado, "ana", [["s1", HOJE_CEDO, resposta({ custo: 0.02 })]]);
  const guarda = criarGuarda({ raiz: r, estado, agora: () => AGORA, maxIdadeMs: 0, diario: diarioEmMemoria() });
  assert.deepEqual(await guarda.antesDaResposta({ agentId: "ana--financas", corpo: "oi" }), { handled: true, reply: { text: FRASE_TETO_DIA } });
  assert.equal(await guarda.antesDaResposta({ agentId: "gustavo--financas", corpo: "oi" }), undefined, "o dono nunca é bloqueado");
  assert.equal(await guarda.antesDaResposta({ agentId: "zoe--financas", corpo: "oi" }), undefined, "pessoa fora do registro passa");
  const chamar = (agentId, runId) => guarda.antesDaTool({ agentId, runId });
  assert.equal(chamar("ana--financas", "t1"), undefined);
  assert.equal(chamar("ana", "t1"), undefined);
  assert.deepEqual(chamar("ana--financas", "t1"), { block: true, blockReason: FRASE_TETO_TOOLS });
  assert.deepEqual(lerErros(r, { mes: "2026-10" }).map((e) => [e.pessoa, e.tipo]).sort(), [["ana", "teto-dia"], ["ana", "teto-tools"]]);
});

// Sonda do card 4 da esteira: o ajudante chega com o agentId de quem chamou e com um runId só dele.
test("ajudante: o gasto cai na pessoa de quem chamou e cada ajudante tem o seu teto de tools", async () => {
  const estado = estadoNovo();
  const r = raiz(undefined, { padrao: { usdPorDia: 0.01, toolsPorTurno: 1 } });
  banco(estado, "ana--financas", [["conversa", HOJE_CEDO, resposta({ custo: 0.004, run: "r1" })], ["ajudante", HOJE_CEDO + 1, resposta({ custo: 0.007, run: "r2" })]]);
  const guarda = criarGuarda({ raiz: r, estado, agora: () => AGORA, maxIdadeMs: 0, diario: diarioEmMemoria() });
  assert.equal((await guarda.antesDaResposta({ agentId: "ana--financas", corpo: "oi" })).reply.text, FRASE_TETO_DIA);
  const chamar = (runId) => guarda.antesDaTool({ agentId: "ana--financas", runId });
  assert.equal(chamar("r1"), undefined);
  assert.equal(chamar("r2"), undefined, "o ajudante não gasta o teto de quem chamou");
  assert.equal(chamar("r2").block, true);
});

test("o dono é contado e nunca bloqueado; perfil fora do registro passa", async () => {
  const estado = estadoNovo();
  const r = raiz(undefined, { padrao: { usdPorDia: 0.01 } });
  banco(estado, "gustavo", [["s1", HOJE_CEDO, resposta({ custo: 5 })]]);
  const diario = diarioEmMemoria();
  const guarda = criarGuarda({ raiz: r, estado, agora: () => AGORA, maxIdadeMs: 0, diario });
  assert.equal(await guarda.antesDaResposta({ agentId: "gustavo", corpo: "oi" }), undefined);
  assert.equal(await guarda.antesDaResposta({ agentId: "main", corpo: "oi" }), undefined);
  assert.equal((await usoDoDia({ raiz: r, estado, pessoas: ["gustavo"], agora: AGORA, maxIdadeMs: 0, diario })).pessoas.gustavo.custoUsd, 5);
  assert.deepEqual(lerErros(r, { mes: "2026-10" }), []);
});

test("cron de quem estourou o dia roda mesmo assim", async () => {
  const estado = estadoNovo();
  const r = raiz(undefined, { padrao: { usdPorDia: 0.01 } });
  banco(estado, "ana", [["s1", HOJE_CEDO, resposta({ custo: 1 })]]);
  const guarda = criarGuarda({ raiz: r, estado, agora: () => AGORA, maxIdadeMs: 0, diario: diarioEmMemoria() });
  assert.equal(await guarda.antesDaResposta({ agentId: "ana", corpo: PREAMBULO + "lembrar do apontamento" }), undefined);
  // A conversa da mesma pessoa continua barrada, e o cron não gera evento de teto.
  assert.equal((await guarda.antesDaResposta({ agentId: "ana", corpo: "oi" })).reply.text, FRASE_TETO_DIA);
  assert.equal(lerErros(r, { mes: "2026-10", pessoa: "ana" }).length, 1);
});

test("medidor quebrado deixa a pessoa passar", async () => {
  const r = raiz(undefined, { padrao: { usdPorDia: 0.01 } });
  const estado = estadoNovo();
  mkdirSync(join(estado, "agents/ana/agent"), { recursive: true });
  writeFileSync(join(estado, "agents/ana/agent/openclaw-agent.sqlite"), "quebrado");
  assert.equal(await criarGuarda({ raiz: r, estado, agora: () => AGORA, maxIdadeMs: 0, diario: diarioEmMemoria() }).antesDaResposta({ agentId: "ana", corpo: "oi" }), undefined);
});

test("teto de tool por turno: recusa a partir da chamada seguinte ao teto, registra uma vez e conta por turno", () => {
  const r = raiz(undefined, { padrao: { toolsPorTurno: 3 }, pessoas: { gustavo: { toolsPorTurno: 1 } } });
  const guarda = criarGuarda({ raiz: r, estado: estadoNovo(), agora: () => AGORA });
  const chamar = (agentId, runId) => guarda.antesDaTool({ agentId, runId });
  for (let i = 0; i < 3; i++) assert.equal(chamar("ana", "t1"), undefined);
  assert.deepEqual(chamar("ana", "t1"), { block: true, blockReason: FRASE_TETO_TOOLS });
  assert.equal(chamar("ana", "t1").block, true);
  // Outro turno começa do zero, e o teto por turno vale também para o dono.
  assert.equal(chamar("ana", "t2"), undefined);
  assert.equal(chamar("gustavo", "t3"), undefined);
  assert.equal(chamar("gustavo", "t3").block, true);
  // Sem id de turno não há o que contar.
  assert.equal(chamar("ana", undefined), undefined);
  guarda.fimDoTurno({ runId: "t1" });
  assert.equal(chamar("ana", "t1"), undefined);
  assert.deepEqual(lerErros(r, { mes: "2026-10" }).map((e) => [e.pessoa, e.tipo]), [["ana", "teto-tools"], ["gustavo", "teto-tools"]]);
});

test("teto de tool por turno: o tool_call não conta, só a tool que ele chama", () => {
  const r = raiz(undefined, { padrao: { toolsPorTurno: 2 } });
  const guarda = criarGuarda({ raiz: r, estado: estadoNovo(), agora: () => AGORA });
  const chamar = (toolName) => guarda.antesDaTool({ agentId: "ana", runId: "t1", toolName });
  for (let i = 0; i < 2; i++) {
    assert.equal(chamar("tool_call"), undefined);
    assert.equal(chamar("composio_ana__eu"), undefined);
  }
  assert.equal(chamar("tool_call"), undefined);
  assert.equal(chamar("composio_ana__eu").block, true);
});

test("tetos.json inválido não desliga a guarda: vale o padrão", () => {
  const r = raiz();
  writeFileSync(arquivoTetos(r), "{");
  const guarda = criarGuarda({ raiz: r, estado: estadoNovo(), agora: () => AGORA });
  for (let i = 0; i < TETOS_PADRAO.toolsPorTurno; i++) assert.equal(guarda.antesDaTool({ agentId: "ana", runId: "t1" }), undefined);
  assert.equal(guarda.antesDaTool({ agentId: "ana", runId: "t1" }).block, true);
});

test("um tetos.json válido passa e o plugin aponta os ganchos que a guarda atende", (t) => {
  const aqui = new URL(".", import.meta.url);
  // Arquivo próprio numa pasta temporária: o teste não lê o workspace de ninguém.
  const pasta = mkdtempSync(join(tmpdir(), "tetos-")); t.after(() => rmSync(pasta, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  writeFileSync(join(pasta, "tetos.json"), JSON.stringify({}));
  assert.doesNotThrow(() => validarTetos(JSON.parse(readFileSync(join(pasta, "tetos.json"), "utf8"))));
  const plugin = readFileSync(new URL("../agente/plugin/index.js", aqui), "utf8");
  for (const gancho of ["before_agent_reply", "before_tool_call", "agent_end", "before_prompt_build"]) assert.ok(plugin.includes(`"${gancho}"`), gancho);
  // O OpenClaw carrega o plugin com require(): import estático de ops/ quebraria a carga.
  assert.ok(!/^import .*\.\.\//m.test(plugin));
  assert.ok(existsSync(new URL("../agente/plugin/openclaw.plugin.json", aqui)));
});

test("diário no banco: grava e lê o dia, sem texto, e o dia seguinte começa vazio", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const d = diarioNoBanco(async () => banco);
  await d.gravar({ dia: "2026-10-19", quando: 5, pessoas: { gustavo: { sessoes: { s1: { custoUsd: 0.5 } }, ultimo: null } } });
  assert.deepEqual(await d.ler("2026-10-19"), { dia: "2026-10-19", quando: 5, pessoas: { gustavo: { sessoes: { s1: { custoUsd: 0.5 } }, ultimo: null } } });
  assert.equal(await d.ler("2026-10-20"), null);
});

test("entrar por crons.mjs não quebra no ciclo crons -> modelo -> consumo", () => {
  // Processo novo: no do teste, consumo.mjs já foi avaliado antes de crons.mjs.
  const saida = execFileSync(process.execPath, ["--input-type=module", "-e", "await import('../aprovacao/crons.mjs'); console.log('ok')"], { cwd: import.meta.dirname, encoding: "utf8" });
  assert.equal(saida.trim(), "ok");
});

test("liberar mais: hoje soma ao teto só no dia; teto troca o diário de vez", async () => {
  const { mkdtempSync, mkdirSync, writeFileSync, readFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { liberarMais, lerTetos, tetoDe } = await import("./consumo.mjs");
  const raiz = mkdtempSync(join(tmpdir(), "tetos-")); mkdirSync(dirname(arquivoPessoas(raiz)), { recursive: true });
  writeFileSync(arquivoTetos(raiz), JSON.stringify({ padrao: { usdPorDia: 0.5 } }));
  const hoje = Date.parse("2026-10-23T15:00:00Z"), amanha = hoje + 86400000;
  assert.equal(liberarMais(raiz, "ana", { modo: "hoje", usd: 0.5 }, hoje).usdPorDia, 1);
  assert.equal(liberarMais(raiz, "ana", { modo: "hoje", usd: 0.5 }, hoje).usdPorDia, 1.5, "dois cliques somam");
  assert.equal(tetoDe(lerTetos(raiz), "ana", amanha).usdPorDia, 0.5, "no dia seguinte volta ao teto");
  assert.equal(liberarMais(raiz, "ana", { modo: "teto", usd: 2 }, amanha).usdPorDia, 2);
  assert.equal(JSON.parse(readFileSync(arquivoTetos(raiz), "utf8")).pessoas.ana.usdPorDia, 2);
  assert.throws(() => liberarMais(raiz, "ana", { modo: "hoje", usd: -1 }, hoje));
  assert.throws(() => liberarMais(raiz, "ana", { modo: "outro", usd: 1 }, hoje));
});

test("estadoDoOpenClaw lê o perfil do cliente.json quando BRAIN_PERFIL falta", (t) => {
  const ws = mkdtempSync(join(tmpdir(), "consumo-ws-")); t.after(() => rmSync(ws, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  mkdirSync(join(ws, "config")); writeFileSync(join(ws, "config", "cliente.json"), JSON.stringify({ perfil: "revy" }));
  assert.equal(estadoDoOpenClaw({ BRAIN_WORKSPACE: ws }), join(homedir(), ".openclaw-revy"));
  assert.equal(estadoDoOpenClaw({ BRAIN_WORKSPACE: ws, BRAIN_PERFIL: "x" }), join(homedir(), ".openclaw-x"));
});
