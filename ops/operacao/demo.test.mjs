// O seeder da demo num workspace temporário nascido do molde, com o Postgres de teste (sem BRAIN_DB_URL_TESTE, pula).
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lerAgentes } from "../agente/agentes.mjs";
import { lerCrons } from "../aprovacao/crons.mjs";
import { moduloLigado } from "../comum/cliente.mjs";
import { raizDoMotor } from "../comum/raizes.mjs";
import { salvar } from "../empresa/conversas.mjs";
import { listarProjetos } from "../empresa/projetos.mjs";
import { lerPessoas } from "../pessoas/pessoa.mjs";
import { bancoDeTeste, semBanco } from "../testes/banco-teste.mjs";
import { lerConteudo } from "./demo-conteudo.mjs";
import { principal, semearDemo } from "./demo.mjs";
import { copiarModelo, registrarDono } from "./instalar-workspace.mjs";

const HORA = 3_600_000;
const AGORA = Date.UTC(2027, 2, 10, 15);

function workspace(t, dono = "marina") {
  const raiz = mkdtempSync(join(tmpdir(), "demo-"));
  t.after(() => rmSync(raiz, { recursive: true, force: true }));
  copiarModelo(raiz);
  registrarDono(raiz, dono);
  return raiz;
}
const arvore = (raiz) => readdirSync(raiz, { recursive: true, withFileTypes: true }).filter((e) => e.isFile())
  .map((e) => join(e.parentPath, e.name)).sort().map((c) => [c, readFileSync(c, "utf8")]);
const contar = async (banco, de) => Number((await banco.consultar(`select count(*) as n from ${de}`)).rows[0].n);
const contagens = { pessoas: 3, agentes: 2, projetos: 2, rotinas: 3, propostas: 2, conversas: 6 };

test("semeia a história inteira", { skip: semBanco }, async (t) => {
  const raiz = workspace(t), banco = await bancoDeTeste(t, { migrado: true });
  assert.deepEqual(await semearDemo(raiz, { banco, agora: AGORA, git: false }), contagens);
  const pessoas = lerPessoas(raiz);
  assert.equal(pessoas.marina.nome, "Marina Duarte");
  assert.equal(pessoas.marina.dono, true);
  assert.equal(pessoas.lucas.nome, "Lucas Prado");
  assert.ok(existsSync(join(raiz, "privado", "bia")), "colaborador ganha a área privada");
  assert.deepEqual(Object.keys(lerAgentes(raiz)).sort(), ["atendimento", "financeiro", "revy"]);
  assert.deepEqual(listarProjetos(raiz).map((p) => p.slug).sort(), ["fechamento-do-mes", "padaria-sao-jorge"]);
  assert.ok(moduloLigado("rotinas", raiz) && moduloLigado("pessoas", raiz));
  assert.equal(await contar(banco, "conversas"), 6);
  assert.equal(await contar(banco, "gastos"), 6);
  assert.equal(await contar(banco, "propostas where estado = 'pendente'"), 2);
  assert.match(readFileSync(join(raiz, "USER.md"), "utf8"), /Duarte Contabilidade/);
  assert.equal(JSON.parse(readFileSync(join(raiz, "config", "demo.json"), "utf8")).semeadaEm, new Date(AGORA).toISOString());
});

