// A linha por resposta (tabela turnos, migração 043): o que entra, o que nunca entra, o motivo da falha e a retenção.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { bancoDeTeste, semBanco } from "../testes/banco-teste.mjs";
import { PULOU_PARA_O_MEIO } from "../../site/publico/passos.mjs";
import { limparRegistros } from "../operacao/timer.mjs";
import { DIAS_RETENCAO, FRASES, MOTIVOS, criarColetor, motivoDaFalha, registrarTurno, rotuloFechado, turnosDe, turnosEmMemoria, turnosNoBanco, usarTurnos } from "./turnos.mjs";

const UUID = "0f8fad5b-d9cb-469f-a165-70867728950e";
const T0 = Date.UTC(2026, 10, 3, 12, 0, 0);
const base = { quando: T0, pessoa: "ana", agente: "zq-inventado-7", canal: "painel", motor: "openclaw", modelo: "provedor-x/modelo-y", sessao: UUID, conversa: UUID, duracaoMs: 1200, resultado: "ok" };
const uma = async (entrada) => { const m = turnosEmMemoria(); await m.registrar({ ...base, ...entrada }); return m.linhas[0]; };

test("a linha: colunas, nomes e números; o que não tem forma sai nulo", async () => {
  const l = await uma({ primeiraMs: 300.4, entrada: 10, saida: 2, cacheLido: 5, cacheEscrito: 0, custo: 0.0123, ferramentas: [{ nome: "Lendo arquivos", n: 2, erros: 1, ms: 40.6 }] });
  assert.deepEqual(l, {
    quando: new Date(T0), pessoa: "ana", agente: "zq-inventado-7", canal: "painel", motor: "openclaw", modelo: "provedor-x/modelo-y", sessao: UUID, conversa: UUID, rotina: null, card: null, etapa: null,
    duracao_ms: 1200, primeira_ms: 300, entrada: 10, saida: 2, cache_lido: 5, cache_escrito: 0, custo: 0.0123, ferramentas: [{ nome: "Lendo arquivos", n: 2, erros: 1, ms: 41 }], resultado: "ok", motivo: null, erro: null,
  });
  const torta = await uma({ modelo: "um modelo com frase e C:\\segredo", conversa: "nao-e-uuid", rotina: "rm -rf / ; echo", card: "x", etapa: "dev && rm", duracaoMs: -5, primeiraMs: NaN, entrada: -1, custo: -1, ferramentas: "x" });
  for (const c of ["modelo", "conversa", "rotina", "card", "etapa", "duracao_ms", "primeira_ms", "entrada", "custo"]) assert.equal(torta[c], null, c);
  assert.deepEqual(torta.ferramentas, []);
});

test("`sessao` é o nome do arquivo de passos, também quando a sessão tem dois-pontos", async () => {
  assert.equal((await uma({ sessao: "agent:ana:telegram:direct:123" })).sessao, "agent_ana_telegram_direct_123");
});

test("canal, motor, resultado e pessoa errados não entram; a mesma resposta entra uma vez", async () => {
  const m = turnosEmMemoria();
  for (const ruim of [{ canal: "email" }, { motor: "outro" }, { resultado: "mais ou menos" }, { pessoa: "" }, { agente: "Nome Com Espaço" }, { sessao: "" }, { quando: "ontem" }]) await assert.rejects(m.registrar({ ...base, ...ruim }), undefined, JSON.stringify(ruim));
  assert.equal(await m.registrar(base), true);
  assert.equal(await m.registrar({ ...base, resultado: "falhou" }), false, "sessão e hora iguais: vale a primeira");
  assert.equal(m.linhas.length, 1);
});

test("motivo e erro só existem na falha; a frase sai limpa, com até 200 letras e sem segredo", async () => {
  const ok = await uma({ motivo: "tempo", erro: "não devia estar aqui" });
  assert.deepEqual([ok.motivo, ok.erro], [null, null]);
  const parado = await uma({ resultado: "parado", motivo: "tempo", erro: "x" });
  assert.deepEqual([parado.motivo, parado.erro], [null, null]);
  const falhou = await uma({ resultado: "falhou", motivo: "invento", erro: `linha 1\nlinha 2 ${"a".repeat(400)}` });
  assert.equal(falhou.motivo, "outro");
  assert.equal(falhou.erro.length, 200);
  assert.ok(!falhou.erro.includes("\n"));
  assert.equal((await uma({ resultado: "falhou", motivo: "outro" })).erro, null);
  const segredo = `sk-ant-api03-${"A1b2C3d4".repeat(8)}`;
  assert.ok(!(await uma({ resultado: "falhou", motivo: "login", erro: `a chave ${segredo} não vale` })).erro.includes("sk-ant"));
});

