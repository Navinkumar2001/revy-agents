import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { agenteDaEntrada, apagarAgente, criarAgente, idDaEntrada, idValido, lerAgentes, pessoaDaEntrada, salvarAgente, slugDoNome, validarAgente } from "./agentes.mjs";

const ok = { nome: "Carreira", personagem: "carreira", faz: "cuida da carreira", instrucoes: "seja direto", modelo: "openclaw", contas: [] };
const tmp = () => mkdtempSync(join(tmpdir(), "agentes-"));
const escrever = (r, rel, texto) => { const a = join(r, rel); mkdirSync(dirname(a), { recursive: true }); writeFileSync(a, texto); };

test("sem arquivo, só a Revy", () => { const r = tmp(); assert.deepEqual(Object.keys(lerAgentes(r)), ["revy"]); assert.equal(lerAgentes(r).revy.contas, "todas"); });
test("arquivo ilegível lança com o caminho", () => { const r = tmp(); escrever(r, "config/agentes.json", "{"); assert.throws(() => lerAgentes(r), /config\/agentes\.json/); });
test("arquivo com forma errada também lança", () => { const r = tmp(); escrever(r, "config/agentes.json", "[]"); assert.throws(() => lerAgentes(r), /config\/agentes\.json/); });
test("criar deriva o id do nome, sem acento, e não repete", () => {
  const r = tmp(); const d = { nome: "Finanças", personagem: "financas", faz: "x", instrucoes: "y", modelo: "openclaw", contas: [] };
  assert.equal(criarAgente(r, d).id, "financas"); assert.equal(criarAgente(r, d).id, "financas-2"); assert.equal(criarAgente(r, d).id, "financas-3"); });
test("criar devolve o arquivo relativo e grava", () => {
  const r = tmp(); const res = criarAgente(r, ok, 123);
  assert.equal(res.arquivo, "config/agentes.json"); assert.equal(res.agente.criadoEm, 123);
  assert.equal(JSON.parse(readFileSync(join(r, "config/agentes.json"), "utf8")).carreira.nome, "Carreira"); });
test("recusa personagem, modelo ou conta desconhecidos", () => {
  for (const ruim of [{ personagem: "pikachu" }, { modelo: "gpt" }, { contas: ["../x"] }, { contas: "todas" }, { nome: "" }, { nome: "x".repeat(41) }, { faz: "x".repeat(161) }, { instrucoes: "x".repeat(4001) }])
    assert.throws(() => validarAgente({ ...ok, ...ruim }), (e) => e.status === 400); });
test("aceita contas especiais e ids de conta Composio", () => {
  assert.deepEqual(validarAgente({ ...ok, contas: ["github", "navegador", "ca_abc-123"] }).contas, ["github", "navegador", "ca_abc-123"]); });
test("slugDoNome: acento, símbolos, vazio, repetição e começo", () => {
  assert.equal(slugDoNome("  Ação & Reação!! ", []), "acao-reacao");
  assert.equal(slugDoNome("!!!", []), "agente");
  assert.equal(slugDoNome("revy", ["revy"]), "revy-2");
  assert.equal(slugDoNome("2024 plano", []), "agente-2024-plano");
  assert.ok(!slugDoNome("a -- b", []).includes("--")); });
test("a Revy não se apaga e não muda de id", () => { const r = tmp(); assert.throws(() => apagarAgente(r, "revy"), (e) => e.status === 400); });
test("editar a Revy grava nome e instruções, e contas continua 'todas'", () => {
  const r = tmp(); salvarAgente(r, "revy", { ...ok, nome: "Jarvis", contas: ["github"] });
  assert.equal(lerAgentes(r).revy.nome, "Jarvis"); assert.equal(lerAgentes(r).revy.contas, "todas"); });
test("salvar e apagar um agente comum", () => {
  const r = tmp(); const { id } = criarAgente(r, ok, 5);
  const s = salvarAgente(r, id, { ...ok, nome: "Outro" });
  assert.equal(s.agente.nome, "Outro"); assert.equal(s.agente.criadoEm, 5); assert.equal(s.arquivo, "config/agentes.json");
  assert.equal(apagarAgente(r, id).arquivo, "config/agentes.json"); assert.deepEqual(Object.keys(lerAgentes(r)), ["revy"]);
  assert.throws(() => apagarAgente(r, id), (e) => e.status === 404);
  assert.throws(() => salvarAgente(r, "nao-existe", ok), (e) => e.status === 404); });
test("ida e volta", () => {
  assert.equal(idDaEntrada("ana", "revy"), "ana"); assert.equal(idDaEntrada("joao-pedro", "financas"), "joao-pedro--financas");
  assert.equal(pessoaDaEntrada("joao-pedro--financas"), "joao-pedro"); assert.equal(agenteDaEntrada("joao-pedro"), "revy"); });
test("idValido recusa hífen no fim e hífen duplo", () => {
  assert.equal(idValido("x-"), false); assert.equal(idValido("x--y"), false); assert.equal(idValido("x-y"), true); });
