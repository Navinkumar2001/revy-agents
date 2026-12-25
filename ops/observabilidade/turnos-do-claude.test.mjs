// A linha por resposta do que roda no Claude Code, pelo criarClaudeCode de verdade com um `claude` de mentira: chat, rotina,
// Telegram, resumo, etapa de card e rotina de evento; falhas, parada e recusa; e nada de texto, comando, caminho ou segredo.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { criarFluxo } from "../claude-code/fluxo.mjs";
import { custoDaChamada } from "../operacao/consumo.mjs";
import { lerPassos } from "../agente/passos.mjs";
import { criarClaudeCode } from "../../site/servidor/claude-code.mjs";
import { FRASES, turnosEmMemoria, usarTurnos } from "./turnos.mjs";
import { criarTurnoDoClaude } from "./turnos-do-claude.mjs";

const CONVERSA = "7d4c1f0e-8a52-4b7e-9d3a-1c2b3a4d5e6f", AGENTE = "zq-inventado-7";
const SEGREDOS = ["sk-ant-api03-SEGREDOSEGREDO", "SENHA_DO_BANCO=x1y2", "/home/ana/financas.xlsx", "C:\\Users\\ana", "rm -rf", "minha mensagem secreta", "resposta confidencial", "ana@exemplo.com"];
const TUDO = SEGREDOS.join(" | "), PEDIDO = "minha mensagem secreta: rm -rf em /home/ana/financas.xlsx";

function montar(t, { rodar, estado = {}, login = async () => ({ estado: "logado", dica: "" }), env = {}, ...extra }) {
  const raiz = mkdtempSync(join(tmpdir(), "turnos-cc-"));
  t.after(() => rmSync(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  mkdirSync(join(raiz, "config"), { recursive: true });
  writeFileSync(join(raiz, "config", "pessoas.json"), JSON.stringify({ ana: { nome: "Ana", dono: true } }));
  writeFileSync(join(raiz, "config", "agentes.json"), JSON.stringify({ agentes: { [AGENTE]: { nome: "Zq Inventado", personagem: "ideias", faz: "", instrucoes: "", contas: "todas" } } }));
  const memoria = turnosEmMemoria();
  usarTurnos(raiz, memoria);
  const estados = new Map(Object.entries(estado).map(([k, v]) => [k, typeof v === "function" ? v(raiz) : v]));
  const ciclo = {
    estadoDe: (c) => estados.get(c) ?? null,
    preparar: async ({ conversa, repo }) => { const antes = estados.get(conversa); estados.set(conversa, { ...antes, nome: repo?.nome ?? null, cwd: raiz }); return { cwd: raiz, branch: "claude/x", primeira: !antes?.iniciada }; },
    iniciou: (c) => { estados.get(c).iniciada = true; }, parou: () => {}, consumirParado: () => false, guardar: async () => ({ guardou: false }), fechar: async () => ({ mudou: false }), limparParadas: async () => [], navegador: () => "nenhum",
  };
  const cc = criarClaudeCode({ raiz, estadoPassos: () => raiz, home: raiz, reposDir: join(raiz, "repos"), env, login, ciclo, rodar, clonar: async () => {}, ...extra });
  const linhas = async () => { await new Promise((r) => setTimeout(r, 20)); return memoria.linhas; };
  return { raiz, cc, linhas, passos: (id = CONVERSA) => lerPassos(raiz, id, 0).eventos };
}
// O `claude` de mentira: passa as linhas do stream-json pelo leitor de verdade, com os eventos que ele daria ao painel.
const falas = (linhas) => async (o) => {
  const fluxo = criarFluxo({ trace: true });
  for (const l of linhas) { for (const e of fluxo.linha(JSON.stringify(l)) ?? []) o.aoEvento?.(e); await new Promise((r) => setTimeout(r, 2)); }
  const r = fluxo.resultado();
  return { ...r, sessao: o.sessao };
};
const usa = (id, name, input) => ({ type: "assistant", message: { id: `m-${id}`, content: [{ type: "tool_use", id, name, input }] } });
const voltou = (id, content, is_error = false) => ({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, content, is_error }] } });
const RESULTADO = { type: "result", subtype: "success", is_error: false, result: TUDO, modelUsage: { x: { inputTokens: 1000, outputTokens: 50, cacheReadInputTokens: 9000, cacheCreationInputTokens: 10 } } };
const CONVERSA_INTEIRA = [
  usa("a", "Bash", { command: `echo ${TUDO}`, description: TUDO }), voltou("a", TUDO, true),
  usa("b", "Read", { file_path: "/home/ana/financas.xlsx" }), voltou("b", TUDO),
  usa("c", "mcp__servidor_novo__fazer", { x: TUDO }), voltou("c", "Recusado por quem aprova. Não fiz.", true),
  { type: "assistant", message: { id: "m-fim", content: [{ type: "text", text: TUDO }] } }, RESULTADO,
];
const semSegredo = (linhas) => { for (const s of SEGREDOS) assert.ok(!JSON.stringify(linhas).includes(JSON.stringify(s).slice(1, -1)), s); };