test("ferramenta: só rótulo da lista fechada; o que leva comando vira Trabalhando e soma lá", async () => {
  const l = await uma({ ferramentas: [{ nome: "rm -rf /casa", n: 1, erros: 0, ms: 5 }, { nome: "Trabalhando", n: 2, erros: 1, ms: 5 }, { nome: "Procurando nos arquivos", n: 1, erros: 0, ms: 1 }, { nome: "Lendo arquivos", n: 0, erros: 0, ms: 0 }] });
  assert.deepEqual(l.ferramentas, [{ nome: "Trabalhando", n: 3, erros: 1, ms: 10 }, { nome: "Procurando nos arquivos", n: 1, erros: 0, ms: 1 }]);
});

test("rotuloFechado: o da lista, a delegação sem o nome do agente, o nome da tool dos passos antigos, e nada além disso", () => {
  assert.equal(rotuloFechado("Lendo arquivos"), "Lendo arquivos");
  assert.equal(rotuloFechado("Seguindo um procedimento"), "Seguindo um procedimento");
  assert.equal(rotuloFechado("Perguntei ao Zé dos Testes"), "Perguntando a um agente");
  assert.equal(rotuloFechado("Não consegui perguntar ao zq"), "Perguntando a um agente");
  assert.equal(rotuloFechado("Rodando: cat /etc/passwd", "Bash"), "Rodando um comando");
  assert.equal(rotuloFechado("Rodando: cat /etc/passwd", "exec"), "Rodando um comando");
  assert.equal(rotuloFechado("cat /etc/passwd", "coisa_nova"), "Trabalhando");
  assert.equal(rotuloFechado(undefined, undefined), "Trabalhando");
});

test("motivoDaFalha: o texto cru de cada motor vira uma das sete palavras", () => {
  const casos = {
    limite: ["429 Too Many Requests", "You've hit your weekly limit · resets Monday", "HTTP 402: Insufficient Balance", "rate_limit_error", "O Claude bateu o limite semanal da assinatura."],
    login: ["API Error: 401 invalid x-api-key", "Please run /login · API Error: 403", "OAuth token has expired", "O login do Claude expirou."],
    modelo: ["410 Model deepseek-antigo has been deprecated", "API Error: 529 overloaded_error", "HTTP 503 Service Unavailable", "context_length_exceeded", "LLM request failed.", "There's an issue with the selected model (claude-x)."],
    tempo: ["Request timed out before a response was generated", "LLM idle timeout (120s): no response from model", "passou do tempo: a rotina não terminou em 30 min"],
    conexao: ["connect ECONNREFUSED 127.0.0.1:18789", "connect ETIMEDOUT 10.0.0.1:443", "fetch failed", "socket hang up", "getaddrinfo ENOTFOUND api.exemplo.com", "gateway closed (1006)"],
    teto: ["Seu limite de uso de hoje acabou. Amanhã eu volto a responder.", "Cheguei ao meu limite de gasto de hoje. Libere mais em Ajustes, Agentes, ou fale comigo amanhã."],
    outro: ["", null, "x is not a function", "algo 4291 estranho"],
  };
  assert.deepEqual(Object.keys(casos).sort(), [...MOTIVOS].sort());
  for (const [motivo, textos] of Object.entries(casos)) for (const x of textos) assert.equal(motivoDaFalha(x), motivo, String(x));
  for (const m of MOTIVOS) assert.ok(FRASES[m] && FRASES[m].length <= 200, m);
});

