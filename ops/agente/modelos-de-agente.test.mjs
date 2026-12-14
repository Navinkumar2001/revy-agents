import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, copyFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { lerModelos, modeloPorId, cronDoModelo } from "./modelos-de-agente.mjs";
import { validarAgente, CONTAS_ESPECIAIS } from "./agentes.mjs";
import { ehEscritaComposio, ehLeituraComposio } from "../aprovacao/aprovacao.mjs";
import { CATALOGO } from "../conexoes/composio.mjs";
import { nomeDoTipo } from "../../site/publico/agente-form.mjs";

test("lerModelos devolve Instagram, Lembretes e Secretária, e cada um passa em validarAgente", () => {
  const m = lerModelos();
  assert.deepEqual(m.map((x) => x.id).sort(), ["instagram", "lembretes", "secretaria"]);
  for (const x of m) assert.doesNotThrow(() => validarAgente({ nome: x.nome, personagem: x.personagem, faz: x.faz, instrucoes: x.instrucoes, contas: x.contas }));
  const s = modeloPorId("secretaria");
  assert.deepEqual(s.contas, ["gmail", "googlecalendar"]);
  assert.deepEqual(s.rotina, { quando: "seg-sex 08:00", pedido: "Resumo da manhã" });
  assert.equal(modeloPorId("lembretes").rotina, undefined);
  assert.deepEqual(modeloPorId("lembretes").contas, []);
});

test("todo tipo de conta de um modelo existe no catálogo de Conexões e tem nome para a pessoa", () => {
  for (const m of lerModelos()) for (const tipo of [...m.contas, ...(m.algumaDas ?? [])]) {
    assert.ok(CATALOGO.includes(tipo) || CONTAS_ESPECIAIS.includes(tipo), `${m.id}: ${tipo} fora do catálogo`);
    assert.notEqual(nomeDoTipo(tipo), tipo, `${m.id}: ${tipo} sem nome`);
  }
});

test("Instagram e Meta Ads: ver números é leitura; publicar, responder e mexer em anúncio pede o sim", () => {
  for (const [toolkit, slugs] of Object.entries({
    instagram: ["INSTAGRAM_GET_USER_INSIGHTS", "INSTAGRAM_GET_IG_MEDIA_INSIGHTS", "INSTAGRAM_GET_IG_MEDIA_COMMENTS"],
    metaads: ["METAADS_GET_INSIGHTS", "METAADS_LIST_CAMPAIGNS", "METAADS_GET_AD_ACCOUNTS"],
  })) for (const s of slugs) assert.ok(ehLeituraComposio(s, toolkit), s);
  for (const [toolkit, slugs] of Object.entries({
    instagram: ["INSTAGRAM_POST_IG_USER_MEDIA", "INSTAGRAM_POST_IG_USER_MEDIA_PUBLISH", "INSTAGRAM_POST_IG_COMMENT_REPLIES", "INSTAGRAM_SEND_TEXT_MESSAGE", "INSTAGRAM_DELETE_COMMENT"],
    metaads: ["METAADS_CREATE_CAMPAIGN", "METAADS_CREATE_AD", "METAADS_UPDATE_CAMPAIGN", "METAADS_PAUSE_CAMPAIGN", "METAADS_DELETE_CAMPAIGN"],
  })) for (const s of slugs) { assert.ok(!ehLeituraComposio(s, toolkit), s); assert.ok(ehEscritaComposio(s, toolkit), s); }
});

test("o texto dos modelos não cita o dono", () => {
  assert.doesNotMatch(JSON.stringify(lerModelos()), /gustavo|Acme|@/i);
});

test("JSON inválido ou modelo que não passa em validarAgente é ignorado com aviso", (t) => {
  const pasta = mkdtempSync(join(tmpdir(), "modelos-"));
  const origem = fileURLToPath(new URL("./modelos-de-agente/", import.meta.url));
  copyFileSync(join(origem, "lembretes.json"), join(pasta, "lembretes.json"));
  writeFileSync(join(pasta, "quebrado.json"), "{");
  writeFileSync(join(pasta, "ruim.json"), JSON.stringify({ id: "ruim", nome: "", personagem: "ideias", faz: "", instrucoes: "", contas: [] }));
  const avisos = []; t.mock.method(console, "warn", (a) => avisos.push(a));
  assert.deepEqual(lerModelos(pasta).map((x) => x.id), ["lembretes"]);
  assert.equal(avisos.length, 2);
  assert.ok(readdirSync(pasta).length === 3);
});

test("cronDoModelo converte o horário em palavras para cron", () => {
  assert.equal(cronDoModelo("seg-sex 08:00"), "0 8 * * 1-5");
  assert.equal(cronDoModelo("todo-dia 7:30"), "30 7 * * *");
  assert.equal(cronDoModelo("sex 17:00"), "0 17 * * 5");
  assert.throws(() => cronDoModelo("de manhã"));
  assert.throws(() => cronDoModelo("xxx-sex 08:00"));
});

test("algumaDas: passa adiante quando válido; vazio, repetido ou repetindo `contas` derruba o modelo", (t) => {
  const pasta = mkdtempSync(join(tmpdir(), "modelos-"));
  const base = { nome: "Tarefas", personagem: "ideias", faz: "Cuida das tarefas", instrucoes: "Anote.", contas: ["gmail"] };
  const grava = (id, extra) => writeFileSync(join(pasta, `${id}.json`), JSON.stringify({ id, ...base, ...extra }));
  grava("bom", { algumaDas: ["excel", "googlesheets", "notion", "trello", "timesheet"] }); grava("sem", {});
  grava("vazio", { algumaDas: [] }); grava("repete", { algumaDas: ["excel", "excel"] }); grava("dobra", { algumaDas: ["gmail"] }); grava("feio", { algumaDas: ["Excel!"] });
  const avisos = []; t.mock.method(console, "warn", (a) => avisos.push(a));
  const m = lerModelos(pasta);
  assert.deepEqual(m.map((x) => x.id), ["bom", "sem"]);
  assert.deepEqual(m[0].algumaDas, ["excel", "googlesheets", "notion", "trello", "timesheet"]);
  assert.equal("algumaDas" in m[1], false);
  assert.equal(avisos.length, 4);
});
