// As skills de fábrica em inglês: as mesmas sete, dentro do mesmo contrato, servidas só ao workspace em inglês.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { raizDoMotor } from "../comum/raizes.mjs";
import { corpoDaSecao, problemasDaSkill } from "./skills.mjs";
import { SKILLS_DO_MOTOR, arquivoDoMotor, indiceDeSkills, trazerDoMotor } from "./skills-do-motor.mjs";
import { exemplosDaPessoa } from "../../site/servidor/exemplos.mjs";

const pasta = (nome) => join(raizDoMotor(), nome);
function workspace(t, idioma) {
  const raiz = mkdtempSync(join(tmpdir(), "skills-en-")); t.after(() => rmSync(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  mkdirSync(join(raiz, "config")); mkdirSync(join(raiz, "Skills"));
  writeFileSync(join(raiz, "config", "cliente.json"), JSON.stringify({ idioma }));
  writeFileSync(join(raiz, "SKILLS.md"), "# SKILLS.md\n\n| Skill | When |\n|---|---|\n");
  return raiz;
}

test("cada skill em português tem a sua em inglês, com os mesmos arquivos e dentro do contrato", () => {
  assert.deepEqual(readdirSync(pasta("Skills-en")).sort(), Object.keys(SKILLS_DO_MOTOR).sort());
  for (const nome of Object.keys(SKILLS_DO_MOTOR)) {
    const ler = (p, a) => readFileSync(join(pasta(p), nome, a), "utf8");
    assert.deepEqual(readdirSync(join(pasta("Skills-en"), nome)), readdirSync(join(pasta("Skills"), nome)));
    for (const p of ["Skills", "Skills-en"]) assert.deepEqual(problemasDaSkill({ nome, conteudo: ler(p, "SKILL.md"), casos: JSON.parse(ler(p, "casos.json")) }).erros, [], `${p}/${nome}`);
    const campo = (t, c) => t.match(new RegExp(`^${c}: (.*)$`, "m"))?.[1];
    for (const c of ["name", "tools", "owner", "para"]) assert.equal(campo(ler("Skills-en", "SKILL.md"), c), campo(ler("Skills", "SKILL.md"), c), `${nome}: ${c}`);
    // Toda tool citada em português é citada em inglês.
    const tools = (p) => [...new Set(ler(p, "SKILL.md").match(/brain__\w+/g) ?? [])].sort();
    assert.deepEqual(tools("Skills-en"), tools("Skills"), nome);
  }
});

test("o workspace em inglês recebe as em inglês; o em português segue igual", (t) => {
  const en = workspace(t, "en"), pt = workspace(t, "pt");
  assert.match(readFileSync(arquivoDoMotor(en, "Skills/anotar/SKILL.md"), "utf8"), /^## When to use$/m);
  assert.match(readFileSync(arquivoDoMotor(pt, "Skills/anotar/SKILL.md"), "utf8"), /^## Quando usar$/m);
  assert.match(indiceDeSkills(en, readFileSync(join(en, "SKILLS.md"), "utf8")), /\| `anotar` \| "note this", "don't forget" \|/);
  assert.match(indiceDeSkills(pt, readFileSync(join(pt, "SKILLS.md"), "utf8")), /\| `anotar` \| "anota", "não esquece" \|/);
  trazerDoMotor(en, "lembretes");
  assert.match(readFileSync(join(en, "Skills", "lembretes", "SKILL.md"), "utf8"), /Reminder: <what>/);
  assert.match(readFileSync(join(en, "SKILLS.md"), "utf8"), /remind me tomorrow at 8/);
  assert.ok(exemplosDaPessoa(en, { dono: true }).some((e) => /dentist|assignment|report/.test(e.texto)));
});

test("a seção é achada pelo título em qualquer das línguas", () => {
  assert.equal(corpoDaSecao("## Lessons learned\nx\n## Other\ny", "Aprendizados").trim(), "x");
  assert.equal(corpoDaSecao("## Aprendizados\nx", "Aprendizados").trim(), "x");
  assert.equal(corpoDaSecao("## Outra\nx", "Aprendizados"), null);
});
