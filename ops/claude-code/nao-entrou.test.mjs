import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { causasDoQueNaoEntrou, fraseDoQueNaoEntrou, notaDoQueNaoEntrou, tecnicoDoQueNaoEntrou } from "./nao-entrou.mjs";
import { lint } from "../skills/lint.mjs";
import { traduzirMotivo } from "../../site/servidor/idioma.mjs";

const erroDe = (regra, extra = {}) => ({ regra, chave: `${regra}|a.md|x`, arquivo: "Projects/obra/a.md", linha: 3, mensagem: "x", ...extra });

test("toda causa tem frase sem termo técnico, nas duas línguas, e nada em português sobra no inglês", (t) => {
  const raiz = mkdtempSync(join(tmpdir(), "frases-")); t.after(() => rmSync(raiz, { recursive: true, force: true }));
  const regras = [...new Set(lint(raiz).categorias.filter((c) => c.nivel === "erro").map((c) => c.id))];
  const etapas = ["merge", "git lock", "detached HEAD", "out of memory", "skills:teste", "npm test", "npm ci", "node_modules"];
  const semMotivo = fraseDoQueNaoEntrou({ etapa: "git" });
  for (const p of [...regras.map((r) => ({ etapa: "lint", novos: [erroDe(r)] })), ...etapas.map((etapa) => ({ etapa }))]) {
    const pt = fraseDoQueNaoEntrou(p), en = traduzirMotivo("en", pt), nome = JSON.stringify(p);
    assert.notEqual(pt, semMotivo, `${nome}: tem motivo`); assert.match(pt, /^O que escrevi está guardado, mas ainda não entrou nos seus arquivos: /);
    for (const f of [pt, en]) assert.doesNotMatch(f, /lint|merge|brain|branch|commit|\bmain\b|junt|HEAD|npm|git\b/i, nome);
    assert.match(en, /^What I wrote is kept, but it isn't in your files yet: [A-Za-z' ]+\. I'll try again on the next message in this chat\.$/, nome);
    assert.notEqual(en.split(": ")[1].split(". ")[0], pt.split(": ")[1].split(". ")[0], nome);
  }
  assert.equal(traduzirMotivo("en", semMotivo), "What I wrote is kept, but it isn't in your files yet. I'll try again on the next message in this chat.");
});

test("a linha técnica cabe em qualquer idioma: etapa, arquivos e branch", () => {
  const novos = Array.from({ length: 12 }, (_, i) => erroDe("caminhos", { arquivo: `Projects/obra/${i}.md`, linha: i || null }));
  const pt = tecnicoDoQueNaoEntrou({ etapa: "lint", novos }, "claude/x-1");
  assert.match(pt, /^Detalhe técnico: lint: Projects\/obra\/0\.md, Projects\/obra\/1\.md:1, .* \(\+2\)\. O trabalho está na branch claude\/x-1\.$/);
  assert.match(traduzirMotivo("en", pt), /^Technical detail: lint: Projects\/obra\/0\.md, .* \(\+2\)\. The work is on branch claude\/x-1\.$/);
  assert.equal(tecnicoDoQueNaoEntrou({ etapa: "merge", arquivos: ["a.txt"] }, "b/c"), "Detalhe técnico: merge: a.txt. O trabalho está na branch b/c.");
});

test("a nota do agente só existe para o que ele conserta, e a causa é a chave do erro, não o número da linha", () => {
  assert.equal(notaDoQueNaoEntrou({ etapa: "merge", erro: "conflito" }), null); assert.equal(notaDoQueNaoEntrou({ etapa: "git lock", erro: "x" }), null);
  assert.match(notaDoQueNaoEntrou({ etapa: "npm test", erro: "npm test falhou:\n✖ x" }), /npm test falhou/);
  assert.match(notaDoQueNaoEntrou({ etapa: "lint", novos: [] }, 1), /fora do seu alcance/); assert.equal(notaDoQueNaoEntrou({ etapa: "lint", novos: [] }), null);
  assert.deepEqual(causasDoQueNaoEntrou({ etapa: "lint", novos: [erroDe("memoria")] }), ["memoria|a.md|x"]);
  assert.deepEqual(causasDoQueNaoEntrou({ etapa: "merge", arquivos: ["a.txt"] }), ["merge|a.txt"]); assert.deepEqual(causasDoQueNaoEntrou({}), ["check"]);
});
