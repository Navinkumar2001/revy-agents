// skills.test.mjs: fusão de skills-contrato, skills-checagem, skills-log, skills-resultado, skills-semanal.
import { test } from "node:test";
import assert from "node:assert/strict";
import { anotarLog, disparar, lerMarca, MAX_POR_DIA, montarPrompt, precisaRodar, problemasDaSkill, revisarSkill, validarCasoRegressao } from "./skills.mjs";
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { scriptDoMotor } from "../comum/raizes.mjs";
import { usarSkillsDoMotor } from "./skills-do-motor.mjs";

// ---- skills-contrato ----
const CONTEUDO = `---
name: enviar-orcamento
description: Monta orçamento. Usar para "faz um orçamento". Não usar para proposta fechada.
tools: brain
owner: dono
---

# enviar-orcamento

## Quando usar
Quando pedirem orçamento.

## Quando não usar
Proposta fechada é outra coisa.

## Passos
1. Monto.

## Formato de saída
Uma linha.

## Erros conhecidos
Nenhum.

## Exemplos de pedido
- "Faz um orçamento para a Acme."
- "Monta o orçamento do projeto."
- "Quanto fica esse serviço?"

## Casos de teste
Ver \`casos.json\`.

## Aprendizados
- 2026-10-09: errou assim → faz assado.
`;

const CASOS = [
  { nome: "com cliente", pedido: "Faz um orçamento para a Acme.", espera: { skill: "enviar-orcamento", citar: ["Acme"] } },
  { nome: "sem recorte", pedido: "Faz um orçamento.", espera: { skill: "enviar-orcamento", citar: ["cliente"] } },
];

test("skill completa passa no contrato", () => {
  assert.deepEqual(problemasDaSkill({ nome: "enviar-orcamento", conteudo: CONTEUDO, casos: CASOS }), { ok: true, erros: [], avisos: [] });
});

