// Os passos do modo B rodando de verdade num processo à parte, com o motor deste repo.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { bancoEmbutido, pastaDosBinarios } from "./banco.mjs";
import { tarDoSistema } from "./openclaw-pronto.mjs";

const MOTOR = join(import.meta.dirname, "..", "..");
const SCRIPT = join(import.meta.dirname, "tarefa.mjs");

function rodarTarefa(passo, pedido, env = {}) {
  return new Promise((ok) => {
    const filho = spawn(process.execPath, [SCRIPT, passo], { stdio: ["pipe", "pipe", "pipe"], env: { ...process.env, BRAIN_RAIZ: "", BRAIN_WORKSPACE: "", ...env } });
    let saida = "", erros = "";
    filho.stdout.on("data", (p) => { saida += p; });
    filho.stderr.on("data", (p) => { erros += p; });
    filho.on("exit", (status) => ok({ status, linhas: saida.trim().split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l)), erros }));
    filho.stdin.end(JSON.stringify(pedido));
  });
}

const PEDIDO = (ws) => ({ motor: MOTOR, workspace: ws, nome: "Ana Souza", email: "ana@exemplo.com" });

test("workspace: cria o workspace com dono, .env, primeiro commit e nenhuma senha; de novo não muda nada", { timeout: 120_000 }, async () => {
  const ws = join(mkdtempSync(join(tmpdir(), "revy-ws-")), "Revy");
  const r = await rodarTarefa("workspace", PEDIDO(ws));
  assert.equal(r.status, 0, r.erros + JSON.stringify(r.linhas));
  const fim = r.linhas.at(-1);
  assert.equal(fim.ok, true);
  assert.equal(fim.dono, "ana-souza");
  assert.ok(existsSync(join(ws, "AGENTS.md")));
  const env = readFileSync(join(ws, ".env"), "utf8");
  assert.match(env, /^BRAIN_DB_URL=postgres:\/\/brain:[0-9a-f]+@127\.0\.0\.1:\d+\/brain$/m);
  const log = spawnSync("git", ["log", "--format=%an <%ae> %s"], { cwd: ws, encoding: "utf8" });
  assert.equal(log.stdout.trim(), "Ana Souza <ana@exemplo.com> Create the workspace");
  const { ARQUIVO_SENHAS } = await import(pathToFileURL(join(MOTOR, "ops", "pessoas", "senha.mjs")).href);
  assert.equal(existsSync(join(ws, ...ARQUIVO_SENHAS.split("/"))), false, "neste computador entra-se com bilhete");
  const de2 = await rodarTarefa("workspace", { ...PEDIDO(ws), nome: "Outro Nome" });
  assert.equal(de2.linhas.at(-1).dono, "ana-souza");
  assert.equal(readFileSync(join(ws, ".env"), "utf8"), env);
});

test("workspace: nasce no idioma do app (REVY_IDIOMA), que é o do painel até a pessoa trocar", { timeout: 120_000 }, async () => {
  for (const idioma of ["en", "pt"]) {
    const ws = join(mkdtempSync(join(tmpdir(), "revy-ws-")), "Revy");
    const r = await rodarTarefa("workspace", PEDIDO(ws), { REVY_IDIOMA: idioma });
    assert.equal(r.status, 0, r.erros + JSON.stringify(r.linhas));
    assert.equal(JSON.parse(readFileSync(join(ws, "config", "cliente.json"), "utf8")).idioma, idioma);
  }
});

test("workspace: pasta com outras coisas é recusada, sem mexer nela", { timeout: 60_000 }, async () => {
  const ws = mkdtempSync(join(tmpdir(), "revy-cheia-"));
  writeFileSync(join(ws, "meu-arquivo.txt"), "da pessoa");
  const r = await rodarTarefa("workspace", PEDIDO(ws));
  assert.equal(r.status, 1);
  assert.match(r.linhas.at(-1).erro, /pasta vazia/);
  assert.equal(existsSync(join(ws, ".git")), false);
});

