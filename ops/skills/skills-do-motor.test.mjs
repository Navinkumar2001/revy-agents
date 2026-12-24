import { createHash } from "node:crypto";
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { SKILLS_DO_MOTOR, arquivoDoMotor, indiceDeSkills, itensDoMotor, linhaNaTabela, moduloDesligado, nomeDeSkillDoMotor, origemDaSkill, pastaSoComLog, skillsDoMotor, trazerDoMotor, usarSkillsDoMotor } from "./skills-do-motor.mjs";
import { raizDoMotor } from "../comum/raizes.mjs";
import { linkOuPular } from "../testes/teste-fs.mjs";

const TABELA = "# SKILLS.md\n\n| Skill | Quando usar |\n|---|---|\n| `anotar` | anotar um fato |\n\nSkill nova: alguém pede, o dono aprova.\n";

// Um workspace e a pasta Skills/ de um motor falso. `workspace`: { caminho relativo: texto }.
export function cenario(t, { modulos = {}, workspace = {}, motor = ["anotar", "lint", "entrevista"] } = {}) {
  const raiz = mkdtempSync(join(tmpdir(), "ws-skills-"));
  const pasta = mkdtempSync(join(tmpdir(), "motor-skills-"));
  t.after(() => { for (const p of [raiz, pasta]) rmSync(p, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }); });
  mkdirSync(join(raiz, "config"), { recursive: true });
  writeFileSync(join(raiz, "config", "cliente.json"), JSON.stringify({ nome: "Teste", modulos }));
  writeFileSync(join(raiz, "SKILLS.md"), TABELA);
  for (const nome of motor) {
    mkdirSync(join(pasta, nome), { recursive: true });
    writeFileSync(join(pasta, nome, "SKILL.md"), `---\nname: ${nome}\n---\nversão do motor\n`);
    writeFileSync(join(pasta, nome, "casos.json"), "[]\n");
  }
  for (const [rel, texto] of Object.entries(workspace)) { mkdirSync(dirname(join(raiz, rel)), { recursive: true }); writeFileSync(join(raiz, rel), texto); }
  usarSkillsDoMotor(raiz, pasta);
  return { raiz, pasta };
}

export const hashDa = (pasta) => {
  const h = createHash("sha256");
  const andar = (p, rel = "") => { for (const n of readdirSync(p).sort()) { const c = join(p, n); if (statSync(c).isDirectory()) andar(c, `${rel}${n}/`); else h.update(`${rel}${n}\0`).update(readFileSync(c)); } };
  andar(pasta); return h.digest("hex");
};
const DO_WS = { "Skills/anotar/SKILL.md": "---\nname: anotar\n---\nversão do workspace\n" };

test("SKILLS_DO_MOTOR: as quatro genéricas sem módulo, a entrevista e a promoção atrás dos módulos", () => {
  assert.deepEqual(Object.keys(SKILLS_DO_MOTOR), ["anotar", "captura-aprendizado", "lembretes", "gerar-arquivo", "lint", "entrevista", "promover"]);
  assert.equal(SKILLS_DO_MOTOR.entrevista.modulo, "entrevista");
  assert.equal(SKILLS_DO_MOTOR.promover.modulo, "promocaoMemoria");
  for (const n of ["anotar", "captura-aprendizado", "lembretes", "gerar-arquivo", "lint"]) assert.equal(SKILLS_DO_MOTOR[n].modulo, undefined);
  for (const { quando } of Object.values(SKILLS_DO_MOTOR)) assert.ok(quando && !quando.includes("|") && !/[\r\n]/.test(quando));
  assert.equal(nomeDeSkillDoMotor("lint"), true);
  assert.equal(nomeDeSkillDoMotor("extra"), false);
});

test("promover só aparece com promocaoMemoria", (t) => {
  const { raiz } = cenario(t, { motor: ["promover"] });
  assert.deepEqual(skillsDoMotor(raiz), []);
  writeFileSync(join(raiz, "config", "cliente.json"), JSON.stringify({ nome: "Teste", modulos: { promocaoMemoria: true } }));
  assert.deepEqual(skillsDoMotor(raiz), ["promover"]);
});

