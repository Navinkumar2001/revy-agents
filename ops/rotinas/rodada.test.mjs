import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { arquivoCrons, arquivoCronsLog } from "../comum/caminhos.mjs";
import { CONSULTA_MS, MAX_NOVOS_POR_LEITURA } from "./constantes.mjs";
import { filaEmMemoria } from "./fila.mjs";
import { consultarFontes } from "./rodada.mjs";

const GATILHO = { tipo: "github", alvo: "prs", consulta: "is:open" };
const cron = (extra = {}) => ({ id: "r1", pessoa: "ana", nome: "Revisar PRs", pedido: "revisar", enviaPara: [], gatilho: GATILHO, ...extra });
const item = (n) => ({ id: `a/b#${n}`, titulo: `PR ${n}`, url: null, resumo: {} });

function montar(crons, { modulo = true } = {}) {
  const r = mkdtempSync(join(tmpdir(), "rodada-ev-"));
  execFileSync("git", ["init", "-q", r]);
  mkdirSync(dirname(arquivoCrons(r)), { recursive: true });
  writeFileSync(arquivoCrons(r), JSON.stringify(crons));
  if (modulo) writeFileSync(join(r, "config", "cliente.json"), JSON.stringify({ modulos: { rotinasEvento: true } }));
  return r;
}
const log = (r) => readFileSync(arquivoCronsLog(r), "utf8").trim().split("\n").map((l) => JSON.parse(l));
const ler = (lista) => { const f = async () => { f.n++; return typeof lista === "function" ? lista() : lista; }; f.n = 0; return f; };

test("primeira leitura marca como antes e não põe nada na fila", async () => {
  const raiz = montar([cron()]);
  const fila = filaEmMemoria();
  const chamadas = [];
  const r = await consultarFontes({ raiz, agora: 1000, fila, ler: ler([item(1), item(2)]), aoBase: (c, n) => chamadas.push([c.id, n]) });
  assert.deepEqual(chamadas, [["r1", 2]]);
  assert.equal(await fila.proximo(["r1"], 1000), null);
  assert.equal((await fila.fonte("r1")).baseFeita, true);
  assert.equal(r.novos, 0);
  assert.deepEqual(r.consultadas, ["r1"]);
});

test("consulta só depois de CONSULTA_MS", async () => {
  const raiz = montar([cron()]);
  const fila = filaEmMemoria(), l = ler([]);
  await consultarFontes({ raiz, agora: 0, fila, ler: l });
  await consultarFontes({ raiz, agora: CONSULTA_MS - 1, fila, ler: l });
  assert.equal(l.n, 1);
  await consultarFontes({ raiz, agora: CONSULTA_MS, fila, ler: l });
  assert.equal(l.n, 2);
});

test("item novo depois da base entra na fila; no máximo MAX_NOVOS_POR_LEITURA por consulta", async () => {
  const raiz = montar([cron()]);
  const fila = filaEmMemoria();
  await consultarFontes({ raiz, agora: 0, fila, ler: ler([item(0)]) });
  const todos = [item(0), ...Array.from({ length: 25 }, (_, i) => item(i + 1))];
  const r1 = await consultarFontes({ raiz, agora: CONSULTA_MS, fila, ler: ler(todos) });
  assert.equal(r1.novos, MAX_NOVOS_POR_LEITURA);
  const r2 = await consultarFontes({ raiz, agora: 2 * CONSULTA_MS, fila, ler: ler(todos) });
  assert.equal(r2.novos, 5);
  const ids = [];
  for (let p = await fila.proximo(["r1"], 9e9); p; p = await fila.proximo(["r1"], 9e9)) { ids.push(p.item); await fila.tomar("r1", p.item, 1); await fila.concluir("r1", p.item, { estado: "feito", agora: 2 }); }
  assert.equal(ids.length, 25);
  assert.ok(!ids.includes("a/b#0"));
});

test("falha de leitura não dispara e avisa o dono uma vez na terceira seguida", async () => {
  const raiz = montar([cron()]);
  const fila = filaEmMemoria(), enviados = [];
  const enviar = async (p, t) => enviados.push([p, t]);
  let falha = true;
  const l = ler(() => { if (falha) throw new Error("gh caiu\nfeio"); return []; });
  await consultarFontes({ raiz, agora: 0, fila, ler: ler([]) });
  for (let i = 1; i <= 4; i++) await consultarFontes({ raiz, agora: i * CONSULTA_MS, fila, ler: l, enviar });
  assert.equal(enviados.length, 1);
  assert.equal(enviados[0][0], "dono");
  assert.match(enviados[0][1], /A rotina "Revisar PRs" não consegue ler a fonte desde \d\d:\d\d: gh caiu feio\. Tento de novo a cada 5 min\./);
  const erros = log(raiz).filter((x) => x.erro === "leitura da fonte falhou");
  assert.equal(erros.length, 4);
  assert.deepEqual(await fila.fonte("r1").then((f) => [f.falhas, f.avisada]), [4, true]);
  falha = false;
  await consultarFontes({ raiz, agora: 5 * CONSULTA_MS, fila, ler: l, enviar });
  assert.deepEqual(await fila.fonte("r1").then((f) => [f.falhas, f.avisada]), [0, false]);
});

