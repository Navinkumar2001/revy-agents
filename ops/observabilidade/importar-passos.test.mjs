// A carga única das respostas antigas, dos arquivos de passos para a tabela `turnos`: quem entra, por onde, e nada de texto.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { arquivoTurnosImportados } from "../comum/caminhos.mjs";
import { bancoDeTeste, semBanco } from "../testes/banco-teste.mjs";
import { importarPassos, lerRespostas } from "./importar-passos.mjs";
import { turnosEmMemoria, turnosNoBanco } from "./turnos.mjs";

const AGENTE = "zq-inventado-7", AGORA = Date.parse("2026-12-25T12:00:00Z"), DIA = 86_400_000;
const id = (n) => `0f8fad5b-d9cb-469f-a165-${String(n).padStart(12, "0")}`;
const CHAT = id(1), CARD = id(2), ROTINA = id(3), SUMIU = id(4), VELHA = id(5);
const SEGREDOS = ["SENHA_DO_BANCO", "/home/ana/financas.xlsx", "rm -rf", "minha mensagem secreta"], TUDO = SEGREDOS.join(" ");
const gateway = (t, { ok = true, run = `r-${t}`, meio = [] } = {}) => [
  { t, tipo: "inicio", run }, { t: t + 10, tipo: "modelo", fase: "inicio", id: "modelo-1" }, { t: t + 20, tipo: "pensamento", texto: TUDO },
  { t: t + 300, tipo: "passo", fase: "inicio", id: "a", tool: "exec", rotulo: "Rodando um comando", detalhe: TUDO },
  { t: t + 400, tipo: "passo", fase: "fim", id: "a", tool: "exec", rotulo: "Rodando um comando", ms: 90, ok: false, saida: TUDO }, ...meio,
  { t: t + 900, tipo: "resumo", ms: 900, chamadas: 2, ferramentas: 1, erros: 1, entrada: 100, saida: 20, cacheLido: 3000, cacheEscrito: 0 }, { t: t + 1000, tipo: "fim", ok },
];
const claude = (t, etapa = null) => [{ t, tipo: "inicio" }, ...(etapa ? [{ t: t + 1, tipo: "etapa", etapa }] : []), { t: t + 50, tipo: "texto", texto: TUDO }, { t: t + 500, tipo: "fim" }];
const texto = (eventos) => eventos.map((e) => (typeof e === "string" ? e : JSON.stringify(e))).join("\n") + "\n";