test("sem módulo: só as genéricas que o workspace não tem; a do workspace vale no lugar", (t) => {
  const { raiz } = cenario(t, { workspace: DO_WS });
  assert.deepEqual(skillsDoMotor(raiz), ["lint"]);
  assert.equal(origemDaSkill(raiz, "anotar"), "workspace");
  assert.equal(origemDaSkill(raiz, "lint"), "motor");
  assert.equal(origemDaSkill(raiz, "entrevista"), null);
  assert.equal(moduloDesligado(raiz, "entrevista"), "entrevista");
  assert.equal(moduloDesligado(raiz, "lint"), null);
});

test("entrevista ligada aparece; pasta do motor fora da lista ou sem SKILL.md não conta", (t) => {
  const { raiz, pasta } = cenario(t, { modulos: { entrevista: true }, motor: ["lint", "entrevista", "extra"] });
  mkdirSync(join(pasta, "anotar"), { recursive: true }); // sem SKILL.md
  assert.deepEqual(skillsDoMotor(raiz), ["lint", "entrevista"]);
  assert.equal(origemDaSkill(raiz, "extra"), null);
  assert.equal(origemDaSkill(raiz, "anotar"), null);
});

test("pasta do workspace só com LOGS.md ou LEARNINGS.md não esconde a skill do motor", (t) => {
  const { raiz } = cenario(t, { workspace: { "Skills/lint/LOGS.md": "# Log\n", "Skills/lint/LEARNINGS.md": "- x\n" } });
  assert.equal(origemDaSkill(raiz, "lint"), "motor");
});

test("arquivoDoMotor: só arquivo de skill do motor visível, nunca LOGS/LEARNINGS, nunca fora da pasta da skill", (t) => {
  const { raiz, pasta } = cenario(t, { workspace: DO_WS });
  writeFileSync(join(pasta, "lint", "LOGS.md"), "plantado no motor\n");
  assert.equal(arquivoDoMotor(raiz, "Skills/lint/SKILL.md"), join(pasta, "lint", "SKILL.md"));
  assert.equal(arquivoDoMotor(raiz, "Skills/lint/casos.json"), join(pasta, "lint", "casos.json"));
  for (const rel of ["Skills/lint/LOGS.md", "Skills/lint/LEARNINGS.md", "Skills/anotar/SKILL.md", "Skills/entrevista/SKILL.md",
    "Skills/lint/../anotar/SKILL.md", "Skills/lint/nao.md", "Skills/lint", "Skills/lint/.oculto", "Skills//lint/SKILL.md", "MEMORY.md"]) {
    assert.equal(arquivoDoMotor(raiz, rel), null, rel);
  }
});

test("arquivoDoMotor: link dentro da skill do motor apontando para fora é recusado", (t) => {
  const { raiz, pasta } = cenario(t);
  const fora = join(pasta, "..", `fora-${Date.now()}.md`); writeFileSync(fora, "segredo\n");
  t.after(() => rmSync(fora, { force: true }));
  if (!linkOuPular(t, () => symlinkSync(fora, join(pasta, "lint", "fora.md")))) return;
  assert.equal(arquivoDoMotor(raiz, "Skills/lint/fora.md"), null);
});

