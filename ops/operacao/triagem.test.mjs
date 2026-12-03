import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { classificar, montarMarkdown, pecaDe, triar } from "./triagem.mjs";

test("classificar: só nomes de dono e cliente diferem vira so-nome", () => {
  assert.equal(classificar('const a = "gustavo-brain-painel";\n', 'const a = "vanusa-brain-painel";\n'), "so-nome");
  assert.equal(classificar("Oi Gustavo\n", "Oi Vanusa\n"), "so-nome");
});
test("classificar: diferença além do nome vira diferente", () => {
  assert.equal(classificar('const a = "gustavo"; const b = 1;\n', 'const a = "vanusa"; const b = 2;\n'), "diferente");
});
test("classificar: igual, só num lado, CRLF não conta", () => {
  assert.equal(classificar("x\r\n", "x\n"), "igual");
  assert.equal(classificar("x\n", null), "so-vanusa");
  assert.equal(classificar(null, "x\n"), "so-motor");
});
test("pecaDe: caminhos da spec caem na peça certa", () => {
  assert.equal(pecaDe("ops/whatsapp/canal.mjs"), "whatsapp");
  assert.equal(pecaDe("site/publico/pedidos.js"), "pedidos");
  assert.equal(pecaDe("ops/observabilidade/grafana/x.json"), "observabilidade");
  assert.equal(pecaDe("ops/evals/resultados/skills-2026-11-30.json"), "fora");
  assert.equal(pecaDe("ops/comum/util.mjs"), "sem-peca");
});
test("classificar: nome de serviço com prefixo do dono contra o genérico do motor vira so-nome", () => {
  assert.equal(classificar('restart("vanusa-brain-painel.service")\n', 'restart("brain-painel.service")\n'), "so-nome");
});
test("triar lista os arquivos do git dos dois lados", (t) => {
  // dois repos em pasta temporária (git init, commit): vanusa com ops/whatsapp/a.mjs, ops/comum/x.mjs ("Oi Vanusa"),
  // ops/comum/igual.mjs; motor com ops/comum/x.mjs ("Oi Gustavo"), ops/comum/igual.mjs, ops/operacao/deploy.mjs;
  // um arquivo fora do git no vanusa (ops/lixo.mjs) não aparece.
  const vanusa = repo("vanusa");
  const motor = repo("motor");
  t.after(() => {
    rmSync(vanusa, { recursive: true, force: true });
    rmSync(motor, { recursive: true, force: true });
  });
  mkdirSync(join(vanusa, "ops", "whatsapp"), { recursive: true });
  mkdirSync(join(vanusa, "ops", "comum"), { recursive: true });
  mkdirSync(join(motor, "ops", "comum"), { recursive: true });
  mkdirSync(join(motor, "ops", "operacao"), { recursive: true });
  writeFileSync(join(vanusa, "ops", "whatsapp", "a.mjs"), "a\n");
  writeFileSync(join(vanusa, "ops", "comum", "x.mjs"), "Oi Vanusa\n");
  writeFileSync(join(vanusa, "ops", "comum", "igual.mjs"), "igual\n");
  writeFileSync(join(motor, "ops", "comum", "x.mjs"), "Oi Gustavo\n");
  writeFileSync(join(motor, "ops", "comum", "igual.mjs"), "igual\n");
  writeFileSync(join(motor, "ops", "operacao", "deploy.mjs"), "deploy\n");
  commitar(vanusa);
  commitar(motor);
  // fora do git: escrito depois do commit, não aparece no ls-files
  writeFileSync(join(vanusa, "ops", "lixo.mjs"), "lixo\n");
  const r = triar(vanusa, motor);
  const de = (c) => r.find((x) => x.caminho === c);
  assert.deepEqual([de("ops/whatsapp/a.mjs").classe, de("ops/whatsapp/a.mjs").peca], ["so-vanusa", "whatsapp"]);
  assert.equal(de("ops/comum/x.mjs").classe, "so-nome");
  assert.equal(de("ops/comum/igual.mjs").classe, "igual");
  assert.equal(de("ops/operacao/deploy.mjs").classe, "so-motor");
  assert.equal(de("ops/lixo.mjs"), undefined);
});
test("triar lê o índice: arquivo em stage sem commit conta pelo conteúdo staged", (t) => {
  // um arquivo novo só no índice do vanusa aparece como so-vanusa (e não como igual); um arquivo dos dois
  // lados é comparado pelo conteúdo staged, não pelo HEAD.
  const vanusa = repo("vanusa");
  const motor = repo("motor");
  t.after(() => {
    rmSync(vanusa, { recursive: true, force: true });
    rmSync(motor, { recursive: true, force: true });
  });
  mkdirSync(join(vanusa, "ops", "comum"), { recursive: true });
  mkdirSync(join(motor, "ops", "comum"), { recursive: true });
  writeFileSync(join(motor, "ops", "comum", "x.mjs"), "Oi Gustavo\n");
  commitar(motor);
  writeFileSync(join(vanusa, "ops", "comum", "novo.mjs"), "novo\n");
  writeFileSync(join(vanusa, "ops", "comum", "x.mjs"), "Oi Vanusa\n");
  execFileSync("git", ["add", "-A"], { cwd: vanusa });
  const r = triar(vanusa, motor);
  const de = (c) => r.find((x) => x.caminho === c);
  assert.equal(de("ops/comum/novo.mjs").classe, "so-vanusa");
  assert.equal(de("ops/comum/x.mjs").classe, "so-nome");
});
test("markdown tem a contagem no topo, seção por peça e só classes que não são igual", () => {
  const md = montarMarkdown([
    { caminho: "ops/whatsapp/a.mjs", classe: "so-vanusa", peca: "whatsapp" },
    { caminho: "ops/comum/x.mjs", classe: "so-nome", peca: "sem-peca" },
    { caminho: "ops/comum/igual.mjs", classe: "igual", peca: "sem-peca" },
    { caminho: "ops/evals/resultados/r.json", classe: "so-motor", peca: "fora" },
  ]);
  const linha = (t) => md.split("\n").findIndex((l) => l.startsWith(t));
  assert.equal(md.split("\n")[2], "contagem: igual 1 · so-vanusa 1 · so-motor 1 · so-nome 1 · diferente 0");
  assert.ok(linha("## whatsapp") < linha("## sem-peca") && linha("## sem-peca") < linha("## fora"));
  assert.ok(md.includes("| ops/whatsapp/a.mjs | so-vanusa |"));
  assert.ok(md.includes("| ops/comum/x.mjs | so-nome |"));
  assert.ok(md.includes("| ops/evals/resultados/r.json | so-motor |"));
  assert.ok(!md.includes("igual.mjs"));
});

function repo(nome) {
  const r = mkdtempSync(join(tmpdir(), `triagem-${nome}-`));
  execFileSync("git", ["init", "-q", r]);
  return r;
}

function commitar(r) {
  execFileSync("git", ["add", "-A"], { cwd: r });
  execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", "-c", "commit.gpgsign=false", "commit", "-q", "-m", "primeiro"], { cwd: r });
}
