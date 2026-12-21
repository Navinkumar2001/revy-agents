import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EMBUTIDAS, SKILLS_DA_ETAPA } from "./etapas.mjs";
import { procurarSkills, skillExiste, skillsQueFaltam } from "./esteira.mjs";
import { NOME_DO_PLUGIN, PASTA_SKILLS_DO_MOTOR, montarPluginDoMotor, temNoMotor } from "./skills-do-motor.mjs";
import { skillsDoSuperpowers } from "../claude-code/superpowers.mjs";

function pasta(t) {
  const p = mkdtempSync(join(tmpdir(), "skills-motor-"));
  t.after(() => rmSync(p, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  return p;
}
const ETAPAS = Object.keys(SKILLS_DA_ETAPA);

test("o motor traz toda skill da esteira que não é embutida nem do superpowers, com o name igual à pasta", () => {
  const superpowers = skillsDoSuperpowers();
  for (const etapa of ETAPAS) {
    for (const n of SKILLS_DA_ETAPA[etapa]) {
      if (EMBUTIDAS.includes(n) || superpowers.includes(n)) continue;
      assert.ok(temNoMotor(n), `${etapa}: ${n}`);
      assert.match(readFileSync(join(PASTA_SKILLS_DO_MOTOR, "skills", n, "SKILL.md"), "utf8"), new RegExp(`^name: ${n}$`, "m"), n);
    }
  }
  assert.ok(existsSync(join(PASTA_SKILLS_DO_MOTOR, "ORIGEM.md")));
});

test("a skill de terceiro leva a licença junto", () => {
  for (const n of readdirSync(join(PASTA_SKILLS_DO_MOTOR, "skills"))) {
    if (n === "research-skills-matt") continue;
    const dir = join(PASTA_SKILLS_DO_MOTOR, "skills", n);
    assert.ok(existsSync(join(dir, "LICENSE")) || existsSync(join(dir, "LICENSE.txt")), n);
  }
});

test("instalação nova (sem conta, kit nem plugin): nada falta, o que não é do superpowers vem do motor", (t) => {
  const home = pasta(t);
  for (const etapa of ETAPAS) {
    const { faltam, doMotor } = procurarSkills(etapa, { conta: "pessoal", home });
    assert.deepEqual(faltam, [], etapa);
    assert.ok(doMotor.every((n) => temNoMotor(n)), etapa);
    assert.deepEqual(skillsQueFaltam(etapa, { conta: "pessoal", home }), [], etapa);
  }
  assert.deepEqual(procurarSkills("grill", { conta: "pessoal", home }).doMotor, ["grilling", "research-skills-matt", "domain-modeling"]);
  assert.equal(skillExiste("grilling", { home }), true);
  assert.equal(skillExiste("grilling", { home, motor: null }), false, "motor: null olha só os lugares da pessoa");
});

test("a skill da conta vence a do motor: não vem do motor", (t) => {
  const home = pasta(t);
  mkdirSync(join(home, ".claude", "skills", "grilling"), { recursive: true });
  writeFileSync(join(home, ".claude", "skills", "grilling", "SKILL.md"), "# grilling\n");
  assert.deepEqual(procurarSkills("grill", { conta: "pessoal", home }).doMotor, ["research-skills-matt", "domain-modeling"]);
});

test("motor sem a skill (pasta errada): ela falta, como antes", (t) => {
  const home = pasta(t);
  const { faltam, doMotor } = procurarSkills("grill", { conta: "pessoal", home, motor: join(home, "nada") });
  assert.deepEqual(faltam, ["grilling", "research-skills-matt", "domain-modeling"]);
  assert.deepEqual(doMotor, []);
});

test("montarPluginDoMotor: plugin só com as pedidas; lista vazia apaga e devolve null", (t) => {
  const destino = join(pasta(t), "skills-do-motor");
  assert.equal(montarPluginDoMotor(["grilling", "ponytail"], destino), destino);
  assert.equal(JSON.parse(readFileSync(join(destino, ".claude-plugin", "plugin.json"), "utf8")).name, NOME_DO_PLUGIN);
  assert.deepEqual(readdirSync(join(destino, "skills")).sort(), ["grilling", "ponytail"]);
  assert.ok(existsSync(join(destino, "skills", "grilling", "LICENSE")));
  // Refeito na etapa seguinte: a que saiu da lista some.
  montarPluginDoMotor(["to-spec"], destino);
  assert.deepEqual(readdirSync(join(destino, "skills")), ["to-spec"]);
  assert.equal(montarPluginDoMotor([], destino), null);
  assert.equal(existsSync(destino), false);
});
