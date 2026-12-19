// Os passos do modo B rodando de verdade num processo à parte, com o motor deste repo.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { bancoEmbutido, pastaDosBinarios } from "./banco.mjs";

const MOTOR = join(import.meta.dirname, "..", "..");
const SCRIPT = join(import.meta.dirname, "tarefa.mjs");

function rodarTarefa(passo, pedido) {
  return new Promise((ok) => {
    const filho = spawn(process.execPath, [SCRIPT, passo], { stdio: ["pipe", "pipe", "pipe"], env: { ...process.env, BRAIN_RAIZ: "", BRAIN_WORKSPACE: "" } });
    let saida = "", erros = "";
    filho.stdout.on("data", (p) => { saida += p; });
    filho.stderr.on("data", (p) => { erros += p; });
    filho.on("exit", (status) => ok({ status, linhas: saida.trim().split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l)), erros }));
    filho.stdin.end(JSON.stringify(pedido));
  });
}

const PEDIDO = (ws) => ({ motor: MOTOR, workspace: ws, nome: "Ana Souza", email: "ana@exemplo.com", senha: "senha-da-ana-123" });

test("workspace: cria o workspace com dono, .env, primeiro commit e senha; de novo não muda nada", { timeout: 120_000 }, async () => {
  const ws = join(mkdtempSync(join(tmpdir(), "revy-ws-")), "Revy");
  const r = await rodarTarefa("workspace", PEDIDO(ws));
  assert.equal(r.status, 0, r.erros + JSON.stringify(r.linhas));
  const fim = r.linhas.at(-1);
  assert.equal(fim.ok, true);
  assert.equal(fim.dono, "ana-souza");
  assert.ok(existsSync(join(ws, "AGENTS.md")));
  const env = readFileSync(join(ws, ".env"), "utf8");
  assert.match(env, /^BRAIN_DB_URL=postgres:\/\/brain:[0-9a-f]+@127\.0\.0\.1:\d+\/brain$/m);
  assert.doesNotMatch(JSON.stringify(r.linhas), /senha-da-ana-123/);
  const log = spawnSync("git", ["log", "--format=%an <%ae> %s"], { cwd: ws, encoding: "utf8" });
  assert.equal(log.stdout.trim(), "Ana Souza <ana@exemplo.com> Create the workspace");
  const { ARQUIVO_SENHAS } = await import(pathToFileURL(join(MOTOR, "ops", "pessoas", "senha.mjs")).href);
  const senhas = readFileSync(join(ws, ...ARQUIVO_SENHAS.split("/")), "utf8");
  assert.match(senhas, /ana-souza/);
  assert.doesNotMatch(senhas, /senha-da-ana-123/);
  const de2 = await rodarTarefa("workspace", { ...PEDIDO(ws), nome: "Outro Nome", senha: undefined });
  assert.equal(de2.linhas.at(-1).dono, "ana-souza");
  assert.equal(readFileSync(join(ws, ".env"), "utf8"), env);
});

test("workspace: pasta com outras coisas é recusada, sem mexer nela", { timeout: 60_000 }, async () => {
  const ws = mkdtempSync(join(tmpdir(), "revy-cheia-"));
  writeFileSync(join(ws, "meu-arquivo.txt"), "da pessoa");
  const r = await rodarTarefa("workspace", PEDIDO(ws));
  assert.equal(r.status, 1);
  assert.match(r.linhas.at(-1).erro, /pasta vazia/);
  assert.equal(existsSync(join(ws, ".git")), false);
});

const SEM_PG = process.platform !== "win32" || !existsSync(join(pastaDosBinarios(), "pg_ctl.exe")) ? "só no Windows, com os binários do Postgres" : false;
test("migrar: cria a base brain e roda as migrações do motor no Postgres embutido", { skip: SEM_PG, timeout: 180_000 }, async (t) => {
  const pasta = mkdtempSync(join(tmpdir(), "revy-mig-"));
  const porta = 56000 + Math.floor(Math.random() * 900);
  const banco = bancoEmbutido({ dados: join(pasta, "pg"), porta, senha: "abc123def456" });
  t.after(() => banco.parar());
  await banco.criarSeFalta();
  await banco.subir();
  const url = `postgres://brain:abc123def456@127.0.0.1:${porta}/brain`;
  const r = await rodarTarefa("migrar", { motor: MOTOR, url });
  assert.equal(r.status, 0, r.erros + JSON.stringify(r.linhas));
  const de2 = await rodarTarefa("migrar", { motor: MOTOR, url });
  assert.equal(de2.status, 0);
});
