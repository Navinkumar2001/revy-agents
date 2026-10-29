// scripts.test.mjs: fusão de scripts, scripts-cabecalho, scripts-sim, scripts-backup.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ambienteDoNivel3, argumentosDoNode, rodarCasos, rodarScript, scriptDaSkill, scriptsDoCabecalho } from "./scripts.mjs";

// ---- scripts ----
function raizCom(decl, codigo, skill = "demo", acao = "a") {
  const raiz = mkdtempSync(join(tmpdir(), "raiz-"));
  mkdirSync(join(raiz, "Skills", skill, "scripts"), { recursive: true });
  writeFileSync(join(raiz, "Skills", skill, "SKILL.md"), `---\nname: ${skill}\nscripts: ${JSON.stringify(decl)}\n---\n`);
  writeFileSync(join(raiz, "Skills", skill, "scripts", `${acao}.mjs`), `const { entrada, ponte, responder } = await import(process.argv[2]);\n${codigo}\n`);
  return raiz;
}
const roda = (raiz, extra = {}) => rodarScript(raiz, { skill: "demo", acao: "a", entrada: { x: 2 }, tempoMs: 10_000, ...extra });
const n1 = [{ acao: "a", nivel: 1 }];

test("nível 1: caminho feliz", async () => {
  const r = await roda(raizCom(n1, "const e = await entrada(); responder({ dobro: e.x * 2 });"));
  assert.equal(r.ok, true);
  assert.deepEqual(r.saida, { dobro: 4 });
});

test("scriptDaSkill valida nomes, skill, ação e arquivo", () => {
  const raiz = raizCom(n1, "");
  assert.equal(scriptDaSkill(raiz, "demo", "a").nivel, 1);
  assert.throws(() => scriptDaSkill(raiz, "../x", "a"), /skill inválido/);
  assert.throws(() => scriptDaSkill(raiz, "demo", "../a"), /ação inválido/);
  assert.throws(() => scriptDaSkill(raiz, "nada", "a"), /Skill inexistente/);
  assert.throws(() => scriptDaSkill(raiz, "demo", "b"), /não declara/);
  const sem = raizCom([{ acao: "b", nivel: 1 }], "");
  assert.throws(() => scriptDaSkill(sem, "demo", "b"), /ausente/);
});

test("argumentos: níveis 1 e 2 isolados, nível 3 sem permissão", () => {
  const def = { arquivo: "/s/Skills/d/scripts/a.mjs", nivel: 1 };
  const a = argumentosDoNode(def, { tmp: "/t", ponte: "/o/p.mjs" });
  assert.ok(a.includes("--permission") && a.includes("--allow-fs-read=/s/Skills/d") && a.includes("--allow-fs-read=/o/p.mjs") && a.includes("--allow-fs-write=/t"));
  assert.ok(!a.some((x) => /child-process|worker|addons/.test(x)));
  assert.ok(!argumentosDoNode({ ...def, nivel: 3 }, { tmp: "/t", ponte: "/o/p.mjs" }).includes("--permission"));
});

test("nível 1 não lê arquivo fora da pasta", async () => {
  for (const alvo of [join(process.cwd(), "package.json"), "/etc/hosts"]) {
    const r = await roda(raizCom(n1, `const fs = await import("node:fs"); await entrada(); responder({ t: fs.readFileSync(${JSON.stringify(alvo)}, "utf8").length });`));
    assert.equal(r.ok, false, alvo);
    assert.match(r.erro, /código/);
  }
});

test("nível 1 não cria processo filho", async () => {
  const r = await roda(raizCom(n1, `const cp = await import("node:child_process"); await entrada(); responder({ o: cp.execSync("echo oi").toString() });`));
  assert.equal(r.ok, false);
});

test("tempo esgotado mata o script", async () => {
  const r = await roda(raizCom(n1, "await entrada(); setInterval(() => {}, 1000);"), { tempoMs: 500 });
  assert.equal(r.ok, false);
  assert.equal(r.erro, "tempo esgotado");
});

test("saída que não é JSON", async () => {
  const r = await roda(raizCom(n1, `await entrada(); console.log("oi");`));
  assert.deepEqual([r.ok, r.erro], [false, "saída não é JSON"]);
});

