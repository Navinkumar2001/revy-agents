import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { podeGravar, porQueNao } from "./so-na-pasta.mjs";

const HOOK = fileURLToPath(new URL("./so-na-pasta-hook.mjs", import.meta.url));
const montar = () => {
  const raiz = mkdtempSync(join(tmpdir(), "so-na-pasta-")), pasta = join(raiz, "7");
  mkdirSync(join(pasta, "skills-do-motor"), { recursive: true });
  mkdirSync(join(raiz, "70"));
  mkdirSync(join(raiz, "repo"));
  return { raiz, pasta };
};

test("grava só dentro da pasta do card", () => {
  const { raiz, pasta } = montar();
  for (const p of ["spec.md", "novo/a/b.md"]) assert.equal(podeGravar(pasta, join(pasta, p)), true, p);
  for (const p of [pasta, join(raiz, "x.md"), join(raiz, "70", "x.md"), `${pasta}/../repo/x.js`, "spec.md", "", null, join(pasta, "skills-do-motor", "x", "SKILL.md"), join(pasta, "SKILLS-DO-MOTOR", "x"),
    join(pasta, ".claude", "settings.json"), join(pasta, ".git", "config"), join(pasta, "spec.md:oculto"), `${pasta}\0/x`]) assert.equal(podeGravar(pasta, p), false, String(p));
  assert.equal(podeGravar(null, join(pasta, "spec.md")), false);
});

// O pedido do Dev chama de "Anexos do dono" o que está em anexos/: só o motor grava lá.
test("a pasta dos anexos do dono não é da etapa, nem com outro jeito de escrever o nome", () => {
  const { pasta } = montar();
  const negados = ["anexos/x.md", "ANEXOS/x.md", "anexos", "anexo\u017f/x.md", "anexos./x.md", "anexos /x.md", "a/../anexos/x.md"];
  for (const p of negados) assert.equal(podeGravar(pasta, `${pasta}/${p}`), false, `sem a pasta: ${p}`);
  mkdirSync(join(pasta, "anexos"));
  for (const p of negados) assert.equal(podeGravar(pasta, `${pasta}/${p}`), false, p);
  for (const p of ["anexos.md", "notas/anexos.md"]) assert.equal(podeGravar(pasta, join(pasta, p)), true, p);
});

test("atalho dentro da pasta não leva para fora", () => {
  const { raiz, pasta } = montar();
  symlinkSync(join(raiz, "repo"), join(pasta, "fora"), "junction");
  assert.equal(podeGravar(pasta, join(pasta, "fora", "x.js")), false);
  assert.equal(podeGravar(pasta, join(pasta, "fora", "novo", "x.js")), false);
});

test("o hook nega terminal, rede, MCP e gravação fora; deixa ler e gravar na pasta", () => {
  const { raiz, pasta } = montar();
  writeFileSync(join(pasta, "spec.md"), "x");
  const rodar = (entrada, args = ["--pasta", pasta]) => spawnSync(process.execPath, [HOOK, ...args], { input: typeof entrada === "string" ? entrada : JSON.stringify(entrada), encoding: "utf8" }).status;
  const dentro = { tool_name: "Write", tool_input: { file_path: join(pasta, "spec.md") } };
  assert.equal(rodar(dentro), 0);
  assert.equal(rodar({ tool_name: "Read", tool_input: { file_path: join(raiz, "repo", "a") } }), 0);
  for (const t of ["Bash", "PowerShell", "NotebookEdit", "WebFetch", "Monitor", "mcp__x__y", undefined]) { assert.equal(rodar({ tool_name: t, tool_input: {} }), 2, String(t)); assert.ok(porQueNao(pasta, t, {})); }
  assert.equal(rodar({ tool_name: "Edit", agent_id: "a1", tool_input: { file_path: join(raiz, "repo", "a") } }), 2);
  assert.equal(rodar("{"), 2);
  assert.equal(rodar(dentro, []), 2);
});