// No Mac do GitHub só o motor montado em recursos/ tem as dependências.
const MOTOR_COM_PG = existsSync(join(MOTOR, "node_modules", "pg")) ? MOTOR : join(import.meta.dirname, "..", "recursos", "motor");
const SEM_PG = !existsSync(join(pastaDosBinarios(), process.platform === "darwin" ? "pg_ctl" : "pg_ctl.exe")) ? "só no Windows e no Mac, com os binários do Postgres" : false;
test("migrar: cria a base brain e roda as migrações do motor no Postgres embutido", { skip: SEM_PG, timeout: 180_000 }, async (t) => {
  const pasta = mkdtempSync(join(tmpdir(), "revy-mig-"));
  const porta = 56000 + Math.floor(Math.random() * 900);
  const banco = bancoEmbutido({ dados: join(pasta, "pg"), porta, senha: "abc123def456" });
  t.after(() => banco.parar());
  await banco.criarSeFalta();
  await banco.subir();
  const url = `postgres://brain:abc123def456@127.0.0.1:${porta}/brain`;
  const r = await rodarTarefa("migrar", { motor: MOTOR_COM_PG, url });
  assert.equal(r.status, 0, r.erros + JSON.stringify(r.linhas));
  const de2 = await rodarTarefa("migrar", { motor: MOTOR_COM_PG, url });
  assert.equal(de2.status, 0);
});

// baixar sem rede: o Claude Code já "está aqui" (pasta falsa na versão pedida), e o npm é um script que só deixa no
// --prefix um OpenClaw falso da versão pedida. O pacote do instalador é um tgz de verdade, montado com o tar do Windows.
const FIXA = JSON.parse(readFileSync(join(MOTOR, "package.json"), "utf8")).brain.openclaw;
const NPM_FALSO = `
const fs = require("node:fs"), path = require("node:path");
const a = process.argv.slice(2), prefixo = a[a.indexOf("--prefix") + 1];
const versao = a.find((x) => x.startsWith("openclaw@")).split("@")[1];
fs.mkdirSync(path.join(prefixo, "node_modules", "openclaw"), { recursive: true });
fs.mkdirSync(path.join(prefixo, "node_modules", ".bin"), { recursive: true });
fs.writeFileSync(path.join(prefixo, "node_modules", "openclaw", "package.json"), JSON.stringify({ version: versao, doNpm: true }));
fs.writeFileSync(path.join(prefixo, "node_modules", ".bin", "openclaw"), "#!/bin/sh\\n");
`;

function cenarioDeBaixar({ pacote }) {
  const base = mkdtempSync(join(tmpdir(), "revy-baixar-"));
  const claude = join(base, "claude-code");
  const cc = join(claude, "node_modules", "@anthropic-ai", "claude-code");
  mkdirSync(join(cc, "bin"), { recursive: true });
  writeFileSync(join(cc, "package.json"), JSON.stringify({ version: "9.9.9" }));
  writeFileSync(join(cc, "bin", "claude.exe"), "");
  const npm = join(base, "npm-falso.cjs");
  writeFileSync(npm, NPM_FALSO);
  const pronto = join(base, "pronto");
  mkdirSync(pronto);
  if (pacote) {
    const origem = join(base, "origem");
    mkdirSync(join(origem, "node_modules", "openclaw"), { recursive: true });
    mkdirSync(join(origem, "node_modules", ".bin"), { recursive: true });
    writeFileSync(join(origem, "node_modules", "openclaw", "package.json"), JSON.stringify({ version: FIXA, doInstalador: true }));
    writeFileSync(join(origem, "node_modules", ".bin", "openclaw"), "#!/bin/sh\n");
    const arquivo = join(pronto, `openclaw-${FIXA}.tgz`);
    execFileSync(tarDoSistema(), ["-czf", arquivo, "-C", origem, "."]);
    const entradas = execFileSync(tarDoSistema(), ["-tzf", arquivo], { encoding: "utf8" }).split(/\r?\n/).filter(Boolean).length;
    writeFileSync(join(pronto, `openclaw-${FIXA}.json`), JSON.stringify({ versao: FIXA, entradas }));
    if (pacote === "estragado") writeFileSync(arquivo, readFileSync(arquivo).subarray(0, 40));
  }
  const runtime = join(base, "openclaw");
  return {
    runtime,
    pedido: { motor: MOTOR, runtime, claude, claudeCode: "9.9.9", node: process.execPath, npm, openclawPronto: pronto },
    env: { BRAIN_RUNTIME: runtime },
    veio: () => JSON.parse(readFileSync(join(runtime, "node_modules", "openclaw", "package.json"), "utf8")),
  };
}