test("ambiente sem segredo no nível 1", async () => {
  process.env.SEGREDO_TESTE = "1";
  const r = await roda(raizCom(n1, "await entrada(); responder(Object.keys(process.env));"));
  // O Windows injeta variáveis do sistema no filho (PATH, SYSTEMROOT...), mas o ambiente do servidor não passa.
  assert.ok(!r.saida.includes("SEGREDO_TESTE"));
  assert.ok(!r.saida.some((k) => /TOKEN|SECRET|API_KEY/.test(k)));
});

test("nível 2: tool declarada passa, não declarada recebe erro", async () => {
  const decl = [{ acao: "a", nivel: 2, tools: ["boa"] }];
  const codigo = `await entrada();
const a = await ponte("boa", { k: 1 });
let erro = null; try { await ponte("ruim", {}); } catch (e) { erro = e.message; }
responder({ a, erro });`;
  const chamadas = [];
  const r = await roda(raizCom(decl, codigo), { ponte: async (tool, params) => { chamadas.push(tool); return { eco: params }; } });
  assert.equal(r.ok, true);
  assert.deepEqual(r.saida.a, { eco: { k: 1 } });
  assert.match(r.saida.erro, /não declarada/);
  assert.deepEqual(chamadas, ["boa"]);
});

test("nível 1: ponte recusada", async () => {
  const chamadas = [];
  const r = await roda(raizCom(n1, `await entrada(); try { await ponte("boa", {}); responder("passou"); } catch (e) { responder(e.message); }`), { ponte: async (t) => chamadas.push(t) });
  assert.match(r.saida, /não tem ponte/);
  assert.equal(chamadas.length, 0);
});

test("nível 1: o preload fecha as portas que a varredura de texto não vê", async () => {
  const tentativas = {
    rede: `globalThis["fe" + "tch"]`,
    interno: `(() => { try { return process.getBuiltinModule("node:" + "net"); } catch { return undefined; } })()`,
    argv: `(() => { try { process.argv[2] = "node:net"; } catch {} return process.argv[2].startsWith("file:") ? undefined : 1; })()`,
    codigo: `(() => { try { return [].constructor.constructor("return 1")(); } catch { return undefined; } })()`,
  };
  for (const [nome, expr] of Object.entries(tentativas)) {
    const r = await roda(raizCom(n1, `await entrada(); responder({ v: typeof (${expr}) });`));
    assert.deepEqual(r.saida, { v: "undefined" }, nome);
  }
});

test("rodarCasos: a skill de exemplo fechamento-mes passa nos próprios casos", async () => {
  const repo = fileURLToPath(new URL("../..", import.meta.url));
  const casos = readFileSync(join(repo, "Skills/fechamento-mes/scripts/calcular.casos.json"), "utf8");
  assert.deepEqual(await rodarCasos(repo, { skill: "fechamento-mes", acao: "calcular", casos, tempoMs: 30_000 }), { ok: true, saida: "" });
});

test("rodarCasos: nível 1 aponta o caso que falhou e confere erro por trecho", async () => {
  const raiz = raizCom(n1, "const e = await entrada(); if (e.x < 0) throw new Error('negativo'); responder({ dobro: e.x * 2 });");
  const casos = [
    { nome: "certo", entrada: { x: 2 }, saida: { dobro: 4 } },
    { nome: "errado", entrada: { x: 3 }, saida: { dobro: 7 } },
    { nome: "falha", entrada: { x: -1 }, erro: "negativo" },
    { nome: "falha sem acontecer", entrada: { x: 1 }, erro: "negativo" },
  ];
  const r = await rodarCasos(raiz, { skill: "demo", acao: "a", casos, tempoMs: 20_000 });
  assert.equal(r.ok, false);
  assert.match(r.saida, /errado: esperava \{"dobro":7\}, recebeu \{"dobro":6\}/);
  assert.match(r.saida, /falha sem acontecer: esperava erro/);
  assert.doesNotMatch(r.saida, /certo:|falha:/);
  assert.equal((await rodarCasos(raiz, { skill: "demo", acao: "a", casos: "[]" })).ok, false);
});