test("coletor: ferramentas por rótulo, sem o envelope, sem a que espera o sim e sem a que pulou para o meio", () => {
  const c = criarColetor({ inicio: 1000 });
  const fim = (id, rotulo, mais = {}) => c.evento({ tipo: "passo", fase: "fim", id, rotulo, ms: 10, ok: true, ...mais }, 2000);
  c.evento({ tipo: "parcial", texto: "", pensamento: "hmm" }, 1100);
  c.evento({ tipo: "passo", fase: "inicio", id: "a", tool: "read", rotulo: "Lendo arquivos" }, 1400);
  fim("a", "Lendo arquivos"); fim("a", "Lendo arquivos"); // o mesmo fim duas vezes conta uma
  fim("b", "Lendo arquivos", { ok: false });
  fim("c", "Mandando o e-mail", { ok: false, sim: "pedido-1" });
  fim("d", "Trabalhando", { tool: "tool_call", ok: false });
  fim("e", "Rodando um comando", { ok: false, saida: PULOU_PARA_O_MEIO });
  c.barrou("f"); fim("f", "Mexendo na agenda", { ok: false });
  fim("g", "Perguntei ao Financeiro da Ana", { ms: null });
  assert.deepEqual(c.ferramentas(), [{ nome: "Lendo arquivos", n: 2, erros: 1, ms: 20 }, { nome: "Mandando o e-mail", n: 1, erros: 0, ms: 10 }, { nome: "Mexendo na agenda", n: 1, erros: 0, ms: 10 }, { nome: "Perguntando a um agente", n: 1, erros: 0, ms: 0 }]);
  assert.equal(c.primeira(), 400, "o pensamento não é o primeiro sinal; o passo é");
});

test("coletor: tokens do resumo; sem ele, das chamadas, uma vez cada", () => {
  const c = criarColetor({ inicio: 0 });
  c.evento({ tipo: "modelo", fase: "fim", id: "modelo-1", desde: 1, ms: 1, entrada: 5, cacheLido: 100 }, 1);
  c.evento({ tipo: "modelo", fase: "fim", id: "modelo-1", desde: 1, ms: 2, entrada: 5, cacheLido: 100 }, 2);
  assert.deepEqual(c.tokens(), { entrada: 5, saida: 0, cacheLido: 100, cacheEscrito: 0 });
  c.evento({ tipo: "resumo", ms: 2, chamadas: 1, ferramentas: 0, erros: 0, entrada: 6, saida: 7, cacheLido: 100, cacheEscrito: 0 }, 3);
  c.evento({ tipo: "modelo", fase: "fim", id: "modelo-1", desde: 9, ms: 2, entrada: 1 }, 9);
  assert.deepEqual(c.tokens(), { entrada: 7, saida: 7, cacheLido: 100, cacheEscrito: 0 });
  assert.equal(criarColetor({ inicio: 0 }).tokens(), null, "nada medido é nulo, não zero");
  assert.equal(criarColetor({ inicio: 0 }).primeira(), null);
});

test("registrarTurno nunca lança: sem banco não faz nada, com erro devolve false", async (t) => {
  const raiz = mkdtempSync(join(tmpdir(), "turnos-"));
  t.after(() => rmSync(raiz, { recursive: true, force: true }));
  assert.equal(turnosDe(raiz), null);
  assert.equal(await registrarTurno(raiz, base), false);
  usarTurnos(raiz, { registrar: async () => { throw new Error("banco fora"); } });
  assert.equal(await registrarTurno(raiz, base), false);
  const m = turnosEmMemoria();
  usarTurnos(raiz, m);
  assert.equal(await registrarTurno(raiz, base), true);
  assert.equal(await registrarTurno(raiz, { ...base, canal: "x" }), false);
  assert.equal(await registrarTurno(raiz, undefined), false);
  assert.equal(m.linhas.length, 1);
});

test("memória: limparAntigos tira o que passou da retenção", async () => {
  const m = turnosEmMemoria({ agora: () => T0 });
  await m.registrar({ ...base, quando: T0 - (DIAS_RETENCAO + 1) * 86_400_000 });
  await m.registrar({ ...base, quando: T0 - (DIAS_RETENCAO - 1) * 86_400_000 });
  assert.equal(await m.limparAntigos(), 1);
  assert.equal(m.linhas.length, 1);
  assert.equal(await m.maisVelho(), T0 - (DIAS_RETENCAO - 1) * 86_400_000);
});