const SEM_TAR = !["win32", "darwin"].includes(process.platform) || !existsSync(tarDoSistema()) ? "só no Windows e no Mac, com o tar do sistema" : false;

test("baixar: usa o OpenClaw que veio no instalador, sem npm, e a barra anda até 1; de novo, já está aqui", { skip: SEM_TAR, timeout: 60_000 }, async () => {
  const c = cenarioDeBaixar({ pacote: "bom" });
  const r = await rodarTarefa("baixar", c.pedido, c.env);
  assert.equal(r.status, 0, r.erros + JSON.stringify(r.linhas));
  const fim = r.linhas.at(-1);
  assert.equal(fim.openclaw, "instalador");
  assert.equal(fim.semInstalador, undefined);
  assert.equal(c.veio().doInstalador, true);
  assert.equal(readFileSync(join(c.runtime, ".completo"), "utf8"), `${FIXA}\n`);
  const doOpenclaw = r.linhas.filter((l) => l.passo === "openclaw");
  assert.deepEqual(doOpenclaw.at(-1).fracao, 1);
  assert.ok(doOpenclaw.every((l, i) => i === 0 || l.fracao >= doOpenclaw[i - 1].fracao), "a fração só anda para frente");
  const de2 = await rodarTarefa("baixar", c.pedido, c.env);
  assert.equal(de2.linhas.at(-1).openclaw, "em-dia");
});

test("baixar: sem o pacote no instalador, cai no npm", { timeout: 60_000 }, async () => {
  const c = cenarioDeBaixar({ pacote: null });
  const r = await rodarTarefa("baixar", c.pedido, c.env);
  assert.equal(r.status, 0, r.erros + JSON.stringify(r.linhas));
  assert.equal(r.linhas.at(-1).openclaw, "npm");
  assert.match(r.linhas.at(-1).semInstalador, /não trouxe esta versão/);
  assert.equal(c.veio().doNpm, true);
  assert.equal(readFileSync(join(c.runtime, ".completo"), "utf8"), `${FIXA}\n`);
});

test("baixar: pacote do instalador estragado, cai no npm e não sobra pasta da tentativa", { skip: SEM_TAR, timeout: 60_000 }, async () => {
  const c = cenarioDeBaixar({ pacote: "estragado" });
  const r = await rodarTarefa("baixar", c.pedido, c.env);
  assert.equal(r.status, 0, r.erros + JSON.stringify(r.linhas));
  assert.equal(r.linhas.at(-1).openclaw, "npm");
  assert.match(r.linhas.at(-1).semInstalador, /o pacote não deu o OpenClaw/);
  assert.equal(c.veio().doNpm, true);
  assert.equal(existsSync(`${c.runtime}.novo`), false);
});

test("baixar: quem já tem o OpenClaw da versão fixa (o 0.3.7 baixou pelo npm) fica com ele: nada extraído, nada apagado", { skip: SEM_TAR, timeout: 60_000 }, async () => {
  const c = cenarioDeBaixar({ pacote: "bom" });
  mkdirSync(join(c.runtime, "node_modules", "openclaw"), { recursive: true });
  writeFileSync(join(c.runtime, "node_modules", "openclaw", "package.json"), JSON.stringify({ version: FIXA, doNpm: true }));
  writeFileSync(join(c.runtime, ".completo"), `${FIXA}\n`);
  const r = await rodarTarefa("baixar", c.pedido, c.env);
  assert.equal(r.status, 0, r.erros + JSON.stringify(r.linhas));
  assert.equal(r.linhas.at(-1).openclaw, "em-dia");
  assert.equal(c.veio().doNpm, true);
});
