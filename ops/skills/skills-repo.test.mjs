import { test } from "node:test";
import assert from "node:assert/strict";
import { lstatSync, readdirSync, readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const SKILLS = join(RAIZ, "Skills");
const nomes = readdirSync(SKILLS);

test("Skills/ só tem pasta de verdade: symlink para o gustavo-kit quebra na VPS e o brain__ler o recusa", () => {
  for (const n of nomes) {
    const st = lstatSync(join(SKILLS, n));
    assert.ok(!st.isSymbolicLink(), `${n} é symlink`);
    assert.ok(st.isDirectory(), `${n} não é pasta`);
    assert.ok(existsSync(join(SKILLS, n, "SKILL.md")), `${n} sem SKILL.md`);
  }
});

test("nenhuma skill manda carregar research-skills-* nem rodar script Python", () => {
  for (const n of nomes) {
    const texto = readFileSync(join(SKILLS, n, "SKILL.md"), "utf8");
    // Aprendizados datados podem contar a história; o que vale é Passos e o cabeçalho.
    const corpo = texto.split(/^## Aprendizados/m)[0];
    assert.ok(!/research-skills-/.test(corpo.replace(/Não carrego skill externa[^\n]*/g, "")), `${n} cita research-skills-*`);
    assert.ok(!/\.py\b/.test(corpo), `${n} cita script Python`);
  }
});

test("financeiro lê pelas tools pluggy__ e não por arquivo fora do workspace", () => {
  const t = readFileSync(join(SKILLS, "financeiro", "SKILL.md"), "utf8");
  assert.match(t, /pluggy__fatura_Banco Exemplo/);
  assert.match(t, /pluggy__investimentos_xp/);
  assert.ok(!/~\/\.openclaw/.test(t.split(/^## Aprendizados/m)[0]));
});