test("rodarCasos: nível 2 usa a ponte falsa do caso e recusa as outras tools", async () => {
  const decl = [{ acao: "a", nivel: 2, tools: ["horas", "outra"] }];
  const codigo = `await entrada();
const h = await ponte("horas", {});
let erro = null; try { await ponte("outra", {}); } catch (e) { erro = e.message; }
responder({ h, recusou: !!erro });`;
  const raiz = raizCom(decl, codigo);
  const casos = [{ nome: "ponte", entrada: {}, ponte: { horas: { total: 8 } }, saida: { h: { total: 8 }, recusou: true } }];
  assert.deepEqual(await rodarCasos(raiz, { skill: "demo", acao: "a", casos, tempoMs: 20_000 }), { ok: true, saida: "" });
});

test("rodarCasos: com codigo, testa numa cópia e declara o script", async () => {
  const raiz = mkdtempSync(join(tmpdir(), "raiz-"));
  mkdirSync(join(raiz, "Skills", "demo"), { recursive: true });
  writeFileSync(join(raiz, "Skills", "demo", "SKILL.md"), "---\nname: demo\n---\n");
  const codigo = "const { entrada, responder } = await import(process.argv[2]);\nresponder((await entrada()).x + 1);\n";
  const r = await rodarCasos(raiz, { skill: "demo", acao: "a", nivel: 1, codigo, casos: [{ nome: "soma", entrada: { x: 1 }, saida: 2 }], tempoMs: 20_000 });
  assert.deepEqual(r, { ok: true, saida: "" });
  assert.equal(readFileSync(join(raiz, "Skills", "demo", "SKILL.md"), "utf8"), "---\nname: demo\n---\n");
});

test("nível 3: recebe só o ambiente do sistema e as chaves declaradas", () => {
  const env = { Path: "C:\bin", SystemRoot: "C:\Windows", RD_TOKEN: "x", OPENCODE_API_KEY: "y", COMPOSIO_API_KEY: "z" };
  assert.deepEqual(ambienteDoNivel3(["RD_TOKEN"], env), { Path: "C:\bin", SystemRoot: "C:\Windows", RD_TOKEN: "x" });
  assert.deepEqual(Object.keys(ambienteDoNivel3([], env)), ["Path", "SystemRoot"]);
});

// ---- scripts-cabecalho ----
const md = (linha) => `---\nname: x\n${linha}\n---\n# x\n`;

test("sem linha scripts devolve lista vazia", () => {
  assert.deepEqual(scriptsDoCabecalho(md("tools: nenhuma")), []);
  assert.deepEqual(scriptsDoCabecalho("# sem frontmatter"), []);
});

test("lê e completa os campos opcionais", () => {
  assert.deepEqual(scriptsDoCabecalho(md('scripts: [{"acao":"calcular","nivel":1},{"acao":"buscar","nivel":2,"tools":["timesheet_horas"]}]')), [
    { acao: "calcular", nivel: 1, dominios: [], tools: [], chaves: [], grava: [] },
    { acao: "buscar", nivel: 2, dominios: [], tools: ["timesheet_horas"], chaves: [], grava: [] },
  ]);
});

test("nível 3 declara as chaves que recebe, ordenadas e sem repetir", () => {
  assert.deepEqual(scriptsDoCabecalho(md('scripts: [{"acao":"subir","nivel":3,"chaves":["RD_TOKEN","AWS_KEY","RD_TOKEN"]}]'))[0].chaves, ["AWS_KEY", "RD_TOKEN"]);
});

test("recusa o que foge do contrato", () => {
  for (const ruim of [
    "scripts: calcular",
    "scripts: []",
    'scripts: [{"acao":"Calcular","nivel":1}]',
    'scripts: [{"acao":"a","nivel":4}]',
    'scripts: [{"acao":"a","nivel":1},{"acao":"a","nivel":2}]',
    'scripts: [{"acao":"a","nivel":1,"tools":["x"]}]',
    'scripts: [{"acao":"a","nivel":2,"shell":true}]',
    'scripts: [{"acao":"a","nivel":2,"chaves":["RD_TOKEN"]}]',
    'scripts: [{"acao":"a","nivel":3,"chaves":["rd-token"]}]',
  ]) assert.throws(() => scriptsDoCabecalho(md(ruim)), undefined, ruim);
});