test("chat com agente inventado: uma linha com a hora do `inicio`, ferramentas da lista fechada, tokens, sem custo na assinatura e sem nenhum texto", async (t) => {
  const m = montar(t, { rodar: falas(CONVERSA_INTEIRA) });
  await m.cc.enviar({ texto: PEDIDO, conversa: CONVERSA, pessoa: "ana", agente: AGENTE, modelo: "claude-code:haiku" });
  const linhas = await m.linhas(), [l] = linhas;
  assert.equal(linhas.length, 1);
  assert.equal(l.quando.getTime(), m.passos().find((e) => e.tipo === "inicio").t);
  assert.deepEqual([l.pessoa, l.agente, l.canal, l.motor, l.modelo, l.sessao, l.conversa, l.resultado, l.motivo, l.erro], ["ana", AGENTE, "painel", "claude-code", "claude-code:haiku", CONVERSA, CONVERSA, "ok", null, null]);
  assert.deepEqual([l.entrada, l.saida, l.cache_lido, l.cache_escrito, l.custo], [1000, 50, 9000, 10, null]);
  assert.ok(l.primeira_ms !== null && l.primeira_ms <= l.duracao_ms);
  assert.deepEqual(l.ferramentas.map((f) => [f.n, f.erros]), [[1, 1], [1, 0], [1, 0]], "a que ficou sem o sim não é erro");
  assert.equal(l.ferramentas[2].nome, "Trabalhando");
  semSegredo(linhas);
});

test("DeepSeek no Claude Code: o custo é o da tabela, somado como na aba Uso", async (t) => {
  const m = montar(t, { env: { OPENCODE_API_KEY: "chave" }, rodar: falas([RESULTADO]) });
  await m.cc.enviar({ texto: "oi", conversa: CONVERSA, pessoa: "ana", modelo: "claude-code-deepseek" });
  const [l] = await m.linhas();
  const esperado = custoDaChamada("opencode-go/deepseek-v4.1-flash", { input: 1000, output: 50, cacheRead: 9000, cacheWrite: 10 });
  assert.ok(esperado > 0);
  assert.equal(l.custo, Math.round(esperado * 1e6) / 1e6);
});

test("canal: rotina, Telegram, apresentação e resumo; a sonda não conta", async (t) => {
  const m = montar(t, { rodar: falas([RESULTADO]) });
  const pedido = { texto: "oi", conversa: CONVERSA, pessoa: "ana", agente: AGENTE };
  await m.cc.enviar({ ...pedido, rotina: { id: "resumo-da-manha", versao: "abc123" } });
  await m.cc.enviar({ ...pedido, canal: "telegram" });
  await m.cc.enviar({ ...pedido, canal: "sistema" });
  await m.cc.enviar({ ...pedido, canal: null });
  await m.cc.resumir({ conversa: CONVERSA, pessoa: "ana", agente: AGENTE });
  assert.deepEqual((await m.linhas()).map((l) => [l.canal, l.rotina, l.agente, l.resultado]), [["rotina", "resumo-da-manha", AGENTE, "ok"], ["telegram", null, AGENTE, "ok"], ["sistema", null, AGENTE, "ok"], ["sistema", null, AGENTE, "ok"]]);
});

test("falha: a frase é a que a pessoa viu, o texto cru do CLI só escolhe o motivo", async (t) => {
  const casos = [
    [async () => { throw new Error(`Invalid API key · Please run /login ${TUDO}`); }, "login"],
    [async () => ({ erro: `API Error: 529 overloaded ${TUDO}`, texto: "" }), "modelo"],
    [async () => { throw new Error(`fetch failed ECONNRESET ${TUDO}`); }, "conexao"],
    [async () => { throw Object.assign(new Error("limite"), { limite: { tipo: "five_hour", voltaEm: null } }); }, "limite"],
    [async () => { throw new Error(`o Claude Code ficou 30 min sem responder ${TUDO}`); }, "tempo"],
    [async () => { throw new Error(TUDO); }, "outro"],
  ];
  for (const [rodar, motivo] of casos) {
    const m = montar(t, { rodar });
    let vista = null;
    await m.cc.enviar({ texto: PEDIDO, conversa: CONVERSA, pessoa: "ana", agente: AGENTE }).catch((e) => { vista = e.message; });
    const linhas = await m.linhas();
    assert.deepEqual([linhas.length, linhas[0].resultado, linhas[0].motivo, linhas[0].erro], [1, "falhou", motivo, vista.slice(0, 200)], motivo);
    semSegredo(linhas);
  }
});