test("pasta de skill do motor que é link para fora não vale: nem visível, nem arquivo", (t) => {
  const { raiz, pasta } = cenario(t, { motor: ["anotar"] });
  const fora = mkdtempSync(join(tmpdir(), "fora-skill-"));
  t.after(() => rmSync(fora, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  writeFileSync(join(fora, "SKILL.md"), "---\nname: lint\n---\nde fora\n");
  if (!linkOuPular(t, () => symlinkSync(fora, join(pasta, "lint"), "junction"))) return;
  assert.deepEqual(skillsDoMotor(raiz), ["anotar"]);
  assert.equal(origemDaSkill(raiz, "lint"), null);
  assert.equal(arquivoDoMotor(raiz, "Skills/lint/SKILL.md"), null);
});

test("itensDoMotor: nomes do motor para Skills e Skills/<nome>, sem LOGS/LEARNINGS, ponto nem link; null no resto", (t) => {
  const { raiz, pasta } = cenario(t, { modulos: { entrevista: true }, workspace: { ...DO_WS, "Skills/lint/LOGS.md": "# Log\n" } });
  writeFileSync(join(pasta, "entrevista", "LOGS.md"), "plantado\n");
  writeFileSync(join(pasta, "entrevista", ".oculto"), "x\n");
  assert.deepEqual(itensDoMotor(raiz, "Skills"), ["lint", "entrevista"]);
  assert.deepEqual(itensDoMotor(raiz, "Skills/entrevista").sort(), ["SKILL.md", "casos.json"]);
  assert.deepEqual(itensDoMotor(raiz, "Skills/lint").sort(), ["SKILL.md", "casos.json"]);
  assert.equal(itensDoMotor(raiz, "Skills/anotar"), null);
  assert.equal(itensDoMotor(raiz, "Skills/nao-existe"), null);
  assert.equal(itensDoMotor(raiz, "Spaces"), null);
});

test("desligado e tudo no workspace: nada a juntar e índice é a mesma string (fixa)", (t) => {
  const { raiz } = cenario(t, { motor: ["anotar"], workspace: DO_WS });
  assert.equal(itensDoMotor(raiz, "Skills"), null);
  assert.equal(indiceDeSkills(raiz, TABELA), TABELA);
});

test("indiceDeSkills: linha nova logo depois da tabela, a do workspace vale, CRLF preservado, sem tabela não mexe", (t) => {
  const { raiz } = cenario(t, { modulos: { entrevista: true }, workspace: DO_WS });
  assert.equal(indiceDeSkills(raiz, TABELA), TABELA.replace("| `anotar` | anotar um fato |\n",
    "| `anotar` | anotar um fato |\n| `lint` | saúde da pasta |\n| `entrevista` | \"quero ensinar uma tarefa\" |\n"));
  const comEntrevista = TABELA.replace("|\n\nSkill", "|\n| `entrevista` | ensinar |\n\nSkill");
  assert.match(indiceDeSkills(raiz, comEntrevista), /\| `entrevista` \| ensinar \|\n\| `lint` \| saúde da pasta \|\n\nSkill/);
  const crlf = TABELA.replaceAll("\n", "\r\n");
  assert.ok(!/[^\r]\n/.test(indiceDeSkills(raiz, crlf)));
  assert.equal(indiceDeSkills(raiz, "# SKILLS.md\n\nsem tabela\n"), "# SKILLS.md\n\nsem tabela\n");
});

test("linhaNaTabela: depois da última linha da tabela, no fim de linha do arquivo; null sem tabela", () => {
  assert.equal(linhaNaTabela(TABELA, "| `x` | y |"), TABELA.replace("fato |\n", "fato |\n| `x` | y |\n"));
  assert.equal(linhaNaTabela(TABELA.replaceAll("\n", "\r\n"), "| `x` | y |"), TABELA.replace("fato |\n", "fato |\n| `x` | y |\n").replaceAll("\n", "\r\n"));
  assert.equal(linhaNaTabela("# só texto\n", "| `x` | y |"), null);
});

test("workspace e motor na mesma pasta: nenhuma skill do motor à parte", () => {
  assert.deepEqual(skillsDoMotor(raizDoMotor()), []);
});

test("trazerDoMotor: copia a pasta, põe a linha no SKILLS.md, não mexe no motor nem no LOGS.md", (t) => {
  const { raiz, pasta } = cenario(t, { workspace: { "Skills/lint/LOGS.md": "# Log\nmeu\n" } });
  const antes = hashDa(pasta);
  assert.deepEqual(trazerDoMotor(raiz, "lint"), ["Skills/lint/SKILL.md", "Skills/lint/casos.json", "SKILLS.md"]);
  assert.equal(readFileSync(join(raiz, "Skills/lint/SKILL.md"), "utf8"), "---\nname: lint\n---\nversão do motor\n");
  assert.equal(readFileSync(join(raiz, "Skills/lint/LOGS.md"), "utf8"), "# Log\nmeu\n");
  assert.match(readFileSync(join(raiz, "SKILLS.md"), "utf8"), /\| `lint` \| saúde da pasta \|\n\nSkill nova/);
  assert.equal(origemDaSkill(raiz, "lint"), "workspace");
  assert.equal(hashDa(pasta), antes);
  assert.throws(() => trazerDoMotor(raiz, "lint"), /já está no workspace/);
  assert.throws(() => trazerDoMotor(raiz, "entrevista"), /não vem do motor/);
});

test("trazerDoMotor: tabela que já cita a skill não ganha outra linha", (t) => {
  const { raiz } = cenario(t);
  writeFileSync(join(raiz, "SKILLS.md"), TABELA.replace("|\n\nSkill", "|\n| `lint` | do workspace |\n\nSkill"));
  assert.deepEqual(trazerDoMotor(raiz, "lint"), ["Skills/lint/SKILL.md", "Skills/lint/casos.json"]);
  assert.equal(readFileSync(join(raiz, "SKILLS.md"), "utf8").match(/`lint`/g).length, 1);
});

test("trazerDoMotor: SKILLS.md em CRLF ganha a linha em CRLF", (t) => {
  const { raiz } = cenario(t);
  writeFileSync(join(raiz, "SKILLS.md"), TABELA.replaceAll("\n", "\r\n"));
  trazerDoMotor(raiz, "lint");
  const texto = readFileSync(join(raiz, "SKILLS.md"), "utf8");
  assert.match(texto, /\| `lint` \| saúde da pasta \|\r\n/);
  assert.ok(!/[^\r]\n/.test(texto));
});

test("trazerDoMotor: sem tabela ou com arquivo que colidiria, recusa antes de tocar o disco", (t) => {
  const { raiz } = cenario(t, { workspace: { "Skills/lint/casos.json": "[]\n" } });
  const antes = hashDa(raiz);
  assert.throws(() => trazerDoMotor(raiz, "lint"), /Skills\/lint\/casos\.json já existe no workspace sem o SKILL\.md/);
  assert.equal(hashDa(raiz), antes);
  const outro = cenario(t);
  writeFileSync(join(outro.raiz, "SKILLS.md"), "# SKILLS.md\n\nsem tabela\n");
  const antes2 = hashDa(outro.raiz);
  assert.throws(() => trazerDoMotor(outro.raiz, "lint"), /não tem tabela/);
  assert.equal(hashDa(outro.raiz), antes2);
});

test("trazerDoMotor: cópia que falha no meio não deixa nada (nem o SKILL.md, nem a linha)", (t) => {
  const { raiz, pasta } = cenario(t, { workspace: { "Skills/lint/references": "um arquivo onde o motor tem pasta\n" } });
  mkdirSync(join(pasta, "lint", "references"), { recursive: true });
  writeFileSync(join(pasta, "lint", "references", "a.md"), "referência\n");
  const antes = hashDa(raiz);
  assert.throws(() => trazerDoMotor(raiz, "lint"));
  assert.equal(hashDa(raiz), antes);
  assert.equal(origemDaSkill(raiz, "lint"), "motor");
});

test("trazerDoMotor: escrita depois da cópia que falha desfaz a cópia e a linha", (t) => {
  const { raiz } = cenario(t);
  const antes = hashDa(raiz);
  assert.throws(() => trazerDoMotor(raiz, "lint", { depois: () => { throw new Error("falhou depois"); } }), /falhou depois/);
  assert.equal(hashDa(raiz), antes);
  assert.equal(existsSync(join(raiz, "Skills", "lint")), false);
});

test("trazerDoMotor: se a limpeza também falha, o erro original continua visível", (t) => {
  const { raiz } = cenario(t);
  const tabela = join(raiz, "SKILLS.md");
  // a limpeza regrava SKILLS.md: uma pasta com o nome do .tmp faz essa regravação falhar
  const depois = () => { mkdirSync(`${tabela}.tmp`); throw new Error("falhou depois"); };
  let erro;
  try { trazerDoMotor(raiz, "lint", { depois }); } catch (e) { erro = e; }
  assert.ok(erro);
  assert.match(erro.message, /falhou depois/);
});

test("pastaSoComLog: só nome de skill do motor com LOGS.md/LEARNINGS.md", (t) => {
  const { raiz } = cenario(t, { workspace: { "Skills/entrevista/LOGS.md": "x\n", "Skills/outra/LOGS.md": "x\n", "Skills/lint/LOGS.md": "x\n", "Skills/lint/notas.md": "x\n" } });
  assert.equal(pastaSoComLog(raiz, "entrevista"), true);
  assert.equal(pastaSoComLog(raiz, "outra"), false);
  assert.equal(pastaSoComLog(raiz, "lint"), false);
  assert.equal(pastaSoComLog(raiz, "anotar"), false);
});