function montar(t) {
  const raiz = mkdtempSync(join(tmpdir(), "importar-")), estado = join(raiz, "perfil");
  t.after(() => rmSync(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  for (const p of ["config", "estado", "perfil/passos", "perfil/agents/ana/agent"]) mkdirSync(join(raiz, p), { recursive: true });
  writeFileSync(join(raiz, "config", "pessoas.json"), JSON.stringify({ ana: { nome: "Ana", dono: true } }));
  const passos = (nome, eventos) => writeFileSync(join(estado, "passos", `${nome}.jsonl`), texto(eventos));
  const T = AGORA - 5 * DIA;
  passos(CHAT, ["{torta", ...gateway(T), ...claude(T + 10_000), ...gateway(T + 20_000, { ok: false }), { t: T + 30_000, tipo: "inicio", run: "morreu" }]);
  passos(CARD, claude(T, "dev"));
  passos(ROTINA, [...gateway(T), ...gateway(T + 5000)]);
  passos(SUMIU, gateway(T));
  passos(VELHA, gateway(AGORA - 500 * DIA));
  passos("s-tel", gateway(T)); passos("s-ref", gateway(T)); passos("s-desconhecida", gateway(T));
  writeFileSync(join(raiz, "estado", "crons.log"), `torta\n${JSON.stringify({ quando: new Date(T).toISOString(), id: "resumo-da-manha", pessoa: "ana", conversa: ROTINA })}\n`);
  const db = new DatabaseSync(join(estado, "agents", "ana", "agent", "openclaw-agent.sqlite"));
  db.exec("create table session_windows (session_id text, session_key text, channel text)");
  const inserir = db.prepare("insert into session_windows values (?, ?, ?)");
  inserir.run("s-tel", "agent:ana:telegram:direct:123", "telegram"); inserir.run(SUMIU, `agent:ana:explicit:${SUMIU}`, null); inserir.run("s-ref", "agent:ana:subagent:x", null);
  db.close();
  const consultar = async (sql) => ({ rows: /esteira_cards/.test(sql) ? [{ numero: "12", conversa: CARD, pessoa: "ana", agente: "dev-novo" }] : [{ id: CHAT, pessoa: "ana", agente: AGENTE }, { id: ROTINA, pessoa: "ana", agente: null }, { id: VELHA, pessoa: "ana", agente: null }] });
  return { raiz, estado, consultar, T };
}

test("entra quem tem dono certo, com agente inventado, card, rotina e Telegram; conversa apagada, sessão desconhecida e a de 500 dias não", async (t) => {
  const { raiz, estado, consultar, T } = montar(t), turnos = turnosEmMemoria({ agora: () => AGORA });
  const n = await importarPassos({ raiz, estado, consultar, turnos, agora: () => AGORA, pausaMs: 0 });
  const linhas = turnos.linhas.map((l) => [l.sessao, l.quando.getTime() - T, l.agente, l.canal, l.motor, l.rotina, l.card, l.etapa, l.resultado]);
  assert.deepEqual(linhas.sort((a, b) => String(a).localeCompare(String(b))), [
    [CHAT, 0, AGENTE, "painel", "openclaw", null, null, null, "ok"], [CHAT, 10_000, AGENTE, "painel", "claude-code", null, null, null, "ok"], [CHAT, 20_000, AGENTE, "painel", "openclaw", null, null, null, "falhou"],
    [CARD, 0, "dev-novo", "fabrica", "claude-code", null, 12, "dev", "ok"],
    [ROTINA, 0, "revy", "rotina", "openclaw", "resumo-da-manha", null, null, "ok"], [ROTINA, 5000, "revy", "painel", "openclaw", null, null, null, "ok"],
    ["s-ref", 0, "revy", "agente", "openclaw", null, null, null, "ok"], ["s-tel", 0, "revy", "telegram", "openclaw", null, null, null, "ok"],
  ].sort((a, b) => String(a).localeCompare(String(b))));
  assert.equal(n, 8);
  const l = turnos.linhas.find((x) => x.sessao === CHAT && x.resultado === "ok");
  assert.deepEqual([l.duracao_ms, l.primeira_ms, l.entrada, l.saida, l.cache_lido, l.modelo, l.custo, l.conversa], [1000, 300, 100, 20, 3000, null, null, CHAT]);
  assert.deepEqual(l.ferramentas, [{ nome: "Rodando um comando", n: 1, erros: 1, ms: 90 }]);
  const falha = turnos.linhas.find((x) => x.resultado === "falhou");
  assert.deepEqual([falha.motivo, falha.erro], ["outro", null]);
  for (const s of SEGREDOS) assert.ok(!JSON.stringify(turnos.linhas).includes(s), s);
});

test("uma vez só: com a marca não roda de novo; sem banco não marca; interrompida, continua com o mesmo corte", async (t) => {
  const { raiz, estado, consultar, T } = montar(t), turnos = turnosEmMemoria({ agora: () => AGORA });
  const base = { raiz, estado, consultar, agora: () => AGORA, pausaMs: 0 };
  assert.equal(await importarPassos({ ...base, turnos: null }), null);
  assert.ok(!existsSync(arquivoTurnosImportados(raiz)));
  // O banco cai no meio.
  let n = 0;
  await assert.rejects(importarPassos({ ...base, turnos: { ...turnos, registrar: async (x) => { if (++n > 3) throw Object.assign(new Error("fora"), { status: 503 }); return turnos.registrar(x); } } }));
  assert.equal(turnos.linhas.length, 3);
  assert.equal(JSON.parse(readFileSync(arquivoTurnosImportados(raiz), "utf8")).feito, false);
  assert.equal(await importarPassos({ ...base, turnos }), 5, "só o que faltava");
  assert.equal(turnos.linhas.length, 8);
  turnos.linhas.length = 0;
  assert.equal(await importarPassos({ ...base, turnos }), null);
  assert.equal(turnos.linhas.length, 0);
  assert.ok(T);
});

test("com linhas gravadas ao vivo, só entra o que é mais velho que a primeira delas", async (t) => {
  const { raiz, estado, consultar, T } = montar(t), turnos = turnosEmMemoria({ agora: () => AGORA });
  await turnos.registrar({ quando: T + 7000, pessoa: "ana", agente: "revy", canal: "painel", motor: "openclaw", sessao: "viva", resultado: "ok" });
  await importarPassos({ raiz, estado, consultar, turnos, agora: () => AGORA, pausaMs: 0 });
  assert.ok(turnos.linhas.every((l) => l.sessao === "viva" || l.quando.getTime() < T + 7000));
  assert.equal(turnos.linhas.length, 7);
});

test("lerRespostas: reinício do painel, nova tentativa do mesmo run e a rodada que segue sozinha", async (t) => {
  const pasta = mkdtempSync(join(tmpdir(), "importar-ler-")), arquivo = join(pasta, "a.jsonl");
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  writeFileSync(arquivo, texto([
    { t: 1, tipo: "inicio" }, { t: 5, tipo: "retomada", modo: "retomou" }, { t: 6, tipo: "inicio" }, { t: 8, tipo: "texto", texto: "a\u2028b\u2029c" }, { t: 9, tipo: "fim" },
    { t: 20, tipo: "inicio", run: "x" }, { t: 21, tipo: "fim", ok: false }, { t: 25, tipo: "inicio", run: "x" }, { t: 30, tipo: "fim", ok: true },
    { t: 31, tipo: "mais" }, { t: 32, tipo: "inicio", run: "y" }, { t: 40, tipo: "fim", ok: true },
  ]).slice(0, -1) + '\n{"t": 41, "tipo": "ini');
  const r = await lerRespostas(arquivo);
  assert.equal(r[0].coletor.primeira(), 7, "o texto com U+2028 dentro é uma linha só");
  assert.deepEqual(r.map((x) => [x.quando, x.fim, x.ok, x.motor, x.sistema]), [[1, 9, true, "claude-code", false], [20, 30, true, "openclaw", false], [32, 40, true, "openclaw", true]]);
});

test("no banco de verdade: as consultas valem e a carga entra uma vez", { skip: semBanco }, async (t) => {
  const { raiz, estado } = montar(t), banco = await bancoDeTeste(t, { migrado: true });
  await banco.consultar("insert into conversas (id, pessoa, agente) values ($1, 'ana', $2)", [CHAT, AGENTE]);
  const turnos = turnosNoBanco(async () => banco), consultar = (...a) => banco.consultar(...a);
  assert.equal(await importarPassos({ raiz, estado, consultar, turnos, agora: () => AGORA, pausaMs: 0 }), 5);
  rmSync(arquivoTurnosImportados(raiz));
  assert.equal(await importarPassos({ raiz, estado, consultar, turnos, agora: () => AGORA, pausaMs: 0 }), 0);
  assert.equal((await banco.consultar("select count(*)::int as n from turnos")).rows[0].n, 5);
});
