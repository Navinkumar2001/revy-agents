import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { barrarSkill, definirQuemUsa, lerQuemUsa, semAsSkills, skillDoCaminho, skillsForaDoAgente } from "./quem-usa.mjs";
import { contextoExtra } from "../agente/contexto.mjs";

const pasta = async (t) => { const r = await mkdtemp(join(tmpdir(), "quem-")); t.after(() => rm(r, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 })); return r; };
const INDICE = "| Skill | Quando |\n|---|---|\n| `ata` | ata |\n| `post` | post |\n";

test("skill sem entrada vale para todos; restrita só para a lista, e agente novo fica de fora", async (t) => {
  const raiz = await pasta(t);
  assert.deepEqual(skillsForaDoAgente(raiz, "qualquer"), []);
  definirQuemUsa(raiz, "post", ["posts"]);
  assert.deepEqual(skillsForaDoAgente(raiz, "posts"), []);
  assert.deepEqual(skillsForaDoAgente(raiz, "agente-criado-depois"), ["post"]);
  assert.deepEqual(skillsForaDoAgente(raiz, "revy"), ["post"]);
  definirQuemUsa(raiz, "post", null);
  assert.deepEqual(lerQuemUsa(raiz), {});
  assert.throws(() => definirQuemUsa(raiz, "../x", []), /inválida/);
});

test("o índice do prompt perde só a linha da skill de fora", async (t) => {
  const raiz = await pasta(t);
  await writeFile(join(raiz, "SKILLS.md"), INDICE);
  assert.match(semAsSkills(INDICE, ["post"]), /`ata`/);
  assert.doesNotMatch(semAsSkills(INDICE, ["post"]), /`post`/);
  const prompt = contextoExtra(raiz, { semSkills: ["post"] });
  assert.match(prompt, /`ata`/);
  assert.doesNotMatch(prompt, /`post`/);
});

test("o gancho barra ler e rodar a skill de fora, por qualquer caminho; o resto passa", async (t) => {
  const raiz = await pasta(t);
  definirQuemUsa(raiz, "post", ["posts"]);
  for (const [tool, params] of [["brain_ana__ler", { caminho: "Skills/post/SKILL.md" }], ["brain_ana__ler", { caminho: "Skills/ata/../post/SKILL.md" }], ["read", { path: "C:\\x\\Skills\\Post\\SKILL.md" }], ["read", { file_path: "../../Skills/post/casos.json" }], ["brain_ana__rodar", { skill: "post" }]]) {
    assert.equal(barrarSkill(raiz, "revy", tool, params)?.block, true, JSON.stringify(params));
    assert.equal(barrarSkill(raiz, "posts", tool, params), undefined);
  }
  assert.equal(barrarSkill(raiz, "revy", "brain_ana__ler", { caminho: "Skills/ata/SKILL.md" }), undefined);
  assert.equal(barrarSkill(raiz, "revy", "web_fetch", { path: "Skills/post" }), undefined);
  assert.equal(skillDoCaminho("Projects/x.md"), null);
});
