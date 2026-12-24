// Texto ao vivo pelo gateway (DeepSeek, Ember e qualquer modelo no OpenClaw): o plugin ouve api.runtime.events.onAgentEvent e
// os eventos `assistant` (o acumulado da mensagem em `data.text`) viram `parcial` nos passos antes do fim. O texto escrito antes
// de uma tool vira "texto entre passos" uma vez só, e nada sai depois do `fim`. Mesmo molde de trace.test.mjs: um subprocesso
// registra o plugin com uma api de mentira, que também guarda quem ouve os eventos do gateway.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { raizDoMotor } from "../../comum/raizes.mjs";
import { criarParciais } from "../passos.mjs";

const PLUGIN = pathToFileURL(join(raizDoMotor(), "ops", "agente", "plugin", "index.js")).href;
const PASSOS = pathToFileURL(join(raizDoMotor(), "ops", "agente", "passos.mjs")).href;

// `roteiro`: [gancho, ctx, evento] ou ["evento", { runId, stream, data }] (o que o gateway publica) ou ["ler", rótulo, sessão?]
// (guarda o que o painel leria naquela hora: lerPassos desde 0, com o parcial no fim; sem sessão, "sessao-viva").
// ["cru", runId, pedaço]: o pedaço cru que o stream remendado do modelo entrega (TEXTO_CRU). ["dormir", ms] espera.
function rodar(t, roteiro) {
  const ws = mkdtempSync(join(tmpdir(), "plugin-ao-vivo-"));
  t.after(() => rmSync(ws, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  for (const p of ["config", "estado", "estado-perfil"]) mkdirSync(join(ws, p), { recursive: true });
  writeFileSync(join(ws, "config", "cliente.json"), JSON.stringify({ modulos: {} }));
  writeFileSync(join(ws, "config", "pessoas.json"), "{}");
  const script = `
    const handlers = {}, ouvintes = [], lidas = {};
    const api = { on(n, f) { (handlers[n] ??= []).push(f); }, logger: { error() {}, warn() {} }, runtime: { events: { onAgentEvent(f) { ouvintes.push(f); return () => {}; } } } };
    const { default: plugin } = await import(${JSON.stringify(PLUGIN)});
    const { lerPassos } = await import(${JSON.stringify(PASSOS)});
    plugin.register(api);
    await new Promise((r) => setTimeout(r, 3000));
    for (const [nome, a, b] of ${JSON.stringify(roteiro)}) {
      if (nome === "evento") for (const f of ouvintes) f({ seq: 1, ts: Date.now(), ...a });
      else if (nome === "ler") lidas[a] = lerPassos(process.env.OPENCLAW_STATE_DIR, b ?? "sessao-viva", 0).eventos;
      else if (nome === "cru") for (const f of globalThis[Symbol.for("brain.texto-cru")] ?? []) f(a, b);
      else if (nome === "dormir") await new Promise((r) => setTimeout(r, a));
      else for (const f of handlers[nome] ?? []) await f(b ?? {}, a);
      await new Promise((r) => setTimeout(r, 20));
    }
    await new Promise((r) => setTimeout(r, 300));
    lidas.fim = lerPassos(process.env.OPENCLAW_STATE_DIR, "sessao-viva", 0).eventos;
    process.stdout.write(JSON.stringify(lidas));
    process.exit(0);`;
  const env = { ...process.env, BRAIN_MOTOR: raizDoMotor(), BRAIN_WORKSPACE: ws, OPENCLAW_STATE_DIR: join(ws, "estado-perfil") };
  delete env.BRAIN_RAIZ;
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", script], { env, encoding: "utf8", timeout: 30000 });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}
const CTX = { sessionId: "sessao-viva", sessionKey: "agent:zq-novo-3:explicit:sessao-viva", agentId: "ana--zq-novo-3", runId: "r1" };
const escreveu = (texto, runId = "r1") => ["evento", { runId, stream: "assistant", data: { text: texto, delta: "" } }];
const forma = (eventos) => eventos.filter((e) => e.tipo !== "pensamento").map((e) => [e.tipo, e.fase ?? null]);

test("gateway: o texto cresce em `parcial` antes do fim; o de antes da tool vira texto entre passos uma vez; a resposta não sobra depois do fim", (t) => {
  const tool = { toolName: "read", toolCallId: "c1", params: { path: "USER.md" }, durationMs: 40 };
  const comTool = { lastAssistant: { content: [{ type: "text", text: "Vou ler o USER.md." }, { type: "toolCall" }] } };
  const final = { lastAssistant: { content: [{ type: "text", text: "Pronto: li o USER.md e está tudo certo." }] }, usage: { input: 10, output: 5 } };
  const lidas = rodar(t, [
    ["llm_input", CTX],
    escreveu("Vou"), ["ler", "primeiro"],
    ["dormir", 200], escreveu("Vou ler o USER.md."), ["ler", "antesDaTool"],
    ["before_tool_call", CTX, tool], ["ler", "naTool"],
    ["after_tool_call", CTX, tool],
    // A 2026.9.6 dá o llm_output da volta com tool depois da tool: o mesmo texto não entra de novo.
    ["llm_output", CTX, comTool],
    ["llm_input", CTX],
    escreveu("Pronto:"), ["dormir", 200], escreveu("Pronto: li o USER.md"), ["ler", "final"],
    ["agent_end", CTX, { success: true, messages: [] }],
    // Evento atrasado depois do fim do turno: não pode virar parcial que a próxima pergunta veria.
    escreveu("Pronto: li o USER.md e está tudo certo."),
    ["llm_output", CTX, final],
    escreveu("sobra depois do fim"),
  ]);
  const parcial = (eventos) => eventos.filter((e) => e.tipo === "parcial").map((e) => e.texto);
  assert.deepEqual(parcial(lidas.primeiro), ["Vou"], "o primeiro pedaço já aparece, antes de qualquer passo");
  assert.deepEqual(parcial(lidas.antesDaTool), ["Vou ler o USER.md."], "o painel lê o acumulado, não os pedaços");
  assert.deepEqual(parcial(lidas.naTool), [], "o passo começou: o parcial sai");
  assert.deepEqual(forma(lidas.naTool).slice(-2), [["texto", null], ["passo", "inicio"]], "o texto de antes da tool vem antes do passo");
  assert.deepEqual(parcial(lidas.final), ["Pronto: li o USER.md"]);
  assert.deepEqual(forma(lidas.fim), [["inicio", null], ["modelo", "inicio"], ["texto", null], ["passo", "inicio"], ["passo", "fim"], ["modelo", "fim"], ["modelo", "inicio"], ["modelo", "fim"], ["resumo", null], ["fim", null]]);
  assert.equal(lidas.fim.filter((e) => e.tipo === "texto").length, 1, "texto entre passos uma vez só");
  assert.equal(lidas.fim.find((e) => e.tipo === "texto").texto, "Vou ler o USER.md.");
  assert.deepEqual(parcial(lidas.fim), [], "depois do fim não sobra parcial");
});

test("gateway: evento de outra sessão (o run que este plugin não conhece) não vira parcial aqui", (t) => {
  const lidas = rodar(t, [["llm_input", CTX], escreveu("de outro run", "r-outro"), ["ler", "depois"]]);
  assert.deepEqual(lidas.depois.filter((e) => e.tipo === "parcial"), []);
});

test("criarParciais: grava no máximo um parcial por intervalo, sempre o acumulado, e nada depois de encerrar até abrir de novo", () => {
  let agora = 0;
  const gravados = [];
  const p = criarParciais({ gravar: (s, e) => gravados.push([s, e.texto]), agora: () => agora, intervalo: 150 });
  p.escreveu("s", "A"); agora = 50; p.escreveu("s", "AB"); agora = 160; p.escreveu("s", "ABC");
  assert.deepEqual(gravados, [["s", "A"], ["s", "ABC"]]);
  assert.equal(p.fechar("s"), "ABC");
  assert.equal(p.fechar("s"), "", "fechado uma vez, o texto não volta");
  p.encerrar("s"); agora = 1000; p.escreveu("s", "tarde");
  assert.equal(gravados.length, 2);
  p.abrir("s"); p.escreveu("s", "novo turno");
  assert.deepEqual(gravados.at(-1), ["s", "novo turno"]);
  p.escreveu("s", "   "); assert.equal(gravados.length, 3, "só espaço não vira parcial");
});

const pensou = (texto, runId = "r1") => ["evento", { runId, stream: "thinking", data: { text: texto, delta: "" } }];
const parciais = (eventos) => eventos.filter((e) => e.tipo === "parcial").map((e) => [e.texto, e.pensamento ?? null]);

test("gateway: modelo que pensa (DeepSeek, Ember) mostra o raciocínio ao vivo e o texto cru que o stream remendado entrega", (t) => {
  const tool = { toolName: "read", toolCallId: "c1", params: { path: "NOTA.md" }, durationMs: 40 };
  const lidas = rodar(t, [
    ["llm_input", CTX],
    pensou("Vou ver"), ["ler", "pensando"],
    ["dormir", 200], ["cru", "r1", "Vou "], ["ler", "cru1"],
    ["dormir", 200], ["cru", "r1", "ler o <thi"], ["ler", "tagPelaMetade"],
    ["dormir", 200], ["cru", "r1", "arquivo."], ["ler", "antesDaTool"],
    ["before_tool_call", CTX, tool], ["after_tool_call", CTX, tool],
    // A volta seguinte (o llm_input não vem de novo na 2026.9.6) começa o texto do zero.
    ["dormir", 200], pensou("Agora respondo"), ["dormir", 200], ["cru", "r1", "Pronto."], ["ler", "segunda"],
    ["cru", "r-outro", "de outro run"], ["ler", "outro"],
    ["agent_end", CTX, { success: true, messages: [] }], ["dormir", 1700],
    // Turno de modelo que não pensa: o texto ao vivo vem pelo `assistant`, limpo; o cru não vira parcial.
    ["llm_input", { ...CTX, runId: "r2" }], ["cru", "r2", "sem pensar"], ["ler", "semPensar"],
  ]);
  assert.deepEqual(parciais(lidas.pensando), [["", "Vou ver"]], "o raciocínio aparece antes do texto");
  assert.deepEqual(parciais(lidas.cru1), [["Vou ", null]], "o texto cru já aparece aos poucos (o raciocínio já mostrado fica no painel)");
  assert.deepEqual(parciais(lidas.tagPelaMetade), [["Vou ler o ", null]], "tag do modelo pela metade não aparece");
  assert.deepEqual(parciais(lidas.antesDaTool), [["Vou ler o ", null]], "texto depois de tag crua fica fora");
  assert.deepEqual(parciais(lidas.segunda), [["Pronto.", null]], "a volta nova escreve do zero");
  assert.deepEqual(parciais(lidas.outro), parciais(lidas.segunda), "pedaço de outro run não entra");
  assert.deepEqual(parciais(lidas.semPensar), [], "sem raciocínio na chamada, o texto cru não aparece");
});

test("voz: sessão da chave da conversa com outro id (talk.client.create) grava passos e parcial na conversa; Telegram e id igual ficam como estavam", (t) => {
  const conversa = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
  const voz = { sessionId: "9f8e7d6c-5b4a-4f3e-8d2c-1b0a9f8e7d6c", sessionKey: `agent:ana--zq-voz-9:explicit:${conversa}`, agentId: "ana--zq-voz-9", runId: "rv" };
  const zap = { sessionId: "5e6f7a8b-9c0d-4e1f-8a2b-3c4d5e6f7a8b", sessionKey: "agent:ana--zq-voz-9:telegram:direct:1000000001", agentId: "ana--zq-voz-9", runId: "rz" };
  const final = { lastAssistant: { content: [{ type: "text", text: "Feito." }] }, usage: { input: 1, output: 1 } };
  const lidas = rodar(t, [
    ["llm_input", voz], ["evento", { runId: "rv", stream: "assistant", data: { text: "Falando", delta: "" } }], ["ler", "vozVivo", conversa],
    ["llm_output", voz, final], ["agent_end", voz, { success: true, messages: [] }], ["dormir", 100],
    ["llm_input", zap], ["llm_output", zap, final], ["agent_end", zap, { success: true, messages: [] }], ["dormir", 100],
    ["llm_input", CTX], ["llm_output", CTX, final], ["agent_end", CTX, { success: true, messages: [] }], ["dormir", 100],
    ["ler", "conversa", conversa], ["ler", "sessaoDaVoz", voz.sessionId], ["ler", "zap", zap.sessionId],
  ]);
  assert.deepEqual(parciais(lidas.vozVivo), [["Falando", null]], "o texto ao vivo da voz chega na conversa");
  assert.deepEqual(lidas.conversa.map((e) => e.tipo), ["inicio", "modelo", "modelo", "resumo", "fim"]);
  assert.deepEqual(lidas.sessaoDaVoz, [], "nada no id solto da sessão da voz");
  assert.deepEqual(lidas.zap.map((e) => e.tipo), ["inicio", "modelo", "modelo", "resumo", "fim"], "Telegram segue pelo id da sessão");
  assert.deepEqual(lidas.fim.map((e) => e.tipo), ["inicio", "modelo", "modelo", "resumo", "fim"], "chave com o próprio id segue igual");
});
