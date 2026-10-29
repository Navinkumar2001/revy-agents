import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ARQUIVOS_DO_CONTEXTO, contextoExtra } from "./contexto.mjs";

function pasta(t, arquivos) {
  const p = mkdtempSync(join(tmpdir(), "contexto-"));
  t.after(() => rmSync(p, { recursive: true, force: true }));
  for (const [nome, texto] of Object.entries(arquivos)) writeFileSync(join(p, nome), texto);
  return p;
}

test("o OpenClaw não injeta RULES, WORKSPACE, TOOLS e SKILLS: o contexto extra leva os quatro, nessa ordem", (t) => {
  assert.deepEqual(ARQUIVOS_DO_CONTEXTO, ["RULES.md", "WORKSPACE.md", "TOOLS.md", "SKILLS.md"]);
  const p = pasta(t, { "SKILLS.md": "| `fonte` | fato |\n", "RULES.md": "8. Não invento, e cito.\n", "WORKSPACE.md": "Spaces/ por cliente\n", "TOOLS.md": "`mcp:timesheet:timesheet__eu`\n" });
  const texto = contextoExtra(p);
  assert.ok(texto.indexOf("## RULES.md") < texto.indexOf("## WORKSPACE.md"));
  assert.ok(texto.indexOf("## WORKSPACE.md") < texto.indexOf("## TOOLS.md"));
  assert.ok(texto.indexOf("## TOOLS.md") < texto.indexOf("## SKILLS.md"));
  assert.match(texto, /mcp:timesheet:timesheet__eu/);
  assert.match(texto, /Não invento, e cito/);
  assert.match(texto, /Skills\/<nome>\/SKILL\.md/);
  // Em 26 out o "o que você pode fazer" abriu os 15 SKILL.md e gastou o teto do turno.
  assert.match(texto, /tabela do SKILLS\.md já basta/);
});

test("arquivo ausente fica de fora; pasta sem nenhum devolve vazio", (t) => {
  const p = pasta(t, { "SKILLS.md": "| `anotar` | anota |\n" });
  const texto = contextoExtra(p);
  assert.match(texto, /## SKILLS\.md/);
  assert.doesNotMatch(texto, /## RULES\.md/);
  assert.equal(contextoExtra(pasta(t, {})), "");
  assert.equal(contextoExtra(undefined), "");
});

test("arquivo grande é cortado com aviso, para não estourar o prompt", (t) => {
  const p = pasta(t, { "RULES.md": "x".repeat(20_000) });
  const texto = contextoExtra(p, { maxPorArquivo: 1000 });
  assert.ok(texto.length < 1500);
  assert.match(texto, /cortado: leia RULES\.md inteiro/);
});
