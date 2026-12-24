import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { nodeDaHome, sondarSandbox, tirarSobrasDaCaixa } from "./sandbox.mjs";

test("há caixa só no Linux em que o bwrap sobe de verdade e o socat existe", () => {
  const com = (respostas) => { const vistos = []; const r = sondarSandbox({ plataforma: "linux", rodar: (bin) => { vistos.push(bin); return respostas[bin]; } }); return [r, vistos]; };
  assert.deepEqual(com({ socat: { status: 0 }, bwrap: { status: 0 } }), [true, ["socat", "bwrap"]]);
  assert.equal(com({ socat: { status: 0 }, bwrap: { status: 1 } })[0], false, "contêiner que recusa o namespace");
  assert.equal(com({ socat: { status: null, error: new Error("ENOENT") }, bwrap: { status: 0 } })[0], false);
  for (const plataforma of ["win32", "darwin"]) assert.equal(sondarSandbox({ plataforma, rodar: () => { throw new Error("não roda"); } }), false);
  assert.equal(sondarSandbox({ plataforma: "linux", rodar: () => { throw new Error("quebrou"); } }), false);
});

test("node dentro da home: só a pasta da versão volta a aparecer na caixa, nunca uma pasta maior", (t) => {
  const casa = mkdtempSync(join(tmpdir(), "casa-")); t.after(() => rmSync(casa, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  const por = (rel) => { const f = join(casa, rel); mkdirSync(join(f, ".."), { recursive: true }); writeFileSync(f, ""); return nodeDaHome({ node: f, casa }); };
  assert.ok(por(".nvm/versions/node/v24.1.0/bin/node").endsWith("v24.1.0"));
  for (const rel of ["bin/node", ".local/bin/node", "node"]) assert.equal(por(rel), null, rel);
  assert.equal(nodeDaHome({ node: process.execPath, casa }), null, "fora da home: nada a reabrir");
  assert.equal(nodeDaHome({ node: join(casa, "nao-tem/bin/node"), casa }), null);
});

test("sobra da caixa: sai o que ela criou, fica o que o git já tem, o que tem conteúdo e o que é do agente", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "sobras-")); t.after(() => rmSync(cwd, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  const por = (nome, texto = "") => writeFileSync(join(cwd, nome), texto);
  const rascunho = () => { mkdirSync(join(cwd, ".claude/.cc-writes/x"), { recursive: true }); por(".claude/.cc-writes/x/y", "meio escrito"); por(".claude/loop.md"); mkdirSync(join(cwd, ".claude/agents")); };
  for (const n of ["HEAD", ".bashrc", ".gitmodules", ".nojekyll", ".profile"]) por(n);
  for (const n of ["refs", "objects", "hooks"]) mkdirSync(join(cwd, n));
  por("hooks/meu.js"); por(".mcp.json", "{}"); por(".git.claude-sandbox-quarantine-c4e60b7893dc", "x"); por("notas.claude-sandbox-quarantine-c4e60b7893dc", "do agente"); rascunho();
  tirarSobrasDaCaixa(cwd, [".profile"]);
  assert.deepEqual(readdirSync(cwd).sort(), [".mcp.json", ".nojekyll", ".profile", "hooks", "notas.claude-sandbox-quarantine-c4e60b7893dc"]);
  rascunho(); por(".claude/settings.json", "{}"); por(".claude/launch.json"); // o .claude que já existia fica, sem o que é dela
  tirarSobrasDaCaixa(cwd, [".profile", ".claude/launch.json"]);
  assert.deepEqual(readdirSync(join(cwd, ".claude")).sort(), ["launch.json", "settings.json"]);
  tirarSobrasDaCaixa(join(cwd, "sumiu")); // não derruba o turno
});