test("a memória entra com a data de quando o fato foi contado", { skip: semBanco }, async (t) => {
  const raiz = workspace(t), banco = await bancoDeTeste(t, { migrado: true });
  await semearDemo(raiz, { banco, agora: AGORA, git: false });
  const memoria = readFileSync(join(raiz, "MEMORY.md"), "utf8");
  assert.match(memoria, /^- 2027-02-27.*primeiro lembrete com 5 dias.*\(via @marina\)/m);
  assert.match(readFileSync(join(raiz, "Projects", "padaria-sao-jorge", "MEMORY.md"), "utf8"), /^- 2027-03-04 \[decisão.*filial/m);
});

test("conversas e gastos ficam na hora certa, a mais recente primeiro", { skip: semBanco }, async (t) => {
  const raiz = workspace(t), banco = await bancoDeTeste(t, { migrado: true });
  await semearDemo(raiz, { banco, agora: AGORA, git: false });
  const esperado = lerConteudo().conversas.toSorted((a, b) => a.horasAtras - b.horasAtras).map((c) => [c.id, AGORA - c.horasAtras * HORA]);
  const { rows } = await banco.consultar("select c.id, c.atualizada, g.criado from conversas c join gastos g on g.conversa = c.id order by c.atualizada desc");
  assert.deepEqual(rows.map((r) => [r.id, r.atualizada.getTime()]), esperado);
  assert.deepEqual(rows.map((r) => [r.id, r.criado.getTime()]), esperado);
});

test("as rotinas saem aprovadas pela dona, no formato que o timer lê", { skip: semBanco }, async (t) => {
  const raiz = workspace(t), banco = await bancoDeTeste(t, { migrado: true });
  await semearDemo(raiz, { banco, agora: AGORA, git: false });
  const crons = lerCrons(raiz);
  assert.deepEqual(crons.map((c) => c.horario), ["0 8 * * 1-5", "0 9 * * 1", "0 17 * * 1-5"]);
  for (const c of crons) { assert.ok(c.versao, c.nome); assert.equal(c.aprovadoPor, "marina"); assert.equal(c.pessoa, "marina"); }
});

test("workspace de outra pessoa: recusa e não muda nada", async (t) => {
  const raiz = workspace(t, "ana"), antes = arvore(raiz);
  await assert.rejects(semearDemo(raiz, { banco: { consultar: async () => ({ rows: [] }) }, git: false }), { message: "Este workspace não é de demonstração: o dono é ana, e a demo é da marina." });
  assert.deepEqual(arvore(raiz), antes);
});

test("workspace que não é instalação local (VPS): recusa e não muda nada", async (t) => {
  const raiz = workspace(t), arquivo = join(raiz, "config", "cliente.json");
  writeFileSync(arquivo, JSON.stringify({ ...JSON.parse(readFileSync(arquivo, "utf8")), local: false }));
  const antes = arvore(raiz);
  await assert.rejects(semearDemo(raiz, { banco: { consultar: async () => ({ rows: [] }) }, git: false }), /só roda numa instalação local/);
  assert.deepEqual(arvore(raiz), antes);
});

test("marina de verdade, com conversa dela: recusa e não muda nada", { skip: semBanco }, async (t) => {
  const raiz = workspace(t), banco = await bancoDeTeste(t, { migrado: true });
  await salvar(banco, "marina", { id: "11111111-1111-4111-8111-111111111111", titulo: "Minha", mensagens: [{ role: "user", texto: "oi" }] });
  const antes = arvore(raiz);
  await assert.rejects(semearDemo(raiz, { banco, git: false }), /já tem conversas que não são da demo/);
  assert.deepEqual(arvore(raiz), antes);
  assert.equal(await contar(banco, "conversas"), 1);
});

test("banco fora do ar: recusa antes de escrever", async (t) => {
  const raiz = workspace(t), antes = arvore(raiz);
  const banco = { consultar: async () => { throw Object.assign(new Error("Banco fora do ar. Avise o dono."), { status: 503 }); } };
  await assert.rejects(semearDemo(raiz, { banco, git: false }), { status: 503 });
  assert.deepEqual(arvore(raiz), antes);
});

test("duas vezes: a segunda recusa e nada se duplica", { skip: semBanco }, async (t) => {
  const raiz = workspace(t), banco = await bancoDeTeste(t, { migrado: true });
  await semearDemo(raiz, { banco, agora: AGORA, git: false });
  const antes = arvore(raiz);
  await assert.rejects(semearDemo(raiz, { banco, agora: AGORA, git: false }), { message: "A demo já foi semeada neste workspace." });
  assert.deepEqual(arvore(raiz), antes);
  assert.equal(await contar(banco, "conversas"), 6);
});

test("parou no meio: rodar de novo termina sem duplicar", { skip: semBanco }, async (t) => {
  const raiz = workspace(t), banco = await bancoDeTeste(t, { migrado: true });
  let gastos = 0;
  const cai = { ...banco, consultar: (sql, v) => (/insert into gastos/.test(sql) && ++gastos === 3 ? Promise.reject(new Error("caiu")) : banco.consultar(sql, v)) };
  await assert.rejects(semearDemo(raiz, { banco: cai, agora: AGORA, git: false }), /caiu/);
  assert.ok(!existsSync(join(raiz, "config", "demo.json")));
  assert.deepEqual(await semearDemo(raiz, { banco, agora: AGORA, git: false }), contagens);
  assert.equal(Object.keys(lerAgentes(raiz)).length, 3);
  assert.equal(listarProjetos(raiz).length, 2);
  assert.equal(lerCrons(raiz).length, 3);
  assert.equal(await contar(banco, "gastos"), 6);
  assert.equal(await contar(banco, "propostas where estado = 'pendente'"), 2);
  assert.equal(readFileSync(join(raiz, "MEMORY.md"), "utf8").match(/primeiro lembrete com 5 dias/g).length, 1);
});

test("com git, a história vira um commit só", { skip: semBanco }, async (t) => {
  const raiz = workspace(t), banco = await bancoDeTeste(t, { migrado: true });
  const git = (...args) => spawnSync("git", args, { cwd: raiz, encoding: "utf8" });
  git("init", "-q"); git("config", "user.name", "Marina"); git("config", "user.email", "marina@exemplo.com.br");
  git("add", "-A"); git("commit", "-q", "-m", "Create the workspace");
  await semearDemo(raiz, { banco, agora: AGORA });
  assert.deepEqual(git("log", "--format=%s").stdout.trim().split("\n"), ["Seed demo workspace", "Create the workspace"]);
  assert.equal(git("status", "--porcelain").stdout, "");
});

// ---- linha de comando ----

async function rodarCli(argv, dep = {}) {
  const saida = [], erros = [];
  const codigo = await principal(argv, { log: (l) => saida.push(l), erro: (l) => erros.push(l), ...dep });
  return { codigo, saida: saida.join("\n"), erros: erros.join("\n") };
}

test("sem --workspace, vazio ou com opção desconhecida: diz o uso e sai com 2", async () => {
  for (const argv of [[], ["--workspace", " "], ["--workspace"], ["--outra"]]) {
    const r = await rodarCli(argv);
    assert.equal(r.codigo, 2, JSON.stringify(argv));
    assert.match(r.erros, /uso: node ops\/operacao\/demo\.mjs --workspace <pasta>/);
  }
});

test("pasta que não é um workspace: manda instalar antes e não cria nada", async (t) => {
  const pasta = mkdtempSync(join(tmpdir(), "demo-vazia-"));
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  const r = await rodarCli(["--workspace", pasta]);
  assert.equal(r.codigo, 1);
  assert.match(r.erros, /instalar\.mjs --workspace .* --dono marina/);
  assert.deepEqual(readdirSync(pasta), []);
});

test("usa o banco do .env do workspace, nunca o do ambiente", async (t) => {
  const raiz = workspace(t);
  writeFileSync(join(raiz, ".env"), "BRAIN_DB_URL=postgres://demo:x@127.0.0.1:1/demo\n");
  const antes = process.env.BRAIN_DB_URL;
  process.env.BRAIN_DB_URL = "postgres://outro:x@127.0.0.1:2/outro";
  t.after(() => { if (antes === undefined) delete process.env.BRAIN_DB_URL; else process.env.BRAIN_DB_URL = antes; });
  let url = null;
  const r = await rodarCli(["--workspace", raiz], { abrirBanco: (u) => { url = u; return { consultar: async () => { throw new Error("Banco fora do ar. Avise o dono."); }, fechar: async () => {} }; } });
  assert.equal(url, "postgres://demo:x@127.0.0.1:1/demo");
  assert.equal(r.codigo, 1);
  assert.equal(r.erros, "Banco fora do ar. Avise o dono.");
});

test("semeou: conta o que entrou, fecha o banco e diz o próximo passo", { skip: semBanco }, async (t) => {
  const raiz = workspace(t), banco = await bancoDeTeste(t, { migrado: true });
  writeFileSync(join(raiz, ".env"), "BRAIN_DB_URL=postgres://demo:x@127.0.0.1:1/demo\n");
  spawnSync("git", ["init", "-q"], { cwd: raiz });
  writeFileSync(join(raiz, "config", "identidade-git.json"), JSON.stringify({ padrao: { nome: "Marina", email: "marina@exemplo.com.br" }, repos: {} }));
  let fechou = 0;
  const r = await rodarCli(["--workspace", raiz], { abrirBanco: () => ({ ...banco, fechar: async () => { fechou++; } }) });
  assert.equal(r.erros, "");
  assert.equal(r.codigo, 0);
  assert.match(r.saida, /3 pessoas, 2 agentes, 2 projetos, 3 rotinas, 2 propostas, 6 conversas/);
  assert.match(r.saida, /node ops\/operacao\/instalar\.mjs/);
  assert.equal(fechou, 1);
});

test("o guia cita só comandos que existem", () => {
  const guia = readFileSync(join(raizDoMotor(), "docs", "demo.md"), "utf8");
  const citados = [...guia.matchAll(/node (ops\/[\w./-]+\.mjs)/g)].map(([, rel]) => rel);
  assert.ok(citados.includes("ops/operacao/demo.mjs"));
  for (const rel of citados) assert.ok(existsSync(join(raizDoMotor(), rel)), rel);
});
