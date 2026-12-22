import { test } from "node:test";
import assert from "node:assert/strict";
import { linkSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cidadeDoFuso, deslocamento, diaLocal, fuso, fusoDe, fusoValido, gravarFuso, horaRepetida, instanteLocal, noFuso, semFusoEscolhido } from "./fuso.mjs";
import { casa, devidos, execucoesDoDia } from "../aprovacao/crons.mjs";
import { deslocamento as daTela } from "../../site/publico/fuso.mjs";

function casaEm(t, cliente) {
  const raiz = mkdtempSync(join(tmpdir(), "fuso-")), antes = process.env.BRAIN_RAIZ;
  mkdirSync(join(raiz, "config"));
  if (cliente) writeFileSync(join(raiz, "config", "cliente.json"), JSON.stringify(cliente));
  process.env.BRAIN_RAIZ = raiz;
  t.after(() => { if (antes === undefined) delete process.env.BRAIN_RAIZ; else process.env.BRAIN_RAIZ = antes; });
  return raiz;
}
const iso = (ms) => new Date(ms).toISOString();

test("sem o campo, com valor ruim ou ainda por escolher, vale São Paulo", (t) => {
  assert.equal(fusoDe(casaEm(t)), "America/Sao_Paulo");
  assert.equal(fusoDe(casaEm(t, { fuso: "Marte/Base" })), "America/Sao_Paulo");
  const nova = casaEm(t, { fuso: null });
  assert.equal(fuso(), "America/Sao_Paulo"); assert.equal(semFusoEscolhido(nova), true);
  assert.equal(semFusoEscolhido(casaEm(t, {})), false);
  for (const v of ["", 3, null, "../x", "a\nb", "<b>"]) assert.equal(fusoValido(v), false, String(v));
});

test("trocar o fuso vale na hora, guarda o resto do arquivo e o formatador de módulo acompanha", (t) => {
  const raiz = casaEm(t, { nome: "Casa" }), hora = noFuso("en-GB", { hour: "2-digit", minute: "2-digit" }), meioDia = Date.parse("2026-12-22T12:00:00Z");
  assert.equal(hora.format(meioDia), "09:00");
  gravarFuso(raiz, "Asia/Tokyo");
  assert.equal(hora.format(meioDia), "21:00");
  assert.equal(diaLocal(Date.parse("2026-12-22T16:00:00Z")), "2026-12-23");
  assert.equal(cidadeDoFuso(), "Tokyo");
  assert.deepEqual(JSON.parse(readFileSync(join(raiz, "config", "cliente.json"), "utf8")), { nome: "Casa", fuso: "Asia/Tokyo" });
  assert.throws(() => gravarFuso(raiz, "nada"), { status: 400 });
});

test("instanteLocal: verão, inverno e a hora que o relógio pula", (t) => {
  casaEm(t, { fuso: "America/New_York" });
  assert.equal(iso(instanteLocal("2026-01-15", "08:00")), "2026-01-15T13:00:00.000Z");
  assert.equal(iso(instanteLocal("2026-07-15", "08:00")), "2026-07-15T12:00:00.000Z");
  assert.equal(iso(instanteLocal("2026-03-08", "00:00")), "2026-03-08T05:00:00.000Z");
  assert.equal(iso(instanteLocal("2026-03-08", "02:30")), "2026-03-08T07:30:00.000Z"); // 3h30 no relógio novo
  assert.equal(iso(instanteLocal("2026-03-08", "08:00")), "2026-03-08T12:00:00.000Z");
});