test("sem enviar a falha não derruba a consulta", async () => {
  const raiz = montar([cron()]);
  const fila = filaEmMemoria();
  const l = ler(() => { throw new Error("x"); });
  for (let i = 0; i < 4; i++) await consultarFontes({ raiz, agora: i * CONSULTA_MS, fila, ler: l });
  assert.equal((await fila.fonte("r1")).avisada, true);
  assert.equal(log(raiz).filter((x) => x.erro === "sem canal de entrega").length, 1);
});

test("rotina desligada, sem gatilho válido ou com módulo desligado não é consultada", async () => {
  const l = ler([]);
  let raiz = montar([cron({ ligada: false })]);
  await consultarFontes({ raiz, agora: 0, fila: filaEmMemoria(), ler: l });
  raiz = montar([cron({ gatilho: { tipo: "github", alvo: "prs", consulta: "-x" } }), cron({ id: "r2", gatilho: undefined, horario: "0 8 * * *" })]);
  await consultarFontes({ raiz, agora: 0, fila: filaEmMemoria(), ler: l });
  assert.deepEqual(log(raiz).map((x) => [x.id, x.erro]), [["r1", "gatilho inválido"]]);
  raiz = montar([cron()], { modulo: false });
  await consultarFontes({ raiz, agora: 0, fila: filaEmMemoria(), ler: l });
  assert.equal(l.n, 0);
});

test("religar rotina desligada refaz a base: o que chegou no meio não vira novo", async () => {
  const raiz = montar([cron()]);
  const fila = filaEmMemoria(), chamadas = [];
  await consultarFontes({ raiz, agora: 0, fila, ler: ler([item(1)]) });
  writeFileSync(arquivoCrons(raiz), JSON.stringify([cron({ ligada: false })]));
  await consultarFontes({ raiz, agora: CONSULTA_MS, fila, ler: ler([]) });
  assert.equal((await fila.fonte("r1")).baseFeita, false);
  writeFileSync(arquivoCrons(raiz), JSON.stringify([cron()]));
  const r = await consultarFontes({ raiz, agora: 2 * CONSULTA_MS, fila, ler: ler([item(1), item(2), item(3)]), aoBase: (c, n) => chamadas.push(n) });
  assert.equal(r.novos, 0);
  assert.deepEqual(chamadas, [2]);
  assert.equal(await fila.proximo(["r1"], 9e9), null);
});

test("leitura que trava estoura o teto, conta como falha e não segura as outras rotinas", async () => {
  const raiz = montar([cron(), cron({ id: "r2" })]);
  const fila = filaEmMemoria();
  const l = async (c) => (c.id === "r1" ? new Promise(() => {}) : []);
  const r = await consultarFontes({ raiz, agora: 0, fila, ler: l, leituraMs: 20 });
  assert.deepEqual(r.falhas.map((f) => f.id), ["r1"]);
  assert.equal((await fila.fonte("r1")).falhas, 1);
  assert.equal((await fila.fonte("r2")).baseFeita, true);
});

test("orçamento total da rodada: o que não coube fica para o próximo minuto", async () => {
  const raiz = montar([cron(), cron({ id: "r2" })]);
  const fila = filaEmMemoria();
  let t = 0;
  const relogio = () => t;
  const l = async () => { t += 100; return []; };
  const r = await consultarFontes({ raiz, agora: 0, fila, ler: l, orcamentoMs: 50, relogio });
  assert.deepEqual(r.consultadas, ["r1"]);
  assert.equal(await fila.fonte("r2"), null);
  const r2 = await consultarFontes({ raiz, agora: 60_000, fila, ler: l, orcamentoMs: 50, relogio });
  assert.deepEqual(r2.consultadas, ["r2"]);
});

test("gatilho inválido entra no log uma vez por consulta, não a cada minuto", async () => {
  const raiz = montar([cron({ gatilho: { tipo: "github", alvo: "prs", consulta: "-x" } })]);
  const fila = filaEmMemoria();
  for (const t of [0, 60_000, 120_000, CONSULTA_MS]) await consultarFontes({ raiz, agora: t, fila, ler: ler([]) });
  assert.equal(log(raiz).filter((x) => x.erro === "gatilho inválido").length, 2);
});

test("erro numa rotina não aborta as seguintes", async () => {
  const raiz = montar([cron(), cron({ id: "r2" })]);
  const base = filaEmMemoria();
  const fila = { ...base, async registrar(r, ...a) { if (r === "r1") throw new Error("banco"); return base.registrar(r, ...a); } };
  const r = await consultarFontes({ raiz, agora: 0, fila, ler: ler([item(1)]) });
  assert.deepEqual(r.falhas.map((f) => f.id), ["r1"]);
  assert.equal((await base.fonte("r2")).baseFeita, true);
});

test("avisada é gravada antes de enviar: erro no envio não repete o aviso", async () => {
  const raiz = montar([cron()]);
  const fila = filaEmMemoria();
  let vistaAntes = null;
  const enviar = async () => { vistaAntes = (await fila.fonte("r1")).avisada; };
  const l = ler(() => { throw new Error("x"); });
  for (let i = 0; i < 3; i++) await consultarFontes({ raiz, agora: i * CONSULTA_MS, fila, ler: l, enviar });
  assert.equal(vistaAntes, true);
});
