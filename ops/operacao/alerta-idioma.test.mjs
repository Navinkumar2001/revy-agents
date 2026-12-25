import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { alertaNoIdioma, EN } from "./alerta-idioma.mjs";

const en = (s) => alertaNoIdioma("en", s);

test("o alerta sai em inglês com os valores no lugar, e em português como sempre", () => {
  assert.equal(en("- timer parado: última rodada em 25/12, 12:00"), "- timer stopped: last run on 12/25, 12:00", "o dia na ordem do inglês");
  assert.equal(en("A config do cliente (config/cliente.json) tem um erro no campo repos: a trava dos repos só leitura está desligada."), "The settings file (config/cliente.json) has an error in the field repos: the read-only repo lock is off.");
  assert.equal(en("Backup noturno falhou: erro inesperado."), "Nightly backup failed: unexpected error.");
  assert.equal(alertaNoIdioma("pt", "Tudo de pé."), "Tudo de pé.");
  assert.equal(en("ENOENT: algo de programa"), "ENOENT: algo de programa");
});

test("toda frase da lista ainda existe no código que alerta", () => {
  const codigo = ["vigia.mjs", "backup.mjs", "deploy.mjs", "timer.mjs", "suite-noturna.mjs", "../agente/provedor.mjs", "../comum/cliente.mjs", "../empresa/git-sync.mjs"]
    .map((f) => readFileSync(new URL(f, import.meta.url), "utf8")).join("\n");
  for (const chave of Object.keys(EN)) {
    const pedacos = chave.replace(/^(erro|segredo|sem-push|conflito): /, "").split(/\{\d\}/).map((p) => p.replace(/^[\s:.,()]+|[\s:.,()]+$/g, "")).filter((p) => p.length > 8);
    for (const p of pedacos) assert.ok(codigo.includes(p) || p.startsWith("Timer: "), `sobrou na lista: ${p}`);
  }
});
