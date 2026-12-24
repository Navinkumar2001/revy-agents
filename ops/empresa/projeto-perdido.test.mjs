// O agente que perde um projeto: o que ele já leu não segue com ele, nem na conversa do painel, nem no Telegram e no WhatsApp,
// nem na rotina que era do projeto.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { criarProjeto } from "./projetos.mjs";
import { ARQUIVO_PROJETOS_AGENTES, definirAcesso, definirNoAgente, definirNoProjeto } from "./projetos-do-agente.mjs";
import { NAO_CONTINUA, SEM_RESUMO, anotarPerdas, conversaContinua, exigirConversa, exigirSemResumo, turnoTerminou } from "./projeto-perdido.mjs";
import { rodarDevidos } from "../aprovacao/crons.mjs";
import { cuidarDasSessoes, decidir } from "../canal/sessoes.mjs";

const T = Date.UTC(2026, 9, 24, 15), CONVERSA = "3a1b2c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d";
function pasta(t) {
  const raiz = mkdtempSync(join(tmpdir(), "perdido-"));
  t.after(() => rmSync(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  mkdirSync(join(raiz, "config"), { recursive: true });
  writeFileSync(join(raiz, "config/pessoas.json"), JSON.stringify({ ana: { dono: true } }));
  const ficha = (nome, extra = {}) => ({ nome, personagem: "ideias", faz: "", instrucoes: "", contas: [], ...extra });
  writeFileSync(join(raiz, "config/agentes.json"), JSON.stringify({ agentes: { zelador: ficha("Zelador"), corredor: ficha("Corredor") } }));
  for (const nome of ["Obra", "Loja"]) criarProjeto(raiz, { nome, descricao: "", icone: "", cor: "#112233", colaboradores: [], instrucoes: "" });
  return raiz;
}
const segue = (raiz, desde, agora, extra = {}) => conversaContinua(raiz, "zelador", { conversa: CONVERSA, desde, agora, ...extra });

test("quem está em Todos continua qualquer conversa; ao ganhar uma lista, as de antes param e as novas seguem", (t) => {
  const raiz = pasta(t);
  assert.equal(segue(raiz, undefined, T), true);
  definirAcesso(raiz, "zelador", ["obra"]);
  assert.equal(segue(raiz, T - 1000, T), false);
  assert.equal(segue(raiz, T + 1, T + 2), true);
  assert.equal(segue(raiz, undefined, T + 2), false, "sem saber quando ela começou, fecha");
  assert.equal(conversaContinua(raiz, "corredor", { desde: 1, agora: T }), true);
  assert.equal(conversaContinua(raiz, "revy", { desde: 1, agora: T }), true);
  assert.throws(() => exigirConversa(raiz, "zelador", { desde: T - 1000, agora: T }), (e) => e.status === 409 && e.message === NAO_CONTINUA);
});

test("ganhar um projeto não corta nada; perder corta; recuperar o mesmo projeto devolve a conversa", (t) => {
  const raiz = pasta(t);
  definirAcesso(raiz, "zelador", ["obra"]); anotarPerdas(raiz, T);
  definirNoAgente(raiz, "zelador", [{ projeto: "loja", ve: true }]);
  assert.equal(segue(raiz, T + 10, T + 20), true);
  definirNoProjeto(raiz, "loja", [{ agente: "zelador", ve: false }]);
  assert.equal(segue(raiz, T + 25, T + 30), false);
  assert.equal(segue(raiz, T + 31, T + 32), true);
  definirNoProjeto(raiz, "loja", [{ agente: "zelador", ve: true }]);
  assert.equal(segue(raiz, T + 25, T + 40), true, "ele vê a Loja de novo, e é só dela que a conversa sabia a mais");
  assert.equal(segue(raiz, T - 1, T + 40), false, "a de quando ele via todos segue fechada");
});

test("voltar a Todos solta as conversas, e uma lista nova depois disso corta de novo", (t) => {
  const raiz = pasta(t);
  definirAcesso(raiz, "zelador", ["obra"]); anotarPerdas(raiz, T);
  definirAcesso(raiz, "zelador", "todos"); anotarPerdas(raiz, T + 10);
  assert.equal(segue(raiz, T - 1, T + 11), true);
  definirAcesso(raiz, "zelador", ["obra"]);
  assert.equal(segue(raiz, T + 15, T + 20), false);
});

test("arquivo mudado à mão, estado apagado e regra ilegível: fecha", (t) => {
  const raiz = pasta(t);
  definirAcesso(raiz, "zelador", ["obra", "loja"]); anotarPerdas(raiz, T);
  assert.equal(segue(raiz, T + 1, T + 2), true);
  writeFileSync(join(raiz, ARQUIVO_PROJETOS_AGENTES), JSON.stringify({ zelador: ["obra"] }));
  assert.equal(segue(raiz, T + 1, T + 3), false);
  rmSync(join(raiz, "estado/projetos-perdidos.json"));
  assert.equal(segue(raiz, T + 4, T + 5), false);
  assert.equal(segue(raiz, T + 6, T + 7), true);
  writeFileSync(join(raiz, ARQUIVO_PROJETOS_AGENTES), "{ quebrado");
  assert.equal(segue(raiz, T + 6, T + 8), false);
  assert.equal(conversaContinua(raiz, "revy", { desde: 1, agora: T }), true);
});

test("conversa gravada num projeto que ele não vê não continua, tenha a hora que tiver", (t) => {
  const raiz = pasta(t);
  definirAcesso(raiz, "zelador", ["obra"]); anotarPerdas(raiz, T);
  assert.equal(segue(raiz, T + 5, T + 6, { projeto: "obra" }), true);
  assert.equal(segue(raiz, T + 5, T + 6, { projeto: "loja" }), false);
});

test("o turno que estava no ar quando ele perdeu o projeto fecha a conversa, mesmo que ela só vá ao banco depois", (t) => {
  const raiz = pasta(t);
  definirAcesso(raiz, "zelador", ["obra", "loja"]); anotarPerdas(raiz, T);
  definirAcesso(raiz, "zelador", ["obra"]); anotarPerdas(raiz, T + 50);
  turnoTerminou(raiz, "zelador", CONVERSA, T + 40, T + 60);
  assert.equal(segue(raiz, T + 60, T + 61), false);
  assert.equal(segue(raiz, T + 60, T + 61, { conversa: "outra" }), true);
  turnoTerminou(raiz, "zelador", "outra", T + 55, T + 60);
  assert.equal(segue(raiz, T + 60, T + 61, { conversa: "outra" }), true);
});

test("resumo de outra conversa: quem tem lista não recebe", (t) => {
  const raiz = pasta(t);
  exigirSemResumo(raiz, "zelador", "o que a Loja decidiu");
  definirAcesso(raiz, "zelador", ["obra"]);
  assert.throws(() => exigirSemResumo(raiz, "zelador", "o que a Loja decidiu"), (e) => e.status === 409 && e.message === SEM_RESUMO);
  exigirSemResumo(raiz, "zelador", undefined);
  exigirSemResumo(raiz, null, "x");
});

test("Telegram e WhatsApp: a sessão de antes recomeça uma vez, a de depois e a dos outros agentes seguem", async (t) => {
  const raiz = pasta(t), estado = mkdtempSync(join(tmpdir(), "perdido-estado-"));
  t.after(() => rmSync(estado, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  for (const e of ["ana", "ana--zelador", "ana--corredor"]) { mkdirSync(join(estado, "agents", e, "agent"), { recursive: true }); writeFileSync(join(estado, "agents", e, "agent", "openclaw-agent.sqlite"), ""); }
  const comecou = { "agent:ana--zelador:telegram:direct:1": T - 100, "agent:ana--zelador:whatsapp:direct:+5511999990000": undefined, "agent:ana--corredor:telegram:direct:1": T - 100, "agent:ana:telegram:direct:1": T - 100 };
  const lerSessoes = (arq) => Object.keys(comecou).filter((c) => arq.includes(join("agents", c.split(":")[1], "agent"))).map((chave) => ({ chave, sessionId: "s", lastInteractionAt: T, totalTokens: 10, temMensagemDepoisDoReset: true, comecou: comecou[chave] }));
  const rodar = async (agora, extra = {}) => {
    const chamadas = [];
    const r = await cuidarDasSessoes({ raiz, agora, pessoas: ["ana"], estado, lerSessoes, canais: ["telegram", "whatsapp"], enviar: async () => { throw new Error("não avisa"); }, chamar: async (m, p) => { chamadas.push([m, p.key, p.agentId]); comecou[p.key] = agora + 1; }, ...extra });
    assert.deepEqual(r.falhas, []);
    return chamadas;
  };
  assert.deepEqual(await rodar(T), []);
  definirAcesso(raiz, "zelador", ["obra"]);
  assert.deepEqual((await rodar(T + 10, { so: "recomecar" })).sort(), [["sessions.reset", "agent:ana--zelador:telegram:direct:1", "ana--zelador"], ["sessions.reset", "agent:ana--zelador:whatsapp:direct:+5511999990000", "ana--zelador"]]);
  assert.deepEqual(await rodar(T + 20), []);
});

test("sessões: recomeçar ganha de compactar, e `so` deixa o resto para o timer", () => {
  const chave = "agent:ana--zelador:telegram:direct:1", s = { chave, sessionId: "s", lastInteractionAt: T, totalTokens: 900_000, comecou: T - 5 };
  assert.deepEqual(decidir({ sessoes: [s], guarda: {}, agora: T, perdas: { zelador: T } }).map((d) => d.acao), ["recomecar"]);
  assert.deepEqual(decidir({ sessoes: [s], guarda: {}, agora: T, perdas: { corredor: T } }).map((d) => d.acao), ["compactar"]);
});

test("rotina de projeto que o agente dela não vê: a mesma falha do projeto que não existe, e o modelo não roda", async (t) => {
  const raiz = pasta(t), T0 = Date.UTC(2026, 9, 24, 11), T1 = T0 + 60_000;
  execFileSync("git", ["init", "-q", raiz]);
  const cron = (id, projeto, agente) => ({ id, pessoa: "ana", horario: "* * * * *", pedido: "resumir", enviaPara: [], ligada: true, ...(projeto && { projeto }), ...(agente && { agente }) });
  writeFileSync(join(raiz, "config/crons.json"), JSON.stringify([cron("vista", "obra", "zelador"), cron("fechada", "loja", "zelador"), cron("sumida", "nao-tem", "zelador"), cron("darevy", "loja")]));
  definirAcesso(raiz, "zelador", ["obra"]);
  const pedidos = [];
  const rodar = (agora) => rodarDevidos({ raiz, cadastrada: () => true, agora, perguntar: async (_p, pedido) => { pedidos.push(pedido); return "NADA A ENVIAR"; } });
  await rodar(T0); pedidos.length = 0;
  const r = await rodar(T1);
  assert.deepEqual(r.falhas.map(({ id, ...f }) => [id, f]).sort(), ["fechada", "sumida"].map((id) => [id, { erro: "projeto não encontrado", causa: "projeto não encontrado" }]));
  assert.equal(pedidos.filter((p) => p.includes("Projects/loja/")).length, 1, "só a da Revy");
  assert.equal(pedidos.length, 2);
  assert.ok(!readFileSync(join(raiz, "estado/crons.log"), "utf8").includes('"Loja"'));
});