test("a rotina das 8h roda às 8h da casa, no verão e no inverno, e uma vez só quando a hora se repete", (t) => {
  casaEm(t, { fuso: "America/New_York" });
  assert.deepEqual(execucoesDoDia("0 8 * * *", Date.parse("2026-01-15T15:00:00Z")), ["2026-01-15T13:00:00.000Z"]);
  assert.deepEqual(execucoesDoDia("0 8 * * *", Date.parse("2026-07-15T15:00:00Z")), ["2026-07-15T12:00:00.000Z"]);
  assert.equal(casa("0 8 * * *", new Date("2026-07-15T12:00:00Z")), true);
  // 1 nov 2026: 1h30 passa duas vezes em Nova York (05:30Z e 06:30Z).
  assert.deepEqual(execucoesDoDia("30 1 * * *", Date.parse("2026-11-01T15:00:00Z")), ["2026-11-01T05:30:00.000Z"]);
  const crons = [{ horario: "30 1 * * *" }], em = (h) => Date.parse(`2026-11-01T${h}:00Z`);
  assert.equal(devidos(crons, em("05:29"), em("05:30")).length, 1);
  assert.equal(devidos(crons, em("06:29"), em("06:30")).length, 0);
  assert.equal(horaRepetida(em("06:30")), true);
  // O dia de 25 horas e o de 23 saem inteiros.
  assert.equal(execucoesDoDia("0 * * * *", em("15:00")).length, 24);
  assert.equal(execucoesDoDia("0 * * * *", Date.parse("2026-03-08T15:00:00Z")).length, 23);
  assert.equal(execucoesDoDia("0 23 * * *", em("15:00"))[0], "2026-11-02T04:00:00.000Z");
});

test("a conta da tela é a mesma do servidor, com fuso de meia hora também", (t) => {
  for (const f of ["America/Sao_Paulo", "America/New_York", "Asia/Kolkata", "Australia/Lord_Howe", "UTC"]) {
    casaEm(t, { fuso: f });
    for (const ms of [Date.parse("2026-01-15T00:10:00Z"), Date.parse("2026-07-15T23:50:00Z")]) assert.equal(daTela(ms, f), deslocamento(ms), f);
  }
});

// Quem lê o cliente.json durante a gravação lia meio arquivo e caía no padrão, com módulos e agentes desligados.
// O segundo nome do arquivo segura o conteúdo antigo: só muda se a gravação for por cima, no lugar de trocar o arquivo.
test("gravar o fuso troca o cliente.json inteiro, nunca escreve por cima dele", (t) => {
  const raiz = casaEm(t, { nome: "Casa" }), arq = join(raiz, "config", "cliente.json"), antes = readFileSync(arq, "utf8");
  linkSync(arq, join(raiz, "antes.json"));
  gravarFuso(raiz, "Europe/Lisbon");
  assert.deepEqual(JSON.parse(readFileSync(arq, "utf8")), { nome: "Casa", fuso: "Europe/Lisbon" });
  assert.equal(readFileSync(join(raiz, "antes.json"), "utf8"), antes);
});

test("rotina na hora que o horário de verão pula roda uma vez, no primeiro minuto que existe depois dela", (t) => {
  const casos = [
    ["America/New_York", "30 2 * * *", "2027-03-14", "2027-03-14T07:00:00.000Z"], // 02:00 vira 03:00
    ["America/Santiago", "0 0 * * *", "2026-09-06", "2026-09-06T04:00:00.000Z"], // o dia começa à 01:00
    ["Europe/Lisbon", "30 1 * * *", "2027-03-28", "2027-03-28T01:00:00.000Z"],
    ["Australia/Lord_Howe", "15 2 * * *", "2026-10-04", "2026-10-03T15:30:00.000Z"], // pula meia hora
  ];
  for (const [zona, horario, dia, instante] of casos) {
    casaEm(t, { fuso: zona });
    const meioDia = instanteLocal(dia, "12:00");
    assert.deepEqual(execucoesDoDia(horario, meioDia), [instante], zona);
    const cron = { id: "c", horario }, t0 = Date.parse(instante);
    assert.equal(casa(horario, new Date(t0)), true, zona);
    assert.equal(devidos([cron], t0 - 60_000, t0).length, 1, zona);
    assert.equal(devidos([cron], t0, t0 + 3_600_000).length, 0, zona);
    // No dia seguinte, na hora de sempre.
    assert.equal(execucoesDoDia(horario, meioDia + 86_400_000).length, 1, zona);
  }
  // Quem não caiu na hora pulada não ganha execução; quem roda dos dois lados não repete.
  casaEm(t, { fuso: "America/New_York" });
  const virada = instanteLocal("2027-03-14", "12:00");
  assert.deepEqual(execucoesDoDia("0 4 * * *", virada), ["2027-03-14T08:00:00.000Z"]);
  assert.equal(execucoesDoDia("0 * * * *", virada).length, 23);
  assert.deepEqual(execucoesDoDia("30 2 * * 1", virada), []); // domingo não é segunda
});
