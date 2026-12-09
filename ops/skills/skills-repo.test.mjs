import { test } from "node:test";
import assert from "node:assert/strict";
import { lstatSync, readdirSync, readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { raizDoWorkspace } from "../comum/raizes.mjs";
import { nomeDeSkillDoMotor, SO_DO_WORKSPACE } from "./skills-do-motor.mjs";

const RAIZ = raizDoWorkspace();
const SKILLS = join(RAIZ, "Skills");
const nomes = readdirSync(SKILLS);
// Skills e arquivos de um cliente só: o teste roda no workspace que os tem e é pulado nos outros.
const so = (rel) => ({ skip: !existsSync(join(RAIZ, rel)) && `${rel} não existe neste workspace` });

test("Skills/ só tem pasta de verdade: symlink para o gustavo-kit quebra na VPS e o brain__ler o recusa", () => {
  for (const n of nomes) {
    const st = lstatSync(join(SKILLS, n));
    assert.ok(!st.isSymbolicLink(), `${n} é symlink`);
    assert.ok(st.isDirectory(), `${n} não é pasta`);
    if (!existsSync(join(SKILLS, n, "SKILL.md")) && nomeDeSkillDoMotor(n)
      && readdirSync(join(SKILLS, n)).every((i) => SO_DO_WORKSPACE.includes(i))) continue;
    assert.ok(existsSync(join(SKILLS, n, "SKILL.md")), `${n} sem SKILL.md`);
  }
});

test("nenhuma skill manda carregar research-skills-* nem rodar script Python", () => {
  for (const n of nomes) {
    if (!existsSync(join(SKILLS, n, "SKILL.md"))) continue;
    const texto = readFileSync(join(SKILLS, n, "SKILL.md"), "utf8");
    // Aprendizados datados podem contar a história; o que vale é Passos e o cabeçalho.
    const corpo = texto.split(/^## Aprendizados/m)[0];
    assert.ok(!/research-skills-/.test(corpo.replace(/Não carrego skill externa[^\n]*/g, "")), `${n} cita research-skills-*`);
    assert.ok(!/\.py\b/.test(corpo), `${n} cita script Python`);
  }
});

test("financeiro lê pelas tools pluggy__ e não por arquivo fora do workspace", so("Skills/financeiro/SKILL.md"), () => {
  const t = readFileSync(join(SKILLS, "financeiro", "SKILL.md"), "utf8");
  assert.match(t, /pluggy__fatura_Banco Exemplo/);
  assert.match(t, /pluggy__investimentos_xp/);
  assert.ok(!/~\/\.openclaw/.test(t.split(/^## Aprendizados/m)[0]));
});

test("rotina-trabalho: só leitura, Gmail trabalho, Gemini com transcrição e queda marcada", so("Skills/rotina-trabalho/SKILL.md"), () => {
  const t = readFileSync(join(SKILLS, "rotina-trabalho", "SKILL.md"), "utf8");
  const tools = /^tools:\s*(.+)$/m.exec(t)[1].split(",").map((s) => s.trim());
  assert.deepEqual(tools.sort(), ["calendar", "drive", "email", "github", "linear"]);
  for (const s of ["`trabalho`", "Notes by Gemini", "só resumo do Gemini", "AcmeLabs/repo-travado", "ATS workstream", "último dia útil"]) assert.ok(t.includes(s), `falta ${s}`);
  const ordem = ["Começar por", "Pra daily", "Calls", "Agenda", "PRs", "Linear"].map((s) => t.indexOf(s));
  assert.deepEqual([...ordem].sort((a, b) => a - b), ordem, "seções fora da ordem do spec");
});

test("rotina-trabalho: Doc pela tool de leitura do Docs, Drive ausente cai para o email, repo checado antes dos PRs", so("Skills/rotina-trabalho/SKILL.md"), () => {
  const t = readFileSync(join(SKILLS, "rotina-trabalho", "SKILL.md"), "utf8");
  assert.ok(t.includes("GOOGLEDOCS_GET_DOCUMENT_BY_ID"), "Doc tem de ser lido pela tool de leitura do Docs (download/export contam como escrita)");
  assert.ok(!/DOWNLOAD|EXPORT/.test(t), "download/export são escrita");
  assert.match(t, /Docs sem conexão[^\n]*só resumo do Gemini/);
  assert.match(t, /GITHUB_GET_A_REPOSITORY[^\n]*PRs indisponível/);
});

test("rotina-trabalho: link em tudo, assunto entre parênteses, só PRs do Gustavo, tools nomeadas e mensagem curta", so("Skills/rotina-trabalho/SKILL.md"), () => {
  const t = readFileSync(join(SKILLS, "rotina-trabalho", "SKILL.md"), "utf8");
  assert.match(t, /\[UTI-\d+\]\(url\) \([^)]+\)/, "exemplo de ticket com link e assunto entre parênteses");
  assert.match(t, /\[#\d+\]\(url\) \([^)]+\)/, "exemplo de PR com link e assunto entre parênteses");
  assert.match(t, /PR de outra pessoa que não pede nada a ele não entra/);
  assert.ok(!/outros:/.test(t), "o formato não lista PRs dos outros");
  for (const s of ["GMAIL_FETCH_EMAILS", "GOOGLECALENDAR_EVENTS_LIST_ALL_CALENDARS", "GITHUB_FIND_PULL_REQUESTS", "list_issues"]) assert.ok(t.includes(s), `falta a tool ${s}`);
  assert.match(t, /2\.500 caracteres/);
  const formato = /## Formato de saída\n```\n([\s\S]+?)```/.exec(t)[1];
  assert.ok(!formato.includes("—"), "sem travessão no formato");
});

test("mapa de rótulos em Resources/contas.md só cita rótulos do config", so("Resources/contas.md"), () => {
  const contas = JSON.parse(readFileSync(join(RAIZ, "config", "integracoes.json"), "utf8")).composio.contas.map((c) => c.rotulo);
  const linha = readFileSync(join(RAIZ, "Resources", "contas.md"), "utf8").split("\n").find((l) => l.includes("Rótulos do parâmetro"));
  const citados = [...linha.matchAll(/`([a-z0-9-]+)` =/g)].map((m) => m[1]);
  assert.ok(citados.length > 0);
  for (const r of citados) assert.ok(contas.includes(r), `rótulo ${r} não existe no config`);
});
