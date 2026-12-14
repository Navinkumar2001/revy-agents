import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, copyFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { lerModelos, modeloPorId, cronDoModelo } from "./modelos-de-agente.mjs";
import { validarAgente } from "./agentes.mjs";
import { ehEscritaComposio, ehLeituraComposio } from "../aprovacao/aprovacao.mjs";
import { CATALOGO } from "../conexoes/composio.mjs";
import { nomeDoTipo } from "../../site/publico/agente-form.mjs";

test("lerModelos devolve Apresentações, Instagram, Lembretes e Secretária, e cada um passa em validarAgente", () => {
  const m = lerModelos();
  assert.deepEqual(m.map((x) => x.id).sort(), ["apresentacoes", "instagram", "lembretes", "secretaria"]);
  for (const x of m) assert.doesNotThrow(() => validarAgente({ nome: x.nome, personagem: x.personagem, faz: x.faz, instrucoes: x.instrucoes, contas: x.contas }));
  const s = modeloPorId("secretaria");
  assert.deepEqual(s.contas, ["gmail", "googlecalendar"]);
  assert.deepEqual(s.rotina, { quando: "seg-sex 08:00", pedido: "Resumo da manhã" });
  assert.equal(modeloPorId("lembretes").rotina, undefined);
  assert.deepEqual(modeloPorId("lembretes").contas, []);
});

test("todo tipo de conta de um modelo existe no catálogo de Conexões e tem nome para a pessoa", () => {
  for (const m of lerModelos()) for (const tipo of m.contas) {
    assert.ok(CATALOGO.includes(tipo), `${m.id}: ${tipo} fora do catálogo`);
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

test("Apresentações: sem conta e sem rotina, e o agente que não é a Revy tem a tool e a skill", async () => {
  const m = modeloPorId("apresentacoes");
  assert.equal(m.nome, "Apresentações");
  assert.equal(m.personagem, "carreira");
  assert.deepEqual(m.contas, []);
  assert.equal(m.aprende, true);
  assert.equal(m.rotina, undefined);
  const { montarConfig } = await import("./config.mjs");
  const agente = { nome: m.nome, personagem: m.personagem, faz: m.faz, instrucoes: m.instrucoes, modelo: "openclaw", contas: m.contas };
  const config = montarConfig({ ana: { dono: true } }, {}, undefined, {}, Date.now(), false, {}, [], { pessoas: true }, false, true, { revy: { nome: "Revy", personagem: "revy", faz: "", instrucoes: "", modelo: "openclaw", contas: "todas" }, apresentacoes: agente, __donas: {} });
  const entrada = config.agents.entries["ana--apresentacoes"];
  assert.ok(entrada.tools.allow.includes("brain_ana__*"), "as tools do brain (gerar_arquivo, guardar_design, design_do_exemplo) entram pelo curinga da própria pessoa");
  assert.ok(!entrada.tools.deny.includes("brain_ana__*"));
  assert.ok(!entrada.tools.deny.some((t) => /guardar_design|design_do_exemplo|gerar_arquivo/.test(t)));
  assert.equal(entrada.tools.fs.workspaceOnly, true);
  // a skill vem do motor pelo mesmo `ler` que qualquer agente usa
  const { ler } = await import("../empresa/brain.mjs");
  const raiz = mkdtempSync(join(tmpdir(), "skill-"));
  assert.match(ler(raiz, "ana", "Skills/gerar-arquivo/apresentacao.md"), /^# apresentacao/);
  assert.match(ler(raiz, "ana", "Skills/gerar-arquivo/SKILL.md"), /apresentacao\.md/);
});