test("no banco: grava igual à memória, não repete, e a retenção apaga só o velho", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const noBanco = turnosNoBanco(async () => banco), m = turnosEmMemoria();
  assert.equal(await noBanco.maisVelho(), null);
  const agora = Date.now();
  const linhas = [
    { ...base, quando: agora - 60_000, entrada: 12_345_678_901, custo: 0.001234, ferramentas: [{ nome: "Lendo arquivos", n: 1, erros: 0, ms: 3 }] },
    { ...base, quando: agora - 50_000, canal: "fabrica", motor: "claude-code", card: 12, etapa: "dev", resultado: "falhou", motivo: "limite", erro: "O Claude bateu o limite." },
    { ...base, quando: agora - 40_000, canal: "rotina", rotina: "r-1", conversa: null, resultado: "parado" },
    { ...base, quando: agora - (DIAS_RETENCAO + 2) * 86_400_000, sessao: "velha" },
  ];
  for (const l of linhas) { assert.equal(await noBanco.registrar(l), true); await m.registrar(l); }
  assert.equal(await noBanco.registrar(linhas[0]), false);
  const { rows } = await banco.consultar("select * from turnos order by id");
  const numero = (v) => (v === null ? null : Number(v));
  const iguais = rows.map(({ id, ...r }) => ({ ...r, ...Object.fromEntries(["card", "entrada", "saida", "cache_lido", "cache_escrito", "custo"].map((c) => [c, numero(r[c])])) }));
  assert.deepEqual(iguais, m.linhas);
  assert.equal(await noBanco.maisVelho(), linhas[3].quando);
  assert.equal(await noBanco.limparAntigos(), 1);
  assert.equal(Number((await banco.consultar("select count(*) as n from turnos")).rows[0].n), 3);
});

test("a limpeza do timer apaga os dois registros, cada um na sua idade, e a falha de um não segura o outro", async () => {
  const apagou = [];
  const banco = (quebra) => async () => ({ consultar: async (sql, [dias]) => { const tabela = /from (\w+)/.exec(sql)[1]; if (tabela === quebra) throw new Error("fora"); apagou.push([tabela, dias]); return { rowCount: 1 }; } });
  await limparRegistros(banco());
  assert.deepEqual(apagou.splice(0).sort(), [["registro_uso", 90], ["turnos", 400]]);
  await assert.rejects(limparRegistros(banco("registro_uso")), /fora/);
  assert.deepEqual(apagou, [["turnos", 400]]);
});

// O gateway carrega o registro de uma cópia de ops/ sem os .sql. O processo filho faz o mesmo caminho: a cópia, BRAIN_MOTOR e uma resposta.
test("o registro grava de uma cópia do código, como no gateway, e a falha vai ao log uma vez", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t), motor = join(import.meta.dirname, "..", "..");
  const copia = mkdtempSync(join(motor, ".copia-turnos-")); t.after(() => rmSync(copia, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  for (const parte of ["ops", "site"]) cpSync(join(motor, parte), join(copia, parte), { recursive: true, filter: (de) => statSync(de).isDirectory() || (/\.(mjs|json)$/.test(de) && !/\.test\.mjs$/.test(de)) });
  rmSync(join(copia, "ops", "comum", "banco"), { recursive: true }); // na cópia do OpenClaw esta pasta nem existe
  const programa = `
    const { criarTurnosDoGateway } = await import(${JSON.stringify(pathToFileURL(join(copia, "ops", "observabilidade", "turnos-do-gateway.mjs")).href)});
    const { registrarTurno } = await import(${JSON.stringify(pathToFileURL(join(copia, "ops", "observabilidade", "turnos.mjs")).href)});
    let gravou = null; const raiz = ${JSON.stringify(copia)}, ctx = { sessionId: "s1", sessionKey: "agent:revy:explicit:s1", agentId: "revy" };
    const g = criarTurnosDoGateway({ raiz, registrar: (x) => (gravou = Promise.all([registrarTurno(raiz, x), registrarTurno(raiz, { ...x, sessao: "s2" })])) });
    g.abrir("s1", ctx, { provider: "p", model: "m", prompt: "oi" }); g.acabou("s1", ctx, { success: true, messages: [] }); g.fechar("s1");
    while (!gravou) await new Promise((r) => setTimeout(r, 5));
    console.log(JSON.stringify(await gravou)); process.exit(0);`;
  const rodar = (mais) => spawnSync(process.execPath, ["--input-type=module", "-e", programa], { encoding: "utf8", timeout: 30_000, env: { ...process.env, NODE_TEST_CONTEXT: "", BRAIN_TESTE_ISOLADO: "", BRAIN_DB_URL: process.env.BRAIN_DB_URL_TESTE, BRAIN_DB_ESQUEMA: banco.esquema, BRAIN_MOTOR: "", ...mais } });
  const certo = rodar({ BRAIN_MOTOR: motor });
  assert.deepEqual([certo.stdout.trim(), certo.stderr.trim()], ["[true,true]", ""]);
  assert.equal((await banco.consultar("select count(*)::int as n from turnos")).rows[0].n, 2);
  const semMotor = rodar({});
  assert.equal(semMotor.stdout.trim(), "[false,false]");
  assert.equal(semMotor.stderr.match(/Monitor: a resposta não foi registrada/g)?.length, 1, semMotor.stderr);
});