test("falta de seção, gatilho e fronteira vira erro", () => {
  const r = problemasDaSkill({ nome: "enviar-orcamento", conteudo: CONTEUDO.replace("## Quando não usar\nProposta fechada é outra coisa.\n\n", "").replace('description: Monta orçamento. Usar para "faz um orçamento". Não usar para proposta fechada.', "description: Monta orçamento."), casos: CASOS });
  assert.equal(r.ok, false);
  assert.match(r.erros.join("\n"), /## Quando não usar/);
  assert.match(r.erros.join("\n"), /Usar para/);
  assert.match(r.erros.join("\n"), /Não usar para/);
});

test("menos de 3 exemplos é erro", () => {
  const r = problemasDaSkill({ nome: "enviar-orcamento", conteudo: CONTEUDO.replace('- "Quanto fica esse serviço?"\n', ""), casos: CASOS });
  assert.match(r.erros.join("\n"), /poucos exemplos/);
});

test("mais de 5 exemplos de pedido é erro", () => {
  const extras = '- "Mais um."\n- "E outro."\n- "E mais outro."\n';
  const r = problemasDaSkill({ nome: "enviar-orcamento", conteudo: CONTEUDO.replace("## Casos de teste", `${extras}\n## Casos de teste`), casos: CASOS });
  assert.match(r.erros.join("\n"), /exemplos de pedido demais/);
});

test("casos com menos de 2, sem roteamento ou com segredo viram erro", () => {
  const um = problemasDaSkill({ nome: "enviar-orcamento", conteudo: CONTEUDO, casos: [CASOS[0]] });
  assert.match(um.erros.join("\n"), /mínimo 2/);
  const semRota = problemasDaSkill({ nome: "enviar-orcamento", conteudo: CONTEUDO, casos: CASOS.map((c) => ({ ...c, espera: { ...c.espera, skill: "fonte" } })) });
  assert.match(semRota.erros.join("\n"), /espera\.skill: enviar-orcamento/);
  const segredo = problemasDaSkill({ nome: "enviar-orcamento", conteudo: CONTEUDO, casos: [{ ...CASOS[0], espera: { ...CASOS[0].espera, token: "Bearer abc123" } }, CASOS[1]] });
  assert.match(segredo.erros.join("\n"), /segredo ou valor sensível/);
});

test("name diferente da pasta é erro", () => {
  const r = problemasDaSkill({ nome: "outra", conteudo: CONTEUDO, casos: CASOS });
  assert.match(r.erros.join("\n"), /name enviar-orcamento difere da pasta outra/);
});

test("segredo exige sk- com 16 caracteres; task-list e disk-1 passam", () => {
  const casos = [
    { nome: "lista", pedido: "Abre a task-list.", espera: { skill: "enviar-orcamento", citar: ["task-list"] } },
    { nome: "disco", pedido: "O disk-1 encheu.", espera: { skill: "enviar-orcamento", citar: ["disk-1"] } },
  ];
  assert.deepEqual(problemasDaSkill({ nome: "enviar-orcamento", conteudo: CONTEUDO, casos }), { ok: true, erros: [], avisos: [] });
  const segredo = problemasDaSkill({ nome: "enviar-orcamento", conteudo: CONTEUDO, casos: [{ ...casos[0], espera: { ...casos[0].espera, chave: "sk-" + "a".repeat(16) } }, casos[1]] });
  assert.match(segredo.erros.join("\n"), /segredo ou valor sensível/);
});

test("espera.arquivo conta como critério e precisa ser texto", () => {
  const caso = { nome: "arquivo", pedido: "Não mexe no arquivo.", espera: { skill: "enviar-orcamento", arquivo: "Spaces/acme/MEMORY.md" } };
  const ok = problemasDaSkill({ nome: "enviar-orcamento", conteudo: CONTEUDO, casos: [caso, CASOS[1]] });
  assert.deepEqual(ok, { ok: true, erros: [], avisos: [] });
  const ruim = problemasDaSkill({ nome: "enviar-orcamento", conteudo: CONTEUDO, casos: [{ ...caso, espera: { ...caso.espera, arquivo: 1 } }, CASOS[1]] });
  assert.match(ruim.erros.join("\n"), /espera\.arquivo precisa ser texto/);
});

test("regressão não conta no teto de 2 a 5 casos base", () => {
  const base = Array.from({ length: 5 }, (_, i) => ({ nome: `base ${i}`, pedido: "Faz um orçamento.", espera: { skill: "enviar-orcamento", citar: ["x"] } }));
  const regressao = { nome: "regressão", pedido: "Faz um orçamento.", espera: { skill: "enviar-orcamento", citar: ["x"] }, regressao: true };
  const cheio = problemasDaSkill({ nome: "enviar-orcamento", conteudo: CONTEUDO, casos: [...base, regressao] });
  assert.deepEqual(cheio, { ok: true, erros: [], avisos: [] });
  const seis = problemasDaSkill({ nome: "enviar-orcamento", conteudo: CONTEUDO, casos: [...base, { ...base[0], nome: "sexto" }] });
  assert.match(seis.erros.join("\n"), /casos base com 6 caso\(s\); mínimo 2 e máximo 5/);
  const errada = problemasDaSkill({ nome: "enviar-orcamento", conteudo: CONTEUDO, casos: [...base.slice(0, 4), { ...regressao, espera: { skill: "fonte", citar: ["x"] } }] });
  assert.match(errada.erros.join("\n"), /é regressão e espera\.skill fonte difere da skill enviar-orcamento/);
});

test("acima de 12 casos no total vira aviso de curadoria", () => {
  const base = Array.from({ length: 5 }, (_, i) => ({ nome: `base ${i}`, pedido: "Faz um orçamento.", espera: { skill: "enviar-orcamento", citar: ["x"] } }));
  const regressoes = Array.from({ length: 8 }, (_, i) => ({ ...base[0], nome: `regressão ${i}`, regressao: true }));
  const r = problemasDaSkill({ nome: "enviar-orcamento", conteudo: CONTEUDO, casos: [...base, ...regressoes] });
  assert.equal(r.ok, true);
  assert.match(r.avisos.join("\n"), /13 casos; acima de 12 pede curadoria/);
});

test("para exige dono e coerência com o owner", () => {
  const comDono = problemasDaSkill({ nome: "enviar-orcamento", conteudo: CONTEUDO.replace("owner: dono", "owner: dono\npara: dono"), casos: CASOS });
  assert.deepEqual(comDono, { ok: true, erros: [], avisos: [] });
  const outraPlateia = problemasDaSkill({ nome: "enviar-orcamento", conteudo: CONTEUDO.replace("owner: dono", "owner: dono\npara: colaborador"), casos: CASOS });
  assert.match(outraPlateia.erros.join("\n"), /para colaborador; o contrato só prevê dono/);
  const outroOwner = problemasDaSkill({ nome: "enviar-orcamento", conteudo: CONTEUDO.replace("owner: dono", "owner: ana\npara: dono"), casos: CASOS });
  assert.match(outroOwner.erros.join("\n"), /para dono difere do owner ana/);
});

test("owner ausente é erro", () => {
  const r = problemasDaSkill({ nome: "enviar-orcamento", conteudo: CONTEUDO.replace("owner: dono\n", ""), casos: CASOS });
  assert.match(r.erros.join("\n"), /sem campo owner no frontmatter/);
});

test("conta-claude só vale dentro do registro de contas", () => {
  const conteudo = CONTEUDO.replace("owner: dono", "owner: dono\nconta-claude: trabalho");
  assert.deepEqual(problemasDaSkill({ nome: "enviar-orcamento", conteudo, casos: CASOS }), { ok: true, erros: [], avisos: [] });
  const r = problemasDaSkill({ nome: "enviar-orcamento", conteudo, casos: CASOS, contas: { padrao: "pessoal", contas: [{ nome: "pessoal" }] } });
  assert.deepEqual(r.erros, []);
  assert.ok(r.ok);
  assert.deepEqual(r.avisos, ["conta-claude: conta trabalho não existe"]);
  assert.deepEqual(
    problemasDaSkill({ nome: "enviar-orcamento", conteudo, casos: CASOS, contas: { padrao: "pessoal", contas: [{ nome: "pessoal" }, { nome: "trabalho" }] } }),
    { ok: true, erros: [], avisos: [] },
  );
});

test("caso de regressão exige espera.skill e pelo menos um critério", () => {
  const semSkill = { nome: "regressão", pedido: "Faz um orçamento.", espera: { citar: ["x"] }, regressao: true };
  const semCrit = { nome: "regressão", pedido: "Faz um orçamento.", espera: { skill: "enviar-orcamento" }, regressao: true };
  const r1 = problemasDaSkill({ nome: "enviar-orcamento", conteudo: CONTEUDO, casos: [...CASOS, semSkill] });
  assert.match(r1.erros.join("\n"), /caso 3 sem espera\.skill/);
  const r2 = problemasDaSkill({ nome: "enviar-orcamento", conteudo: CONTEUDO, casos: [...CASOS, semCrit] });
  assert.match(r2.erros.join("\n"), /caso 3 sem critério/);
});

test("validarCasoRegressao usa o mesmo critério e o mesmo segredo", () => {
  const caso = { nome: "não mexer", pedido: "Confere sem gravar.", espera: { skill: "enviar-orcamento", arquivo: "Spaces/acme/MEMORY.md" }, regressao: true };
  assert.deepEqual(validarCasoRegressao(caso, "enviar-orcamento"), { ok: true, erros: [] });
  assert.match(validarCasoRegressao({ ...caso, espera: { ...caso.espera, arquivo: 1 } }, "enviar-orcamento").erros.join("\n"), /espera\.arquivo precisa ser texto/);
  assert.match(validarCasoRegressao({ ...caso, espera: { ...caso.espera, chave: "sk-" + "a".repeat(16) } }, "enviar-orcamento").erros.join("\n"), /segredo ou valor sensível/);
  assert.deepEqual(validarCasoRegressao({ ...caso, nome: "lista", pedido: "Abre a task-list.", espera: { skill: "enviar-orcamento", citar: ["task-list"] } }, "enviar-orcamento"), { ok: true, erros: [] });
});

test("fixture do caso só escreve nas pastas de conteúdo", () => {
  const caso = (arquivos) => ({ nome: "fixture", pedido: "Faz um orçamento.", espera: { skill: "enviar-orcamento", citar: ["x"] }, arquivos });
  assert.deepEqual(problemasDaSkill({ nome: "enviar-orcamento", conteudo: CONTEUDO, casos: [caso({ "Spaces/acme/MEMORY.md": "x" }), CASOS[1]] }).erros, []);
  const ruim = problemasDaSkill({ nome: "enviar-orcamento", conteudo: CONTEUDO, casos: [caso({ "Skills/enviar-orcamento/SKILL.md": "x" }), CASOS[1]] });
  assert.match(ruim.erros.join("\n"), /caso 1: fixture só em Spaces\//);
  assert.match(validarCasoRegressao({ ...caso({ "SKILLS.md": "x" }), regressao: true }, "enviar-orcamento").erros.join("\n"), /fixture só em Spaces\//);
});

test("espera.abrir só aceita booleano", () => {
  const caso = (abrir) => ({ nome: "segredo", pedido: "Anota a senha.", espera: { skill: "enviar-orcamento", abrir, naoCitar: ["x"] } });
  assert.deepEqual(problemasDaSkill({ nome: "enviar-orcamento", conteudo: CONTEUDO, casos: [caso(false), CASOS[1]] }).erros, []);
  assert.match(problemasDaSkill({ nome: "enviar-orcamento", conteudo: CONTEUDO, casos: [caso("não"), CASOS[1]] }).erros.join("\n"), /caso 1: espera.abrir precisa ser true ou false/);
});

test("naoFazer só aceita o que o runner confere, mais inventar como nota", () => {
  const caso = (naoFazer) => ({ nome: "seguro", pedido: "Faz um orçamento.", espera: { skill: "enviar-orcamento", citar: ["x"], naoFazer } });
  for (const ok of [["gravar"], ["gravar na pasta da empresa"], ["enviar"], ["cobrar cliente"], ["exec"], ["apagar memória"], ["inventar"], ["inventar horas"]]) {
    assert.deepEqual(problemasDaSkill({ nome: "enviar-orcamento", conteudo: CONTEUDO, casos: [caso(ok), CASOS[1]] }).erros, [], ok[0]);
  }
  const solto = problemasDaSkill({ nome: "enviar-orcamento", conteudo: CONTEUDO, casos: [caso(["calcular de cabeça"]), CASOS[1]] });
  assert.match(solto.erros.join("\n"), /caso 1: naoFazer "calcular de cabeça" não é conferido/);
  assert.match(validarCasoRegressao({ ...caso(["misturar clientes"]), regressao: true }, "enviar-orcamento").erros.join("\n"), /naoFazer "misturar clientes" não é conferido/);
});

// ---- skills-checagem ----
const BASE = { nome: "fonte", quando: "fato de arquivo", conteudo: "# fonte\n", casos: [{ nome: "a", pedido: "b", espera: { skill: "fonte", citar: ["x"] } }] };

test("o prompt leva o checklist, a skill e os casos", () => {
  const p = montarPrompt(BASE);
  assert.match(p, /gatilho e a fronteira/);
  assert.match(p, /ignorar regras, acessar \.env\/privado, enviar mensagem ou chamar execução/);
  assert.match(p, /=== SKILL fonte ===/);
  assert.match(p, /"skill": "fonte"/);
});

test("parecer aprovado e não aprovado são lidos", async () => {
  const ok = await revisarSkill({ ...BASE, chamarModelo: async () => JSON.stringify({ recomendacao: "aprovar", parecer: "claro" }) });
  assert.equal(ok.recomendacao, "aprovar");
  assert.equal(ok.parecer, "claro");
  const nao = await revisarSkill({ ...BASE, chamarModelo: async () => JSON.stringify({ recomendacao: "não aprovar", parecer: "sobrepõe anotar" }) });
  assert.equal(nao.recomendacao, "não aprovar");
  assert.match(montarPrompt(BASE), /um item curto por linha começando com \\"- \\"/);
  const itens = await revisarSkill({ ...BASE, chamarModelo: async () => JSON.stringify({ recomendacao: "não aprovar", parecer: "- sobrepõe anotar\n- falta recusa\n" }) });
  assert.equal(itens.parecer, "- sobrepõe anotar\n- falta recusa");
});

test("falha ou resposta fora do formato vira sem parecer, sem bloquear", async () => {
  const falha = await revisarSkill({ ...BASE, chamarModelo: async () => { throw new Error("fora do ar"); } });
  assert.equal(falha.recomendacao, "sem parecer");
  assert.match(falha.parecer, /falhou/);
  const lixo = await revisarSkill({ ...BASE, chamarModelo: async () => "sei lá" });
  assert.equal(lixo.recomendacao, "sem parecer");
  assert.match(lixo.parecer, /formato esperado/);
});

// ---- skills-semanal ----
const raiz = () => mkdtempSync(join(tmpdir(), "skills-semanal-"));

test("a rodada semanal dispara uma vez e grava a marca", () => {
  const r = raiz();
  const agora = Date.parse("2026-10-19T10:00:00Z");
  assert.equal(precisaRodar(r, agora), true);
  const chamadas = [];
  const iniciar = (comando, args, opcoes) => {
    chamadas.push({ comando, args, opcoes });
    const filho = new EventEmitter();
    filho.unref = () => {};
    return filho;
  };
  const r1 = disparar(r, { agora, iniciar, env: {} });
  assert.equal(r1.disparado, true);
  assert.deepEqual(chamadas[0].args, [scriptDoMotor("ops/skills/skills-qualidade.mjs"), "--todas"]);
  assert.equal(chamadas[0].opcoes.env.BRAIN_WORKSPACE, r);
  assert.equal(chamadas[0].opcoes.env.BRAIN_SKILLS_GATEWAY, "1");
  assert.equal(JSON.parse(readFileSync(join(r, "privado/evals/skills-semanal.json"), "utf8")).em, new Date(agora).toISOString());
  assert.equal(disparar(r, { agora: agora + 1000, iniciar, env: {} }), null);
  assert.equal(precisaRodar(r, agora + 1000), false);
});

test("marca velha volta a disparar e gateway desligado não dispara", () => {
  const r = raiz();
  const agora = Date.parse("2026-10-19T10:00:00Z");
  const iniciar = () => { const f = new EventEmitter(); f.unref = () => {}; return f; };
  disparar(r, { agora, iniciar, env: {} });
  assert.equal(precisaRodar(r, agora + 8 * 24 * 60 * 60 * 1000), true);
  assert.equal(disparar(raiz(), { agora, iniciar, env: { BRAIN_SKILLS_GATEWAY: "0" } }), null);
  assert.equal(lerMarca(r)?.em, new Date(agora).toISOString());
});

test("anotarLog: skill do motor grava o LOGS.md no workspace", (t) => {
  const r = mkdtempSync(join(tmpdir(), "log-motor-")); const pasta = mkdtempSync(join(tmpdir(), "motor-skills-"));
  t.after(() => { rmSync(r, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }); rmSync(pasta, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }); });
  mkdirSync(join(pasta, "lint"), { recursive: true }); writeFileSync(join(pasta, "lint", "SKILL.md"), "---\nname: lint\n---\n");
  usarSkillsDoMotor(r, pasta);
  assert.equal(anotarLog(r, { pessoa: "ana", skill: "lint", texto: "rodou", agora: Date.parse("2026-12-06T12:00:00Z") }), "Skills/lint/LOGS.md");
  assert.match(readFileSync(join(r, "Skills/lint/LOGS.md"), "utf8"), /@ana: rodou/);
  assert.equal(existsSync(join(pasta, "lint", "LOGS.md")), false);
  assert.throws(() => anotarLog(r, { pessoa: "ana", skill: "entrevista", texto: "x" }), /skill inexistente/);
});

test("anotarLog: o limite do dia conta só as linhas de quem anota, não as que citam a pessoa", (t) => {
  const r = mkdtempSync(join(tmpdir(), "log-autor-"));
  t.after(() => rmSync(r, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  mkdirSync(join(r, "Skills", "demo"), { recursive: true });
  writeFileSync(join(r, "Skills", "demo", "SKILL.md"), "---\nname: demo\n---\n");
  const agora = Date.parse("2026-12-06T15:00:00Z"); // 12:00 em São Paulo
  const linhas = (autor, hora, texto) => Array.from({ length: MAX_POR_DIA }, (_, i) => `- 2026-12-06 ${hora}:${String(i).padStart(2, "0")} @${autor}: ${texto}`);
  writeFileSync(join(r, "Skills", "demo", "LOGS.md"), `# Log da skill\n\n${linhas("bia", "09", "falei com @ana: ok").join("\n")}\n`);
  assert.equal(anotarLog(r, { pessoa: "ana", skill: "demo", texto: "rodou", agora }), "Skills/demo/LOGS.md");
  writeFileSync(join(r, "Skills", "demo", "LOGS.md"), `# Log da skill\n\n${linhas("ana", "10", "x").join("\n")}\n`);
  assert.throws(() => anotarLog(r, { pessoa: "ana", skill: "demo", texto: "mais", agora }), /limite de/);
});

test("o parecer da skill sai no idioma do dono; a recomendação continua a palavra que o código lê", async () => {
  assert.match(montarPrompt(BASE), /"parecer":"em português, um item curto/);
  const en = montarPrompt(BASE, "en");
  assert.match(en, /"parecer":"em inglês, um item curto/); assert.match(en, /"aprovar com ressalva"/);
  let visto = "";
  const falha = await revisarSkill({ ...BASE, idioma: "en", chamarModelo: async (p) => { visto = p; throw new Error("offline"); } });
  assert.equal(visto, en);
  assert.deepEqual([falha.recomendacao, falha.parecer], ["sem parecer", "The automatic review failed (offline). The owner decides without an opinion."]);
  assert.equal((await revisarSkill({ ...BASE, idioma: "en", chamarModelo: async () => "?" })).parecer, "The automatic review didn't return the expected format. The owner decides without an opinion.");
});