test("sem login a pessoa ficou sem resposta: conta; pedido recusado na porta e agente ocupado: não contam", async (t) => {
  const semLogin = montar(t, { rodar: falas([RESULTADO]), login: async () => ({ estado: "expirou", dica: "Entre de novo." }) });
  await assert.rejects(semLogin.cc.enviar({ texto: "oi", conversa: CONVERSA, pessoa: "ana" }));
  assert.deepEqual((await semLogin.linhas()).map((l) => [l.resultado, l.motivo]), [["falhou", "login"]]);
  let soltar;
  const m = montar(t, { rodar: () => new Promise((ok) => { soltar = () => ok({ texto: "a", erro: null }); }) });
  await assert.rejects(m.cc.enviar({ texto: "", conversa: CONVERSA, pessoa: "ana" }));
  await assert.rejects(m.cc.enviar({ texto: "oi", conversa: "torta", pessoa: "ana" }));
  const primeiro = m.cc.enviar({ texto: "oi", conversa: CONVERSA, pessoa: "ana" });
  for (let i = 0; !soltar && i < 400; i++) await new Promise((r) => setTimeout(r, 5));
  await assert.rejects(m.cc.enviar({ texto: "de novo", conversa: CONVERSA, pessoa: "ana" }), (e) => e.status === 503);
  soltar(); await primeiro;
  assert.deepEqual((await m.linhas()).map((l) => l.resultado), ["ok"]);
});

test("a pessoa parou: `parado`, sem motivo", async (t) => {
  const m = montar(t, { rodar: ({ sinal }) => new Promise((_, nao) => sinal.addEventListener("abort", () => nao(Object.assign(new Error("cancelado"), { cancelado: true })))) });
  const p = m.cc.enviar({ texto: "oi", conversa: CONVERSA, pessoa: "ana" });
  for (let i = 0; !m.passos().length && i < 400; i++) await new Promise((r) => setTimeout(r, 5));
  m.cc.cancelar({ conversa: CONVERSA, pessoa: "ana" });
  assert.equal((await p).parado, true);
  assert.deepEqual((await m.linhas()).map((l) => [l.resultado, l.motivo, l.erro, l.primeira_ms]), [["parado", null, null, null]]);
});

test("etapa de card: canal fabrica com o card e a etapa; os dois lados da revisão são duas linhas; a sessão que sumiu não conta", async (t) => {
  const card = { numero: 12, conversa: CONVERSA, pessoa: "ana", agente: AGENTE, repo: "acme/loja", titulo: TUDO, modelo: "claude-code" };
  const m = montar(t, { rodar: falas(CONVERSA_INTEIRA) });
  const etapa = (qual, extra = {}) => m.cc.rodarEtapa({ card, etapa: qual, texto: TUDO, sessao: crypto.randomUUID(), primeira: true, aoPergunta: () => {}, aoControle: () => {}, ...extra });
  await etapa("dev");
  await Promise.all([etapa("review"), etapa("seguranca")]);
  const linhas = await m.linhas();
  assert.deepEqual(linhas.map((l) => [l.canal, l.card, l.etapa, l.agente, l.resultado, l.entrada]).sort(), [["fabrica", 12, "dev", AGENTE, "ok", 1000], ["fabrica", 12, "review", AGENTE, "ok", 1000], ["fabrica", 12, "seguranca", AGENTE, "ok", 1000]]);
  semSegredo(linhas);
  const falha = montar(t, { rodar: async (o) => (o.primeira ? { erro: `API Error: 500 ${TUDO}` } : { erro: "No conversation found with session ID: x" }) });
  const r = (primeira) => falha.cc.rodarEtapa({ card, etapa: "dev", texto: "x", sessao: crypto.randomUUID(), primeira, aoPergunta: () => {}, aoControle: () => {} });
  await r(false); await r(true);
  const f = await falha.linhas();
  assert.deepEqual(f.map((l) => [l.resultado, l.motivo]), [["falhou", "modelo"]]);
  semSegredo(f);
});

test("a rotina de evento que o Claude Code roda: canal rotina, com o id dela e as ferramentas", async () => {
  const memoria = turnosEmMemoria(), raiz = join(tmpdir(), "turnos-cc-nao-existe");
  const turno = criarTurnoDoClaude({ raiz, base: { pessoa: "ana", agente: AGENTE, canal: "rotina", rotina: "review-prs", sessao: crypto.randomUUID(), modelo: "claude-code" }, registrar: (x) => memoria.registrar(x) });
  turno.abrir(1000);
  turno.evento({ tipo: "passo", fase: "fim", id: "a", tool: "Read", rotulo: "Lendo arquivos", ok: true, ms: 5 }, 1200);
  turno.acabou({ texto: TUDO }); turno.gravar();
  await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(memoria.linhas.map((l) => [l.canal, l.rotina, l.agente, l.ferramentas.length, l.resultado]), [["rotina", "review-prs", AGENTE, 1, "ok"]]);
});

test("observar nunca atrapalha: evento torto, resultado vazio, falha sem erro e registro que lança", async () => {
  for (const registrar of [async () => { throw new Error("fora"); }, () => { throw new Error("fora"); }]) {
    const turno = criarTurnoDoClaude({ raiz: ".", base: { canal: "painel" }, registrar });
    for (const e of [null, {}, { tipo: "passo" }, { tipo: "passo", fase: "fim" }]) assert.doesNotThrow(() => turno.evento(e));
    assert.doesNotThrow(() => { turno.gastou(null); turno.acabou(undefined); turno.falhou(null); turno.gravar(); });
  }
  await new Promise((r) => setTimeout(r, 5));
  assert.ok(FRASES.outro);
});
